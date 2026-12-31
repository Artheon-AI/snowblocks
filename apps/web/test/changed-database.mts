import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

import type { Browser, Page } from "playwright";

import { openPage } from "./claiming.mts";
import { askAgain } from "./sessions.mts";
import {
  claim,
  freePort,
  identity,
  issueCode,
  launch,
  sessionCookie,
  webOrigin,
  workspacePassword,
} from "./support.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

/** The database ends in the middle of the first start. `meanwhile` is what happens until it is back. */
async function interruptMigration(
  database: Postgres,
  port: number,
  meanwhile: (url: string) => Promise<void>,
) {
  database.sql(readFileSync("apps/server/tests/fixtures/pause.sql", "utf8"));
  let kept = "";
  const running = await launch(database, port, async (url) => {
    for (let i = 0; i < 60; i++) {
      if (
        database.sql(
          "SELECT 1 FROM pg_stat_activity WHERE application_name='snowblocks-server' AND wait_event='PgSleep'",
        )
      ) {
        assert.equal(
          (await fetch(url + "/api/health", { signal: AbortSignal.timeout(1500) })).status,
          200,
        );
        const readiness = await fetch(url + "/api/readiness");
        assert.equal(readiness.status, 503);
        assert.deepEqual(await readiness.json(), { status: "starting" });
        assert.equal((await claim(url, {})).status, 503);
        kept = database.sql("SELECT id FROM installation");
        database.stop("immediate");
        await meanwhile(url);
        database.start();
        return;
      }
      await delay(50);
    }
    assert.fail("Server never reached the migration commit");
  });
  return { running, kept };
}

/** Look at the instance again. A page where something is wrong has a button for that. */
async function recheck(page: Page, message: string) {
  const button = page.getByRole("button", { name: "Retry" });
  const ready = page.waitForResponse((response) => response.url().endsWith("/api/readiness"));
  if (await button.count()) await button.press("Enter");
  else await askAgain(page);
  await ready;
  await page.getByText(message).waitFor();
}

export async function recovery(a: Postgres, b: Postgres, browser: Browser) {
  b.start();
  const original = await launch(a);
  const other = await launch(b);
  const first = await identity(original.url);
  const second = await identity(other.url);
  assert.notEqual(first, second);
  const context = await browser.newContext();
  const pageA = await openPage(context, await webOrigin("127.0.0.1", original.url), first);
  const pageB = await openPage(context, await webOrigin("localhost", other.url), second);
  const movedPort = await freePort();
  await original.stop();
  const moved = await launch(a, movedPort);
  assert.notEqual(moved.port, original.port);
  assert.equal(await identity(moved.url), first);
  await moved.stop();
  a.reset();
  const fresh = await launch(a, original.port);
  assert.notEqual(await identity(fresh.url), first);
  assert.equal(await identity(other.url), second);
  await recheck(pageA, "This address now serves a different instance");
  assert.equal(await pageA.locator("input").count(), 0);
  await pageA.reload();
  await pageA.getByRole("button", { name: "Use this instance" }).press("Enter");
  await pageA.getByText("Set up Snowblocks").waitFor();
  await pageA.reload();
  await pageA.getByLabel("Setup code").waitFor();
  await fresh.stop();
  a.reset();
  const unusable = await launch({ socket: "relative" }, original.port);
  const blocked = await fetch(unusable.url + "/api/readiness");
  assert.equal(blocked.status, 503);
  assert(blocked.headers.get("x-request-id"));
  assert.deepEqual(await blocked.json(), { status: "needs_attention" });
  assert.equal(await identity(other.url), second);
  await recheck(pageA, "Snowblocks needs attention");
  await pageA.getByText("Server reachable").waitFor();
  // The keyboard stays on the button that asked, and can ask again.
  await pageA.getByRole("button", { name: "Retry" }).press("Enter");
  await pageA.getByText("Snowblocks needs attention").waitFor();
  assert.equal(await pageA.locator(":focus-visible").textContent(), "Retry");
  assert.equal(await pageA.getByText("Set up Snowblocks").count(), 0);
  await recheck(pageB, "Set up Snowblocks");
  await unusable.stop();
  // The server goes on by itself where it was cut off, and so does a page.
  const { running: recovered, kept } = await interruptMigration(a, original.port, async (url) => {
    for (let i = 0; i < 10; i++) {
      const waiting = await fetch(url + "/api/readiness");
      assert.equal(waiting.status, 503);
      assert.deepEqual(await waiting.json(), { status: "starting" });
      await delay(100);
    }
    await recheck(pageA, "Starting instance");
  });
  assert.equal(await identity(recovered.url), kept);
  assert.equal(a.sql("SELECT count(*) FROM blocks"), "0");
  await pageA.getByText("This address now serves a different instance").waitFor();
  const instance_id = await identity(recovered.url);
  sessionCookie(
    await claim(recovered.url, {
      instance_id,
      code: issueCode(a, "replacement"),
      username: "fresh",
      password: workspacePassword,
    }),
  );
  await recheck(pageA, "This address now serves a different instance");
  assert.equal(await pageA.getByRole("button", { name: "Sign in" }).count(), 0);
  await pageA.getByRole("button", { name: "Use this instance" }).press("Enter");
  await pageA.getByRole("button", { name: "Sign in" }).waitFor();
  a.stop();
  const readiness = async () => (await fetch(recovered.url + "/api/readiness")).json();
  assert.deepEqual(await readiness(), { status: "starting" });
  a.start();
  assert.deepEqual(await readiness(), {
    status: "claimed",
    files: "missing",
    instance_id: kept,
  });
  a.reset();
  const next = await launch(a);
  await identity(next.url);
  // Another installation is there now, which no waiting changes.
  assert.deepEqual(await readiness(), { status: "needs_attention" });
  await next.stop();
  await recovered.stop();
  await other.stop();
  const refuses = async (database: { socket: string | undefined }, reason: RegExp) => {
    const broken = await launch(database);
    const readiness = await fetch(broken.url + "/api/readiness");
    assert.equal(readiness.status, 503);
    assert.deepEqual(await readiness.json(), { status: "needs_attention" });
    assert.match(broken.logs(), reason);
    await broken.stop();
  };
  b.sql(`INSERT INTO _sqlx_migrations (version, description, success, checksum, execution_time)
    VALUES (1000, 'newer', true, 'newer', 0)`);
  const newer = b.dump();
  await refuses(b, /A newer version.*Nothing in it was changed.*Start that version/);
  assert.equal(b.dump(), newer);
  b.sql(`DELETE FROM _sqlx_migrations WHERE version = 1000;
    UPDATE _sqlx_migrations SET checksum = 'changed' WHERE version = 1`);
  const changed = b.dump();
  await refuses(b, /other migrations.*Nothing in it was changed.*Start the version that made it/);
  assert.equal(b.dump(), changed);
  b.reset();
  b.sql(readFileSync("apps/server/tests/fixtures/earlier.sql", "utf8"));
  const earlier = b.dump();
  await refuses(
    b,
    /earlier version.*Nothing in it was changed.*stop Snowblocks, then run just reset-db/,
  );
  // A command on the host says the same.
  assert.throws(() => issueCode(b, "earlier"), /earlier version.*just reset-db/s);
  assert.equal(b.dump(), earlier);
  await refuses({ socket: "relative" }, /absolute path/);
  await refuses({ socket: undefined }, /SNOWBLOCKS_DATABASE_SOCKET is not set/);
}

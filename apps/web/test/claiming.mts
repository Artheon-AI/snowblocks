import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import type { Browser, BrowserContext } from "playwright";

import { checkSessions } from "./sessions.mts";
import {
  claim,
  identity,
  issueCode,
  issueLink,
  launch,
  post,
  sessionCookie,
  unnamed,
  webOrigin,
} from "./support.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

export async function openPage(context: BrowserContext, origin: string, expectedId: string) {
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const ready = page.waitForResponse(origin + "/api/readiness");
  await page.goto(origin);
  assert.deepEqual(await (await ready).json(), {
    status: "setup_required",
    files: "missing",
    instance_id: expectedId,
  });
  await page.getByText("Set up Snowblocks").waitFor();
  assert.equal(await page.getByRole("button", { name: "Retry" }).count(), 0);
  return page;
}

export async function claimThroughApi(database: Postgres, other: string) {
  const running = await launch(database);
  const instance_id = await identity(running.url);
  const expired = issueCode(database, "expired");
  database.sql("UPDATE installation SET setup_expires_at = now() - interval '1 second'");
  const credentials = { instance_id, username: "winter", password: "a long synthetic password" };
  assert.equal((await claim(running.url, { ...credentials, code: expired })).status, 403);
  const replaced = issueCode(database, "old");
  const at = (env: Record<string, string>) => issueLink(database, env).stdout.trim();
  const origin = "https://203.0.113.24";
  const link = new RegExp(`/setup#${instance_id}\\.([0-9a-f]{32})$`);
  assert(at({ SNOWBLOCKS_PUBLIC_ORIGIN: origin }).startsWith(`${origin}/setup#`));
  assert(at({ SNOWBLOCKS_WEB_PORT: "5204" }).startsWith("http://127.0.0.1:5204/setup#"));
  const hosted = { SNOWBLOCKS_WEB_DIR: "apps/web/dist", SNOWBLOCKS_PORT: "3104" };
  const current = at(hosted);
  assert(current.startsWith("http://127.0.0.1:3104/setup#"), current);
  // Only the newest one counts, for half an hour.
  const code = link.exec(current)?.[1];
  assert(code, current);
  assert.equal(
    database.sql(
      "SELECT setup_expires_at - now() BETWEEN interval '29 minutes' AND interval '30 minutes' FROM installation",
    ),
    "t",
  );
  const request = { ...credentials, code };
  const submit = (changes = {}) => claim(running.url, { ...request, ...changes });
  assert.equal((await claim(running.url, request, "https://untrusted.example")).status, 403);
  for (const invalid of [
    { code: replaced },
    { code: "incorrect" },
    { instance_id: await identity(other) },
  ]) {
    const response = await submit(invalid);
    assert.equal(response.status, 403);
    assert(!response.headers.has("set-cookie"));
    assert.deepEqual(await response.json(), { error: "invalid_code" });
  }
  for (const changes of [
    { username: " " },
    { password: "short" },
    { email: "" },
    { email: "broken@" },
  ]) {
    const response = await submit(changes);
    assert.equal(response.status, 422);
    assert.deepEqual(await response.json(), { error: "invalid_" + Object.keys(changes)[0] });
  }
  // Force the last write to fail. The same proof must still work afterward.
  database.sql("ALTER TABLE sessions ADD CONSTRAINT interrupt_claim CHECK (false)");
  const interrupted = await submit();
  assert.equal(interrupted.status, 503);
  assert(!interrupted.headers.has("set-cookie"));
  assert.deepEqual(await interrupted.json(), { error: "unavailable" });
  assert.equal(await identity(running.url), instance_id);
  database.sql("ALTER TABLE sessions DROP CONSTRAINT interrupt_claim");
  const peer = await launch(database);
  const results = await Promise.all([submit(), claim(peer.url, request)]);
  await peer.stop();
  assert.deepEqual(
    results.map((r) => r.status).sort((a, b) => a - b),
    [204, 409],
  );
  const headers = { cookie: sessionCookie(results.find((r) => r.ok)!) };
  const replay = await submit();
  assert.equal(replay.status, 409);
  assert(!replay.headers.has("set-cookie"));
  assert.equal(replay.headers.get("cache-control"), "no-store");
  assert(replay.headers.get("x-request-id"));
  assert.deepEqual(await replay.json(), { error: "claimed" });
  assert.throws(() => issueCode(database, "again"), /could not issue/);
  assert(!existsSync(path.join(database.socket, "again")));
  assert.throws(() => issueCode(database, "old"), /could not issue/);
  assert.equal(readFileSync(path.join(database.socket, "old"), "utf8").trim(), replaced);
  const closed = issueLink(database);
  assert.equal(closed.stdout, "");
  assert.match(closed.stderr, /already been claimed/);
  await running.stop();
  database.stop();
  database.start();
  const restarted = await launch(database);
  const endpoint = restarted.url + "/api/readiness";
  const signedIn = await fetch(endpoint, { headers });
  assert.equal(signedIn.headers.get("cache-control"), "no-store");
  const result = (await signedIn.json()) as { account_id: string };
  assert.match(result.account_id, /^[0-9a-f-]{36}$/);
  assert.deepEqual(result, {
    status: "resume_setup",
    files: "missing",
    instance_id,
    account_id: result.account_id,
    ...unnamed("winter"),
  });
  assert.deepEqual(await (await fetch(endpoint)).json(), {
    status: "claimed",
    files: "missing",
    instance_id,
  });
  assert.deepEqual(await (await fetch(other + "/api/readiness", { headers })).json(), {
    status: "setup_required",
    files: "missing",
    instance_id: await identity(other),
  });
  const second = sessionCookie(
    await post(restarted.url, "sign-in", { ...credentials, username: "WINTER" }),
  );
  assert(second !== headers.cookie);
  assert.deepEqual(await (await fetch(endpoint, { headers: { cookie: second } })).json(), result);
  const empty = await post(
    restarted.url,
    "workspaces",
    { instance_id, account_id: result.account_id },
    headers.cookie,
  );
  assert.equal(empty.status, 200);
  assert.deepEqual(await empty.json(), {
    person: unnamed("winter"),
    photo: null,
    can_create: true,
    workspaces: [],
  });
  await checkSessions(
    restarted.url,
    { instance_id, account_id: result.account_id },
    headers.cookie,
    second,
  );
  await restarted.stop();
  const logs =
    running.logs() +
    restarted.logs() +
    readFileSync(path.join(database.socket, "data/server.log"), "utf8");
  for (const value of [
    code,
    replaced,
    expired,
    credentials.password,
    headers.cookie.split("=")[1]!,
  ]) {
    assert(!logs.includes(value), "Private value in diagnostics");
  }
}

export async function claimThroughBrowser(database: Postgres, chromiumBrowser: Browser) {
  const running = await launch(database);
  const instance_id = await identity(running.url);
  const code = issueCode(database, "browser");
  const password = "a synthetic browser passphrase";
  const origin = await webOrigin("127.0.0.1", running.url);
  const contenders = await Promise.all(
    ["frost", "ice"].map(async (username) => {
      const context = await chromiumBrowser.newContext({
        hasTouch: true,
        isMobile: true,
        reducedMotion: "reduce",
        viewport: { width: 320, height: 540 },
      });
      const page = await openPage(context, origin, instance_id);
      const setup = page.getByLabel("Setup code");
      await setup.and(page.locator(":focus-visible")).waitFor();
      await setup.fill("incorrect");
      await page.keyboard.press("Tab");
      await page.keyboard.type(username);
      await page.keyboard.press("Tab");
      await page.keyboard.type("not-an-address");
      await page.keyboard.press("Tab");
      await page.keyboard.type(password);
      await page.keyboard.press("Enter");
      await page.getByText(/wrong, or older than 30 minutes/).waitFor();
      assert(await setup.evaluate((el) => document.activeElement === el));
      await setup.tap();
      await setup.fill(code);
      const email = page.getByLabel("Email");
      await page.keyboard.press("Enter");
      await page.getByText("Enter a whole address").waitFor();
      assert.equal(await page.getByLabel("Password").inputValue(), password);
      await email.fill("");
      await page.keyboard.press("Enter");
      await page.getByText("Enter a whole address").waitFor();
      assert(await email.evaluate((el) => document.activeElement === el));
      await email.fill(username + "@example.test");
      const submit = page.getByRole("button", { name: "Create account" });
      const body = { instance_id, code, username, password, email: username + "@example.test" };
      return { page, context, submit, body };
    }),
  );
  const race = await Promise.all(
    contenders.map(async (contender) => {
      const { page, submit } = contender;
      // Withhold the next screen until the winning tab has closed.
      const response = page.waitForResponse("**/api/claim");
      await page.route("**/api/readiness", async (route) =>
        (await response).status() === 204 ? route.abort() : route.continue(),
      );
      await submit.tap();
      const result = await response;
      const status = result.status();
      await result.finished();
      assert.equal(page.url(), origin + "/");
      assert(
        await page.evaluate(
          (id) =>
            !document.cookie &&
            !sessionStorage.length &&
            localStorage.length === 1 &&
            localStorage.getItem("snowblocks:instance") === id,
          instance_id,
        ),
      );
      return { ...contender, status };
    }),
  );
  assert.deepEqual(
    race.map((r) => r.status).sort((a, b) => a - b),
    [204, 409],
  );
  const winner = race.find((r) => r.status === 204)!;
  const loser = race.find((r) => r.status === 409)!;
  await winner.page.close();
  await loser.page.getByText(/set up already/).waitFor();
  assert.equal(await loser.page.getByLabel("Setup code").count(), 0);
  assert.equal((await claim(running.url, loser.body)).status, 409);
  await running.stop();
  database.stop();
  database.start();
  const restarted = await launch(database, running.port);
  for (const client of [winner, loser]) {
    const page = await client.context.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(origin);
    if (client === winner) {
      await page.getByText(/signed in as/i).waitFor();
      assert((await page.innerText("main")).includes(winner.body.username));
      await page.getByText("Name your workspace").waitFor();
      // Nothing about the account asks for attention here.
      assert.equal(await page.locator("input").count(), 1);
      assert.equal(await page.getByRole("button", { name: "Account" }).count(), 0);
    } else {
      await page.getByRole("heading", { name: "Sign in", exact: true }).waitFor();
      assert(!(await page.innerText("main")).includes(winner.body.username));
      assert.equal(await page.locator('input[name="email"]').count(), 0);
    }
    await client.context.close();
  }
  await restarted.stop();
}

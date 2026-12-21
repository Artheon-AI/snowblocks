import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { chromium, type BrowserContext, type Page } from "playwright";
import { preview, type PreviewServer } from "vite";

import { Postgres } from "../../../scripts/postgres.ts";

const metadata = JSON.parse(
  execFileSync("cargo", ["metadata", "--no-deps", "--format-version", "1"], { encoding: "utf8" }),
) as { target_directory: string };
const binary = path.join(metadata.target_directory, "debug", "snowblocks-server");

async function freePort() {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const address = probe.address();
  assert(address && typeof address !== "string");
  probe.close();
  await once(probe, "close");
  return address.port;
}

const servers = new Set<ReturnType<typeof spawn>>();
async function launch(database: Postgres, port = 0, afterSpawn?: () => Promise<void>) {
  const apiPort = port || (await freePort());
  const url = `http://127.0.0.1:${apiPort}`;
  const child = spawn(binary, [], {
    env: {
      ...process.env,
      SNOWBLOCKS_HOST: "127.0.0.1",
      SNOWBLOCKS_PORT: String(apiPort),
      SNOWBLOCKS_DATABASE_SOCKET: database.socket,
    },
    stdio: "inherit",
  });
  servers.add(child);
  await afterSpawn?.();
  for (let i = 0; i < 200; i++) {
    assert.equal(child.exitCode, null, "Server exited during startup");
    if (
      await fetch(url + "/api/health")
        .then((r) => r.ok)
        .catch(() => false)
    ) {
      return { url, port: apiPort, stop: () => stop(child) };
    }
    await delay(50);
  }
  throw new Error("Server failed to start");
}

async function stop(child: ReturnType<typeof spawn>) {
  if (child.exitCode === null && child.signalCode === null) {
    const exit = once(child, "exit");
    child.kill();
    await exit;
  }
  servers.delete(child);
}

async function identity(url: string) {
  const response = await fetch(url + "/api/readiness");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const data = (await response.json()) as { instance_id: string };
  assert.match(
    data.instance_id,
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
  assert.deepEqual(data, { status: "setup_required", instance_id: data.instance_id });
  return data.instance_id;
}

const previews: PreviewServer[] = [];

async function openPage(
  context: BrowserContext,
  hostname: string,
  api: string,
  expectedId: string,
) {
  const port = await freePort();
  const server = await preview({
    root: path.resolve("apps/web"),
    configFile: false,
    preview: { host: "127.0.0.1", port, strictPort: true, proxy: { "/api": api } },
  });
  previews.push(server);
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const origin = `http://${hostname}:${port}`;
  const ready = page.waitForResponse(origin + "/api/readiness");
  await page.goto(origin);
  assert.deepEqual(await (await ready).json(), {
    status: "setup_required",
    instance_id: expectedId,
  });
  await page.getByText("Ready for first setup").waitFor();
  await page.keyboard.press("Tab");
  assert.equal(await page.locator(":focus-visible").textContent(), "Retry");
  return page;
}

async function retry(page: Page, message: string) {
  const ready = page.waitForResponse((response) => response.url().endsWith("/api/readiness"));
  await page.keyboard.press("Enter");
  await ready;
  await page.getByText(message).waitFor();
  assert.equal(await page.locator(":focus-visible").textContent(), "Retry");
}

const browser = process.argv.includes("--browser") ? await chromium.launch() : undefined;
const a = Postgres.disposable();
const b = Postgres.disposable();
const local = Postgres.local();

function cleanupDatabases() {
  for (const db of [a, b, local]) {
    db.close();
    assert(!existsSync(db.socket));
  }
}

// PostgreSQL runs outside the foreground process group.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.once(signal, () => {
    for (const child of servers) child.kill();
    cleanupDatabases();
    process.exit(1);
  });
}

try {
  assert.throws(() => local.reset(), /persistent/);
  a.start();
  b.start();
  const original = await launch(a);
  const other = await launch(b);
  const first = await identity(original.url);
  const second = await identity(other.url);
  assert.notEqual(first, second);
  const context = await browser?.newContext({ colorScheme: "light" });
  const pageA = context && (await openPage(context, "127.0.0.1", original.url, first));
  const pageB = context && (await openPage(context, "localhost", other.url, second));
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
  if (pageA) await retry(pageA, "Ready for first setup");
  await fresh.stop();
  a.reset();
  a.sql(readFileSync("apps/server/tests/fixtures/installation.sql", "utf8"));
  const v1 = readFileSync("apps/server/migrations/001_installation.sql", "utf8");
  a.sql(`INSERT INTO schema_migrations VALUES (1,$migration$${v1}$migration$)`);
  const failed = await launch(a, original.port, async () => {
    for (let i = 0; i < 60; i++) {
      if (
        a.sql(
          "SELECT 1 FROM pg_stat_activity WHERE application_name='snowblocks-server' AND wait_event='PgSleep'",
        )
      ) {
        a.stop("immediate");
        return;
      }
      await delay(50);
    }
    assert.fail("Server never reached the migration commit");
  });
  const blocked = await fetch(failed.url + "/api/readiness");
  assert.equal(blocked.status, 503);
  assert(blocked.headers.get("x-request-id"));
  assert.deepEqual(await blocked.json(), { status: "needs_attention" });
  assert.equal(await identity(other.url), second);
  if (pageA && pageB) {
    await pageA.setViewportSize({ width: 375, height: 667 });
    await pageA.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await retry(pageA, "Instance needs operator attention");
    await pageA.getByText("Server reachable").waitFor();
    assert.equal(await pageA.getByText("Ready for first setup").count(), 0);
    assert(await pageA.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await retry(pageB, "Ready for first setup");
  }
  a.start();
  a.sql("DROP TRIGGER pause_after_ddl ON schema_migrations");
  assert.equal((await fetch(failed.url + "/api/readiness")).status, 503);
  await failed.stop();
  const recovered = await launch(a, original.port);
  assert.equal(await identity(recovered.url), "4a55d667-2648-4295-a0c9-c87edd1b7680");
  if (pageA) await retry(pageA, "Ready for first setup");
  a.stop();
  assert.equal((await fetch(recovered.url + "/api/readiness")).status, 503);

  await other.stop();
  b.sql("UPDATE schema_migrations SET script = 'synthetic mismatch' WHERE version = 1");
  const incompatible = await launch(b);
  const mismatch = await fetch(incompatible.url + "/api/readiness");
  assert.equal(mismatch.status, 503);
  assert.deepEqual(await mismatch.json(), { status: "needs_attention" });
} finally {
  await Promise.all([...servers].map(stop));
  await browser?.close();
  await Promise.all(previews.map((server) => server.close()));
  cleanupDatabases();
}

console.log(
  `Instance checks passed (${browser ? "API and Chromium" : "API"}). Isolation, migration interruption, recovery and cleanup verified.`,
);

import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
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

function issueCode(database: Postgres, name: string) {
  const file = path.join(database.socket, name);
  const result = spawnSync(binary, ["--issue-setup-code", file], {
    env: { ...process.env, SNOWBLOCKS_DATABASE_SOCKET: database.socket },
    encoding: "utf8",
  });
  assert.equal(result.status, 0, "Operator could not issue a setup code");
  assert.equal(statSync(file).mode & 0o777, 0o600);
  const code = readFileSync(file, "utf8").trim();
  assert(code.length >= 32);
  assert(!result.stdout.includes(code) && !result.stderr.includes(code));
  return code;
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
    stdio: "pipe",
  });
  let logs = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8").on("data", (chunk: string) => {
      logs += chunk;
    });
  }
  servers.add(child);
  await afterSpawn?.();
  for (let i = 0; i < 200; i++) {
    assert.equal(child.exitCode, null, "Server exited during startup");
    if (
      await fetch(url + "/api/health")
        .then((r) => r.ok)
        .catch(() => false)
    ) {
      return { url, port: apiPort, logs: () => logs, stop: () => stop(child) };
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

async function interruptMigration(database: Postgres, port: number, withAccount = false) {
  database.sql(readFileSync("apps/server/tests/fixtures/installation.sql", "utf8"));
  const scripts = ["001_installation", "002_single_instance", "003_accounts"];
  for (const [index, name] of scripts.entries()) {
    const script = readFileSync(`apps/server/migrations/${name}.sql`, "utf8");
    if (index > 0) database.sql(script);
    database.sql(
      `INSERT INTO schema_migrations VALUES (${String(index + 1)},$migration$${script}$migration$)`,
    );
    if (!withAccount) break;
  }
  if (withAccount) database.sql(readFileSync("apps/server/tests/fixtures/account.sql", "utf8"));
  database.sql(readFileSync("apps/server/tests/fixtures/pause.sql", "utf8"));
  return launch(database, port, async () => {
    for (let i = 0; i < 60; i++) {
      if (
        database.sql(
          "SELECT 1 FROM pg_stat_activity WHERE application_name='snowblocks-server' AND wait_event='PgSleep'",
        )
      ) {
        database.stop("immediate");
        return;
      }
      await delay(50);
    }
    assert.fail("Server never reached the migration commit");
  });
}

async function migrateAccount(database: Postgres) {
  const failed = await interruptMigration(database, 0, true);
  assert.equal((await fetch(failed.url + "/api/readiness")).status, 503);
  await failed.stop();
  database.start();
  database.sql("DROP TRIGGER pause_after_ddl ON schema_migrations");
  const recovered = await launch(database);
  const endpoint = recovered.url + "/api/readiness";
  const instance_id = "4a55d667-2648-4295-a0c9-c87edd1b7680";
  const cookie = `__Host-snowblocks-${instance_id}=synthetic-session`;
  assert.deepEqual(await (await fetch(endpoint)).json(), { status: "claimed", instance_id });
  assert.deepEqual(await (await fetch(endpoint, { headers: { cookie } })).json(), {
    status: "resume_setup",
    instance_id,
    username: "summit",
    account_id: "9321fe61-a991-4889-89f2-263c89bb6a87",
  });
  assert.throws(() => issueCode(database, "migrated"), /could not issue/);
  await recovered.stop();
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

function claim(url: string, body: unknown, origin = url) {
  return fetch(url + "/api/claim", {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify(body),
  });
}

async function claimThroughApi(database: Postgres, other: string) {
  const running = await launch(database);
  const instance_id = await identity(running.url);
  const expired = issueCode(database, "expired");
  database.sql("UPDATE installation SET setup_expires_at = now() - interval '1 second'");
  const credentials = { instance_id, username: "winter", password: "a long synthetic password" };
  assert.equal((await claim(running.url, { ...credentials, code: expired })).status, 403);
  const replaced = issueCode(database, "old");
  const code = issueCode(database, "current");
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
  for (const changes of [{ username: " " }, { password: "short" }, { email: "broken@" }]) {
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
  const results = await Promise.all([submit(), submit()]);
  assert.deepEqual(
    results.map((r) => r.status).sort((a, b) => a - b),
    [204, 409],
  );
  const cookie = results.find((r) => r.ok)?.headers.get("set-cookie");
  assert(
    cookie &&
      cookie.includes("HttpOnly") &&
      cookie.includes("Secure") &&
      cookie.includes("SameSite=Strict"),
  );
  const headers = { cookie: cookie.split(";")[0]! };
  const replay = await submit();
  assert.equal(replay.status, 409);
  assert(!replay.headers.has("set-cookie"));
  assert.equal(replay.headers.get("cache-control"), "no-store");
  assert(replay.headers.get("x-request-id"));
  assert.deepEqual(await replay.json(), { error: "claimed" });
  assert.throws(() => issueCode(database, "again"), /could not issue/);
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
    instance_id,
    account_id: result.account_id,
    username: "winter",
  });
  assert.deepEqual(await (await fetch(endpoint)).json(), { status: "claimed", instance_id });
  assert.deepEqual(await (await fetch(other + "/api/readiness", { headers })).json(), {
    status: "setup_required",
    instance_id: await identity(other),
  });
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

const previews: PreviewServer[] = [];

async function webOrigin(hostname: string, api: string) {
  const port = await freePort();
  const server = await preview({
    root: path.resolve("apps/web"),
    configFile: false,
    preview: {
      host: "127.0.0.1",
      port,
      strictPort: true,
      proxy: { "/api": { target: api, changeOrigin: false } },
    },
  });
  previews.push(server);
  return `http://${hostname}:${port}`;
}

async function openPage(context: BrowserContext, origin: string, expectedId: string) {
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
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

async function claimThroughBrowser(database: Postgres, chromiumBrowser: Browser) {
  const running = await launch(database);
  const instance_id = await identity(running.url);
  const code = issueCode(database, "browser");
  const password = "a synthetic browser passphrase";
  const origin = await webOrigin("127.0.0.1", running.url);
  const contenders = await Promise.all(
    ["frost", "ice"].map(async (username, i) => {
      const context = await chromiumBrowser.newContext({
        hasTouch: true,
        isMobile: true,
        reducedMotion: "reduce",
        viewport: { width: i ? 430 : 320, height: i ? 820 : 540 },
        colorScheme: i ? "dark" : "light",
      });
      const page = await openPage(context, origin, instance_id);
      const setup = page.getByLabel("Setup code");
      await page.keyboard.press("Tab");
      assert(await setup.evaluate((el) => el.matches(":focus-visible")));
      await setup.fill("incorrect");
      await page.keyboard.press("Tab");
      await page.keyboard.type(username);
      await page.keyboard.press("Tab");
      await page.keyboard.type(password);
      await page.keyboard.press("Enter");
      await page.getByText(/invalid or expired/i).waitFor();
      assert(await setup.evaluate((el) => document.activeElement === el));
      await setup.tap();
      await setup.fill(code);
      const email = page.getByLabel("Email");
      await email.fill("not-an-address");
      await page.keyboard.press("Enter");
      await page.getByText(/valid email address/i).waitFor();
      assert(await email.evaluate((el) => document.activeElement === el));
      await email.fill(username + "@example.test");
      const submit = page.getByRole("button", { name: "Create administrator" });
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });
        await submit.scrollIntoViewIfNeeded();
        assert(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        );
        if (!i) assert(await page.evaluate(() => window.scrollY > 0));
      }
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
          () => !document.cookie && !localStorage.length && !sessionStorage.length,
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
  await loser.page.getByText(/already claimed/i).waitFor();
  assert.equal(await loser.page.locator("input").count(), 0);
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
      await page.getByText(/first workspace/i).waitFor();
    } else {
      await page.getByText(/already claimed/i).waitFor();
      assert(!(await page.innerText("main")).includes(winner.body.username));
    }
    assert.equal(await page.locator("input").count(), 0);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await client.context.close();
  }
  await restarted.stop();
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
  const pageA =
    context && (await openPage(context, await webOrigin("127.0.0.1", original.url), first));
  const pageB =
    context && (await openPage(context, await webOrigin("localhost", other.url), second));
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
  const failed = await interruptMigration(a, original.port);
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

  await recovered.stop();
  a.reset();
  await migrateAccount(a);
  a.reset();
  await claimThroughApi(a, other.url);
  if (browser) {
    a.reset();
    await claimThroughBrowser(a, browser);
  }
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
  `Instance checks passed (${browser ? "API and Chromium" : "API"}). Isolation, migration recovery, private setup, concurrent claims, session recovery and cleanup verified.`,
);

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { availableParallelism } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { webkit, chromium, type Browser, type BrowserContext, type Page } from "playwright";

import { browserBlockEdits, browserBlockRecovery, checkBlockEdits } from "./block-edits.mts";
import { browserBlocks, checkBlocks } from "./blocks.mts";
import { browserFind } from "./find.mts";
import {
  browserInvitations,
  browserJoining,
  checkInterruptedInvitations,
  checkInvitations,
  checkLivePeople,
} from "./invitations.mts";
import { checkAddresses } from "./addresses.mts";
import { browserArrange } from "./arrange.mts";
import { browserConverge } from "./converge.mts";
import { checkPace } from "./pace.mts";
import { checkApart } from "./apart.mts";
import { checkLayout } from "./layout.mts";
import { browserLive, checkLive } from "./live.mts";
import { browserPending } from "./pending.mts";
import { browserReconnect, browserRestarts, browserRestore, checkHistories } from "./recovery.mts";
import {
  browserDeparture,
  browserTransfer,
  checkInterruptedOwnership,
  checkLiveEndings,
  checkOwnership,
} from "./ownership.mts";
import {
  browserHeldUp,
  browserHelper,
  browserPasswords,
  browserReset,
} from "./passwords-browser.mts";
import { checkAttempts, checkFlood, checkTidying } from "./password-limits.mts";
import { checkInterruptedPasswords, checkPasswords, upgradePasswords } from "./passwords.mts";
import { checkRename } from "./rename.mts";
import {
  browserKilled,
  browserKilledAndRestored,
  browserOpening,
  browserReopen,
  browserReopenRestored,
  browserStores,
} from "./reopen.mts";
import { browserFounder, browserTeammate } from "./start.mts";
import { desktopStation, phoneStation } from "./station.mts";
import { browserTeam, checkTeam, upgradeTeam } from "./team.mts";
import {
  binary,
  claim,
  currentActor,
  freePort,
  issueCode,
  launch,
  launchChromium,
  launchWebKit,
  native,
  post,
  servers,
  sessionCookie,
  stop,
  stopPreviews,
  webOrigin,
  workspacePassword,
  type Session,
} from "./support.mts";
import { Postgres } from "../../../scripts/postgres.ts";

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
  return launch(database, port, async (url) => {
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
  // Nobody but the person knows their address, so this version leaves such a database alone.
  database.sql("UPDATE accounts SET email = NULL");
  const refused = await launch(database);
  assert.deepEqual(await (await fetch(refused.url + "/api/readiness")).json(), {
    status: "needs_attention",
  });
  assert.match(refused.logs(), /no email address.*Reset the database.*just reset-db/);
  assert.equal(database.sql("SELECT max(version) FROM schema_migrations"), "3");
  await refused.stop();
  database.sql("UPDATE accounts SET email = 'summit@example.test'");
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

async function checkSessions(
  url: string,
  actor: { instance_id: string; account_id: string },
  first: string,
  second: string,
) {
  const list = (cookie: string) => post(url, "sessions", actor, cookie);
  const response = await list(first);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const sessions = (await response.json()) as Session[];
  assert.equal(sessions.length, 2);
  const current = sessions.find((s) => s.current)!;
  const remote = sessions.find((s) => !s.current)!;
  assert(current.created_at && remote.device);
  assert.deepEqual(
    ((await (await list(second)).json()) as Session[]).find((s) => s.current)?.id,
    remote.id,
  );
  for (const field of ["instance_id", "account_id"]) {
    assert.equal(
      (await post(url, "sessions", { ...actor, [field]: crypto.randomUUID() }, first)).status,
      401,
    );
  }
  const revoke = { actor, session_id: remote.id };
  assert.equal(
    (await post(url, "sessions/revoke", revoke, first, "https://wrong.example")).status,
    400,
  );
  assert.equal((await list(second)).status, 200);
  const revoked = await post(url, "sessions/revoke", revoke, first);
  assert.equal(revoked.status, 204);
  assert(!revoked.headers.has("set-cookie"));
  assert.equal((await list(second)).status, 401);
  const repeated = await post(url, "sessions/revoke", revoke, first);
  assert.equal(repeated.status, 204);
  assert(!repeated.headers.has("set-cookie"));
  assert.equal((await post(url, "sessions/revoke", revoke, second)).status, 401);
  assert.deepEqual(await (await list(first)).json(), [current]);
  const logout = await post(url, "sessions/revoke", { actor, session_id: current.id }, first);
  assert.equal(logout.status, 204);
  assert(logout.headers.get("set-cookie")?.includes("Max-Age=0"));
  assert.equal((await list(first)).status, 401);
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
  assert(!existsSync(path.join(database.socket, "again")));
  assert.throws(() => issueCode(database, "current"), /could not issue/);
  assert.equal(readFileSync(path.join(database.socket, "current"), "utf8").trim(), code);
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
  assert.deepEqual(await empty.json(), { can_create: true, workspaces: [] });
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

function recover(socket: string, username: string, password: string) {
  const result = spawnSync(binary, ["--recover-admin", username], {
    env: { ...process.env, SNOWBLOCKS_DATABASE_SOCKET: socket },
    input: password + "\n",
    encoding: "utf8",
  });
  assert(!result.stdout.includes(password) && !result.stderr.includes(password));
  return result.status;
}

async function checkRecovery(database: Postgres, other: Postgres, otherUrl: string) {
  const running = await launch(database);
  const credentials = { username: "winter", password: "a long synthetic password" };
  const instance_id = (
    (await (await fetch(running.url + "/api/readiness")).json()) as { instance_id: string }
  ).instance_id;
  const otherLogin = { ...credentials, instance_id: await identity(otherUrl) };
  const otherCookie = sessionCookie(
    await claim(otherUrl, { ...otherLogin, code: issueCode(other, "independent") }),
  );
  const login = (password = credentials.password) =>
    post(running.url, "sign-in", { ...credentials, instance_id, password });
  const first = sessionCookie(await login());
  const actor = (await (
    await fetch(running.url + "/api/readiness", { headers: { cookie: first } })
  ).json()) as { account_id: string };
  const list = (cookie: string) =>
    post(running.url, "sessions", { instance_id, account_id: actor.account_id }, cookie);
  const replacement = "replacement synthetic passphrase";
  assert.notEqual(recover(database.socket + "/missing", "winter", replacement), 0);
  assert.notEqual(recover(database.socket, "winter", "too short"), 0);
  assert.equal((await list(first)).status, 200);

  // Hold a verified login just before commit while recovery starts.
  database.sql(`CREATE FUNCTION hold_login() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(2); RETURN NEW; END $$;
    CREATE TRIGGER hold_login BEFORE INSERT ON sessions FOR EACH ROW EXECUTE FUNCTION hold_login();`);
  const pending = login();
  for (let i = 0; ; i++) {
    if (
      database.sql(
        "SELECT 1 FROM pg_stat_activity WHERE application_name='snowblocks-server' AND wait_event='PgSleep'",
      )
    )
      break;
    assert(i < 100, "login never reached session issuance");
    await delay(50);
  }
  assert.equal(recover(database.socket, "winter", replacement), 0);
  const concurrent = sessionCookie(await pending);
  database.sql("DROP TRIGGER hold_login ON sessions");
  for (const cookie of [first, concurrent]) assert.equal((await list(cookie)).status, 401);
  assert.equal((await login()).status, 401);
  assert.equal((await list(sessionCookie(await login(replacement)))).status, 200);
  assert.equal(
    (
      (await (
        await fetch(otherUrl + "/api/readiness", { headers: { cookie: otherCookie } })
      ).json()) as { status: string }
    ).status,
    "resume_setup",
  );
  sessionCookie(await post(otherUrl, "sign-in", otherLogin));
  await running.stop();
  const logs = running.logs() + readFileSync(path.join(database.socket, "data/server.log"), "utf8");
  for (const value of [
    credentials.username,
    credentials.password,
    replacement,
    first.split("=")[1]!,
    concurrent.split("=")[1]!,
  ]) {
    assert(!logs.includes(value), "Private recovery data in diagnostics");
  }
}

async function checkBrowserApproval(database: Postgres, browser: Browser) {
  const webPort = await freePort();
  const running = await launch(database, 0, undefined, webPort);
  const origin = await webOrigin("127.0.0.1", running.url, webPort);
  const instance_id = await identity(running.url);
  const login = { instance_id, username: "aspen", password: workspacePassword };
  await claim(running.url, { ...login, code: issueCode(database, "approval") });
  const { authorize_url } = (await (
    await fetch(running.url + "/api/client-authorization")
  ).json()) as { authorize_url: string };
  assert.equal(authorize_url, origin + "/authorize");
  // Stands in for the native app's one-time listener.
  const callbacks: URL[] = [];
  let result = "connected";
  const app = createServer((request, response) => {
    callbacks.push(new URL(request.url!, "http://127.0.0.1"));
    response.writeHead(303, { location: authorize_url + "?result=" + result }).end();
  }).listen(0, "127.0.0.1");
  await once(app, "listening");
  const address = app.address();
  assert(address && typeof address !== "string");
  const verifier = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
  const challenge = "2a8abfa8cb9906290437854193ca6bca41d4d4e26d1d454bd66a35158095e737";
  const state = "00112233445566778899aabbccddeeff";
  const link = (changes = {}) =>
    authorize_url +
    "?" +
    String(
      new URLSearchParams({
        instance: instance_id,
        challenge,
        state,
        port: String(address.port),
        ...changes,
      }),
    );
  for (const [width, colorScheme] of [
    [320, "dark"],
    [430, "light"],
  ] as const) {
    const context = await browser.newContext({
      hasTouch: true,
      isMobile: true,
      viewport: { width, height: 640 },
      colorScheme,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(link());
    // Either name connects the app.
    const username = width === 320 ? "Aspen@example.test" : login.username;
    await signInForApproval(page, { ...login, username });
    await page.getByText("2A8A BFA8", { exact: true }).waitFor();
    await checkPhone(page);
    const allow = page.getByRole("button", { name: "Allow" });
    result = "connected";
    await allow.focus();
    await page.keyboard.press("Enter");
    await page.getByText("You’re signed in").waitFor();
    await checkPhone(page);
    assert.equal(page.url(), authorize_url + "?result=connected");
    const approved = callbacks.pop()!;
    assert.equal(approved.pathname, "/callback");
    assert.deepEqual([...approved.searchParams.keys()].sort(), ["code", "instance", "state"]);
    assert.equal(approved.searchParams.get("state"), state);
    const code = approved.searchParams.get("code")!;
    const exchanged = await native(running.url, "client-authorization/exchange", {
      instance_id,
      code,
      verifier,
      port: address.port,
    });
    assert.equal(exchanged.status, 200);
    const { token } = (await exchanged.json()) as { token: string };
    assert(
      !(await page.evaluate(() => JSON.stringify(Object.entries(localStorage)))).includes(token),
    );
    result = "cancelled";
    await page.goto(link());
    await page.getByRole("button", { name: "Cancel" }).tap();
    await page.getByText("Sign-in cancelled").waitFor();
    assert.equal(callbacks.pop()!.searchParams.get("error"), "access_denied");
    await page.goto(link({ instance: crypto.randomUUID() }));
    await page.getByText("The app asked for a different instance").waitFor();
    assert.equal(await allow.count(), 0);
    await page.goto(link({ port: "80" }));
    await page.getByText("This sign-in link isn’t valid").waitFor();
    // A page framing the approval could trick a person into allowing it.
    await page.goto(origin);
    await page.evaluate((src) => {
      const frame = document.createElement("iframe");
      frame.src = src;
      document.body.append(frame);
    }, link());
    await page.frameLocator("iframe").getByText("This sign-in link isn’t valid").waitFor();
    assert.equal(callbacks.length, 0);
    await context.close();
  }
  app.close();
  await running.stop();
}

async function signInForApproval(page: Page, login: { username: string; password: string }) {
  const button = page.getByRole("button", { name: "Sign in", exact: true });
  await button.tap();
  await page.getByLabel("Username").fill(login.username);
  await page.getByLabel("Password", { exact: true }).fill(login.password);
  await button.tap();
}

async function checkGuards(database: Postgres) {
  const running = await launch(database);
  const { url } = running;
  const instance_id = await identity(url);
  const credentials = { instance_id, username: "fir", password: "synthetic fir password" };
  const first = sessionCookie(
    await claim(url, { ...credentials, code: issueCode(database, "guard") }),
  );
  const read = async (cookie: string) =>
    (await (await fetch(url + "/api/readiness", { headers: { cookie } })).json()) as {
      status: string;
      account_id: string;
      username: string;
    };
  const account = await read(first);
  const actor = { instance_id, account_id: account.account_id };
  for (const origin of ["null", "http://localhost:3000", "https://untrusted.example"]) {
    assert.equal((await post(url, "sign-in", credentials, "", origin)).status, 400);
  }
  assert.equal(
    (await fetch(url + "/api/sign-in", { method: "POST", body: JSON.stringify(credentials) }))
      .status,
    400,
  );
  assert.equal(
    (await post(url, "sign-in", { ...credentials, instance_id: crypto.randomUUID() })).status,
    401,
  );
  database.sql(
    "INSERT INTO accounts(username,email,password_hash) SELECT 'cedar','cedar@example.test',password_hash FROM accounts WHERE instance_admin",
  );
  assert.notEqual(recover(database.socket, "cedar", "a different synthetic password"), 0);
  const member = { ...credentials, username: "cedar" };
  assert.equal((await post(url, "sign-in", member, first)).status, 409);
  const second = sessionCookie(await post(url, "sign-in", member));
  const other = await read(second);
  assert.equal(other.status, "signed_in");
  assert.equal(other.username, "cedar");
  const otherActor = { instance_id, account_id: other.account_id };
  assert.equal((await post(url, "sessions", actor, second)).status, 401);
  const sessions = (await (await post(url, "sessions", actor, first)).json()) as Session[];
  assert.equal(sessions.length, 1);
  // Missing and foreign targets are indistinguishable and neither clears a cookie.
  const denied = await post(
    url,
    "sessions/revoke",
    { actor: otherActor, session_id: sessions[0]!.id },
    second,
  );
  assert.equal(denied.status, 204);
  assert(!denied.headers.has("set-cookie"));
  assert.equal((await post(url, "sessions", actor, first)).status, 200);
  database.sql(
    "UPDATE sessions SET expires_at=now() WHERE account_id IN (SELECT id FROM accounts WHERE instance_admin)",
  );
  for (const invalid of [{ name: " " }, { creation_id: "?" }]) {
    const body = {
      actor,
      first_setup: true,
      name: "North",
      creation_id: crypto.randomUUID(),
      ...invalid,
    };
    assert.equal((await post(url, "workspaces/create", body, first)).status, 401);
  }
  assert.deepEqual(await read(first), { status: "session_ended", instance_id });
  assert.equal((await post(url, "sessions", actor, first)).status, 401);
  assert.equal((await post(url, "sessions", otherActor, second)).status, 200);
  for (let i = 0; i < 7; i++) sessionCookie(await post(url, "sign-in", member));
  assert.equal(database.sql("SELECT count(*) FROM sessions WHERE expires_at<=now()"), "0");
  assert.deepEqual(await read(first), { status: "session_ended", instance_id });
  for (const username of ["FIR", "unknown"]) {
    const response = await post(url, "sign-in", {
      ...credentials,
      username,
      password: "incorrect",
    });
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: "invalid_credentials" });
  }
  const attempts = await Promise.all(
    Array.from({ length: 6 }, (_, i) =>
      post(url, "sign-in", { ...credentials, username: i % 2 ? "Fir" : "fir", password: "wrong" }),
    ),
  );
  assert(attempts.some((r) => r.status === 429));
  assert(attempts.every((r) => !r.headers.has("set-cookie")));
  // Requests rejected for lack of a hashing slot never checked a password.
  const failed = attempts.filter((r) => r.status === 401).length;
  for (let i = failed; i < 5; i++) {
    assert.equal((await post(url, "sign-in", { ...credentials, password: "wrong" })).status, 401);
  }
  // The account limit still applies after parallel hashing slots are free.
  assert.equal((await post(url, "sign-in", { ...credentials, username: "FiR" })).status, 429);
  sessionCookie(await post(url, "sign-in", member));
  assert.equal((await post(url, "sessions", otherActor, second)).status, 200);
  await running.stop();
}

async function checkClientAuthorization(database: Postgres, other: string) {
  const running = await launch(database);
  const { url } = running;
  const instance_id = await identity(url);
  const metadata = await fetch(url + "/api/client-authorization");
  assert.equal(metadata.headers.get("cache-control"), "no-store");
  assert.deepEqual(await metadata.json(), {
    instance_id,
    authorize_url: "http://127.0.0.1:5173/authorize",
  });
  const credentials = { instance_id, username: "aspen", password: "synthetic aspen password" };
  const cookie = sessionCookie(
    await claim(url, { ...credentials, code: issueCode(database, "client") }),
  );
  const actor = await currentActor(url, cookie);
  // The digest is a fixed literal for this verifier, computed outside Snowblocks.
  const verifier = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
  const challenge = "2a8abfa8cb9906290437854193ca6bca41d4d4e26d1d454bd66a35158095e737";
  const approval = { actor, challenge, port: 49321 };
  const approve = (changes = {}, proof = cookie, origin = url) =>
    post(url, "client-authorization/approve", { ...approval, ...changes }, proof, origin);
  async function grant(proof = cookie) {
    const response = await approve({}, proof);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const { code } = (await response.json()) as { code: string };
    assert.match(code, /^[0-9a-f]{32}$/);
    return code;
  }
  const exchange = (code: string, changes = {}, extra = {}) =>
    native(
      url,
      "client-authorization/exchange",
      { instance_id, code, verifier, port: 49321, ...changes },
      "",
      { "user-agent": "Snowblocks/0.1.0 (Macintosh)", ...extra },
    );
  for (const [changes, status] of [
    [{ challenge: "short" }, 400],
    [{ port: 80 }, 400],
    [{ port: 70000 }, 400],
    [{ actor: { ...actor, instance_id: crypto.randomUUID() } }, 401],
    [{ actor: { ...actor, account_id: crypto.randomUUID() } }, 401],
  ] as const)
    assert.equal((await approve(changes)).status, status);
  assert.equal((await approve({}, "")).status, 401);
  assert.equal((await approve({}, cookie, "http://127.0.0.1:49321")).status, 400);

  // A page can never collect the credential, even on the instance's own origin.
  const code = await grant();
  for (const extra of [{ origin: url }, { "sec-fetch-site": "same-origin" }])
    assert.equal((await exchange(code, {}, extra)).status, 400);
  const elsewhere = (await (await fetch(other + "/api/readiness")).json()) as {
    instance_id: string;
  };
  assert.notEqual(elsewhere.instance_id, instance_id);
  assert.equal((await exchange(code, { instance_id: elsewhere.instance_id })).status, 403);
  assert.equal(
    (
      await native(other, "client-authorization/exchange", {
        instance_id: elsewhere.instance_id,
        code,
        verifier,
        port: 49321,
      })
    ).status,
    403,
  );
  const redeem = async (approved: string) => {
    const response = await exchange(approved);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert(!response.headers.has("set-cookie"));
    const session = (await response.json()) as { token: string };
    assert.deepEqual(session, { instance_id, token: session.token });
    assert.match(session.token, /^[0-9a-f]{32}$/);
    return session.token;
  };
  const token = await redeem(code);
  const works = async (proof: string) => (await native(url, "sessions", actor, proof)).status;

  // Any wrong binding spends the code. Expiry and replacement end it too.
  const wrong = [{ verifier: verifier.replace("0", "1") }, { port: 49322 }];
  for (const changes of wrong) {
    const attempt = await grant();
    assert.equal((await exchange(attempt, changes)).status, 403);
    assert.equal((await exchange(attempt)).status, 403);
  }
  const expired = await grant();
  database.sql("UPDATE client_grants SET expires_at=now()");
  assert.equal((await exchange(expired)).status, 403);
  const replaced = await grant();
  const extra = await redeem(await grant());
  assert.equal((await exchange(replaced)).status, 403);

  // The client that never saw its session asks again, which ends that session
  // and no other. Someone who only has the code changes nothing.
  for (const changes of wrong) assert.equal((await exchange(code, changes)).status, 403);
  assert.equal(await works(token), 200);
  const lost = await grant();
  const unseen = await redeem(lost);
  assert.equal((await exchange(lost)).status, 403);
  assert.equal(await works(unseen), 401);
  assert.equal((await exchange(lost)).status, 403);
  const racing = await grant();
  const race = await Promise.all([exchange(racing), exchange(racing)]);
  assert.deepEqual(
    race.map((r) => r.status).sort((a, b) => a - b),
    [200, 403],
  );
  const raced = ((await race.find((r) => r.ok)!.json()) as { token: string }).token;
  assert.equal(await works(raced), 401);
  for (const proof of [token, extra]) assert.equal(await works(proof), 200);

  // A native session cannot approve another client or start a new session,
  // even beside a browser's cookie or in place of one.
  const spare = await grant();
  for (const [operation, body] of [
    ["client-authorization/approve", approval],
    ["client-authorization/exchange", { instance_id, code: spare, verifier, port: 49321 }],
    ["sign-in", credentials],
    ["claim", { ...credentials, code: "synthetic-code" }],
  ] as const)
    for (const extraHeaders of [{}, { cookie }]) {
      const refused = await native(url, operation, body, token, extraHeaders);
      assert.equal(refused.status, 403, operation);
      assert.equal(refused.headers.get("cache-control"), "no-store");
      assert(!refused.headers.has("set-cookie"));
    }
  assert.equal((await approve({}, `__Host-snowblocks-${instance_id}=${token}`)).status, 401);
  assert.equal((await exchange(spare, { port: 49322 })).status, 403);

  // The native session reads the same account and is revoked on its own.
  const ready = (await (
    await fetch(url + "/api/readiness", { headers: { authorization: "Bearer " + token } })
  ).json()) as { account_id: string };
  assert.equal(ready.account_id, actor.account_id);
  assert.equal((await native(url, "sessions", actor, "invalid")).status, 401);
  assert.equal(
    (await native(url, "sessions", actor, "invalid", { cookie })).status,
    401,
    "A cookie must not rescue a rejected native credential",
  );
  const sessions = (await (await native(url, "sessions", actor, token)).json()) as Session[];
  assert.equal(sessions.length, 3);
  const mine = sessions.find((s) => s.current)!;
  assert.equal(mine.device, "Snowblocks desktop on Mac");
  const revoke = { actor, session_id: mine.id };
  assert.equal((await post(url, "sessions/revoke", revoke, cookie)).status, 204);
  assert.equal((await native(url, "sessions", actor, token)).status, 401);
  assert.equal((await native(url, "sessions", actor, extra)).status, 200);

  // Signing out the approving browser or recovering the account voids a live code.
  const second = sessionCookie(await post(url, "sign-in", credentials));
  const orphaned = await grant(second);
  const list = (await (await post(url, "sessions", actor, second)).json()) as Session[];
  assert.equal(
    (
      await post(
        url,
        "sessions/revoke",
        { actor, session_id: list.find((s) => s.current)!.id },
        second,
      )
    ).status,
    204,
  );
  assert.equal((await exchange(orphaned)).status, 403);
  const recovered = await grant();
  assert.equal(recover(database.socket, "aspen", "another synthetic password"), 0);
  assert.equal((await exchange(recovered)).status, 403);
  assert.equal((await native(url, "sessions", actor, extra)).status, 401);
  await running.stop();
  const logs = running.logs() + readFileSync(path.join(database.socket, "data/server.log"), "utf8");
  for (const value of [token, extra, unseen, code, verifier, challenge, credentials.password])
    assert(!logs.includes(value), "Private authorization data in diagnostics");
}

type Workspace = { workspace_id: string; membership_id: string; name: string; role: string };

async function setupBusinesses(database: Postgres) {
  const running = await launch(database);
  const instance_id = await identity(running.url);
  const login = { instance_id, username: "alex", password: workspacePassword };
  const cookie = sessionCookie(
    await claim(running.url, { ...login, code: issueCode(database, "alex") }),
  );
  const actor = await currentActor(running.url, cookie);
  const request = { actor, name: "North", creation_id: crypto.randomUUID(), first_setup: true };
  const create = (changes = {}) =>
    post(running.url, "workspaces/create", { ...request, ...changes }, cookie);
  for (const name of [" ", "x".repeat(101), "bad\nname"]) {
    const invalid = await create({ name });
    assert.equal(invalid.status, 422);
    assert.deepEqual(await invalid.json(), { error: "invalid_name" });
  }
  assert.equal((await create({ creation_id: "?" })).status, 400);
  for (const field of ["account_id", "instance_id"]) {
    assert.equal((await create({ actor: { ...actor, [field]: crypto.randomUUID() } })).status, 401);
  }
  database.sql(`CREATE FUNCTION stall_creation() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(20); RETURN NEW; END $$;
    CREATE TRIGGER stalled BEFORE INSERT ON workspaces FOR EACH ROW EXECUTE FUNCTION stall_creation()`);
  const blocked = create();
  for (
    let i = 0;
    !database.sql(
      "SELECT 1 FROM pg_stat_activity WHERE application_name='snowblocks-server' AND wait_event='PgSleep'",
    );
    i++
  ) {
    assert(i < 100, "Creation never reached the blocked statement");
    await delay(30);
  }
  assert.equal((await fetch(running.url + "/api/readiness")).status, 200);
  assert.equal((await blocked).status, 503);
  database.sql("DROP TRIGGER stalled ON workspaces");
  database.sql("ALTER TABLE memberships ADD CONSTRAINT interrupt_owner CHECK(false)");
  assert.equal((await create()).status, 503);
  assert.deepEqual(await (await post(running.url, "workspaces", actor, cookie)).json(), {
    can_create: true,
    workspaces: [],
  });
  database.sql("ALTER TABLE memberships DROP CONSTRAINT interrupt_owner");
  const peer = await launch(database);
  const [first, retry] = await Promise.all([
    create(),
    post(peer.url, "workspaces/create", request, cookie),
  ]);
  await peer.stop();
  assert.equal(first.status, 200);
  const north = (await first.json()) as Workspace;
  assert.match(north.workspace_id, /^[0-9a-f-]{36}$/);
  const owned = (name: string) =>
    database.sql(`SELECT m.id FROM memberships m JOIN workspaces w ON w.id=m.workspace_id
      WHERE w.name='${name}' AND m.role='owner'`);
  assert.deepEqual(north, {
    workspace_id: north.workspace_id,
    membership_id: owned("North"),
    name: "North",
    role: "owner",
  });
  assert.deepEqual(await retry.json(), north);
  assert.equal((await create({ name: "Changed" })).status, 409);
  assert.equal((await create({ creation_id: crypto.randomUUID() })).status, 409);
  const another = { first_setup: false, name: "South", creation_id: crypto.randomUUID() };
  const south = (await (await create(another)).json()) as Workspace;
  assert.notEqual(south.workspace_id, north.workspace_id);
  assert.deepEqual(south, {
    workspace_id: south.workspace_id,
    membership_id: owned("South"),
    name: "South",
    role: "owner",
  });
  await running.stop();
  database.stop();
  database.start();
  const server = await launch(database);
  assert.deepEqual(
    await (await post(server.url, "workspaces/create", request, cookie)).json(),
    north,
  );
  assert.deepEqual(await (await post(server.url, "workspaces", actor, cookie)).json(), {
    can_create: true,
    workspaces: [north, south],
  });
  assert.deepEqual(
    await (await post(server.url, "workspaces/create", { ...request, ...another }, cookie)).json(),
    south,
  );
  const signedBackIn = sessionCookie(await post(server.url, "sign-in", login));
  assert.deepEqual(await (await post(server.url, "workspaces", actor, signedBackIn)).json(), {
    can_create: true,
    workspaces: [north, south],
  });
  const ready = await fetch(server.url + "/api/readiness", { headers: { cookie } });
  assert.equal(((await ready.json()) as { status: string }).status, "signed_in");
  return { server, north, south, actor, cookie, request };
}

async function checkMemberships(
  database: Postgres,
  fixture: Awaited<ReturnType<typeof setupBusinesses>>,
) {
  const {
    server: { url },
    north,
    south,
    actor: alex,
    cookie: owner,
    request,
  } = fixture;
  const { instance_id } = alex;
  type Place = Pick<Workspace, "workspace_id" | "membership_id">;
  const open = (
    cookie: string,
    actor: typeof alex,
    { workspace_id, membership_id }: Place,
    intended = workspace_id,
  ) =>
    post(
      url,
      `workspaces/${workspace_id}/open`,
      { actor, workspace_id: intended, membership_id },
      cookie,
    );
  /** The instance's own record of who joined what. */
  const joined = (username: string, workspace: Workspace, role: string) => ({
    ...workspace,
    membership_id: database.sql(`SELECT m.id FROM memberships m JOIN accounts a ON a.id=m.account_id
      WHERE a.username='${username}' AND m.workspace_id='${workspace.workspace_id}'`),
    role,
  });
  assert.deepEqual(await (await open(owner, alex, north)).json(), north);
  assert.equal((await open(owner, alex, north, south.workspace_id)).status, 400);
  for (const field of ["account_id", "instance_id"]) {
    const wrong = { ...alex, [field]: crypto.randomUUID() };
    assert.equal((await open(owner, wrong, north)).status, 401);
    assert.equal((await post(url, "workspaces", wrong, owner)).status, 401);
  }
  for (const [username, expected] of [
    ["bea", [joined("bea", south, "viewer")]],
    ["cam", [joined("cam", north, "editor")]],
    ["dev", [joined("dev", north, "admin")]],
    ["operator", []],
    ["guest", []],
  ] as const) {
    const cookie = sessionCookie(
      await post(url, "sign-in", { instance_id, username, password: workspacePassword }),
    );
    const actor = await currentActor(url, cookie);
    const list = () => post(url, "workspaces", actor, cookie);
    assert.deepEqual(await (await list()).json(), {
      can_create: username === "operator",
      workspaces: expected,
    });
    assert.equal((await open(cookie, alex, north)).status, 401);
    assert.equal((await post(url, "workspaces/create", request, cookie)).status, 401);
    const create = { ...request, actor, first_setup: false, creation_id: crypto.randomUUID() };
    if (username !== "operator")
      assert.equal((await post(url, "workspaces/create", create, cookie)).status, 403);
    const nowhere = { workspace_id: crypto.randomUUID(), membership_id: crypto.randomUUID() };
    // The Owner's own memberships of North and South open nothing for others.
    for (const place of [north, south, nowhere, ...expected]) {
      const response = await open(cookie, actor, place);
      const allowed = expected.find((w) => w === place);
      assert.equal(response.status, allowed ? 200 : 403);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.deepEqual(await response.json(), allowed ?? { error: "forbidden" });
    }
    if (username === "operator") {
      const password = "new synthetic operator passphrase";
      assert.equal(recover(database.socket, username, password), 0);
      assert.equal((await list()).status, 401);
      const renewed = sessionCookie(
        await post(url, "sign-in", { instance_id, username, password }),
      );
      assert.deepEqual(await (await post(url, "workspaces", actor, renewed)).json(), {
        can_create: true,
        workspaces: [],
      });
      for (const workspace of [north, south]) {
        assert.equal((await open(renewed, actor, workspace)).status, 403);
        assert.deepEqual(await (await open(owner, alex, workspace)).json(), workspace);
      }
      database.sql("UPDATE accounts SET instance_admin=false WHERE username='operator'");
      for (const invalid of [{ name: " " }, { creation_id: "?" }]) {
        const body = { ...create, ...invalid };
        assert.equal((await post(url, "workspaces/create", body, renewed)).status, 403);
        assert.equal((await post(url, "workspaces/create", body, cookie)).status, 401);
      }
    }
    if (username === "cam") {
      database.sql(
        "UPDATE memberships SET role='viewer' WHERE account_id=(SELECT id FROM accounts WHERE username='cam')",
      );
      const [place] = expected;
      assert.deepEqual(await (await open(cookie, actor, place)).json(), {
        ...place,
        role: "viewer",
      });
      database.sql(
        "DELETE FROM memberships WHERE account_id=(SELECT id FROM accounts WHERE username='cam')",
      );
      assert.equal((await open(cookie, actor, place)).status, 403);
      assert.deepEqual(await (await list()).json(), { can_create: false, workspaces: [] });
    }
  }
  // Transfer ownership in the fixture. Even an original creator with
  // instance-wide powers cannot replay a receipt to read a lost business.
  database.sql(`BEGIN;
    DELETE FROM memberships WHERE workspace_id IN (SELECT id FROM workspaces WHERE name='North')
      AND role='owner';
    UPDATE memberships SET role='owner' WHERE account_id=(SELECT id FROM accounts WHERE username='dev');
    COMMIT`);
  assert.equal((await post(url, "workspaces/create", request, owner)).status, 409);
  assert.equal((await open(owner, alex, north)).status, 403);
  assert.deepEqual(await (await open(owner, alex, south)).json(), south);
  const logs =
    fixture.server.logs() + readFileSync(path.join(database.socket, "data/server.log"), "utf8");
  for (const value of [
    workspacePassword,
    owner.split("=")[1]!,
    north.name,
    south.name,
    request.creation_id,
  ]) {
    assert(!logs.includes(value), "Private workspace data in diagnostics");
  }
}

async function checkIndependentBusiness(
  database: Postgres,
  url: string,
  fixture: Awaited<ReturnType<typeof setupBusinesses>>,
) {
  const instance_id = await identity(url);
  const cookie = sessionCookie(
    await claim(url, {
      instance_id,
      username: "alex",
      password: workspacePassword,
      code: issueCode(database, "independent-business"),
    }),
  );
  const actor = await currentActor(url, cookie);
  database.sql(readFileSync("apps/server/tests/fixtures/businesses.sql", "utf8"));
  database.sql(readFileSync("apps/server/tests/fixtures/team.sql", "utf8"));
  const directory = (await (await post(url, "workspaces", actor, cookie)).json()) as {
    workspaces: Workspace[];
  };
  assert.deepEqual(
    directory.workspaces.map((w) => w.name).sort((a, b) => a.localeCompare(b)),
    ["North", "South"],
  );
  const north = directory.workspaces.find((w) => w.name === "North")!;
  assert.equal(north.role, "owner");
  assert.notEqual(north.workspace_id, fixture.north.workspace_id);
  const { workspace_id, membership_id } = fixture.north;
  const elsewhere = { actor, workspace_id, membership_id };
  assert.equal((await post(url, `workspaces/${workspace_id}/open`, elsewhere, cookie)).status, 403);
  assert.equal((await post(url, "workspaces/create", fixture.request, cookie)).status, 401);
  assert.equal((await post(url, "workspaces", actor, fixture.cookie)).status, 401);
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
      await page.keyboard.type("not-an-address");
      await page.keyboard.press("Tab");
      await page.keyboard.type(password);
      await page.keyboard.press("Enter");
      await page.getByText(/invalid or expired/i).waitFor();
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
      await page.getByText("Use your account on this instance.").waitFor();
      assert(!(await page.innerText("main")).includes(winner.body.username));
    }
    assert.equal(
      await page
        .locator('input[type="password"], input[name="username"], input[name="email"]')
        .count(),
      0,
    );
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await client.context.close();
  }
  await restarted.stop();
}

async function signIn(
  page: Page,
  username: string,
  password: string,
  checkKeyboard = false,
  inWorkspace = false,
) {
  const button = page.getByRole("button", { name: "Sign in", exact: true });
  await button.tap();
  const user = page.getByLabel("Username");
  await user.fill(username);
  await page.keyboard.press("Tab");
  const pass = page.getByLabel("Password", { exact: true });
  assert(await pass.evaluate((el) => el.matches(":focus-visible")));
  if (checkKeyboard) {
    await pass.fill("incorrect");
    await page.keyboard.press("Enter");
    await page.getByText("Check your username or email and your password.").waitFor();
    assert(await pass.evaluate((el) => document.activeElement === el));
  }
  await pass.fill(password);
  for (const colorScheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme });
    await button.scrollIntoViewIfNeeded();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  }
  await button.tap();
  if (inWorkspace) {
    await page.getByRole("button", { name: /Switch workspace/ }).waitFor();
    return;
  }
  await page.getByText("This device").waitFor();
  // Their own name is in the list of accounts too, if they are an administrator.
  await page.getByText(username, { exact: true }).first().waitFor();
}

async function browserSessions(database: Postgres, browser: Browser) {
  const running = await launch(database);
  const instance_id = await identity(running.url);
  const credentials = { instance_id, username: "alpine", password: "synthetic alpine passphrase" };
  assert.equal(
    (await claim(running.url, { ...credentials, code: issueCode(database, "profiles") })).status,
    204,
  );
  // Start without any live sessions. The second account has no administrator rights.
  database.sql(
    "DELETE FROM sessions; INSERT INTO accounts(username,email,password_hash) SELECT 'lake','lake@example.test',password_hash FROM accounts WHERE instance_admin",
  );
  const origin = await webOrigin("127.0.0.1", running.url);
  const profiles = await Promise.all(
    [320, 430].map(async (width) => {
      const context = await browser.newContext({
        hasTouch: true,
        isMobile: true,
        viewport: { width, height: width === 320 ? 360 : 800 },
        userAgent:
          width === 320
            ? "Mozilla/5.0 (Android) Chrome/120 Mobile"
            : "Mozilla/5.0 (iPhone) Version/17 Mobile Safari/605",
        reducedMotion: "reduce",
      });
      const page = await context.newPage();
      page.setDefaultTimeout(7000);
      await page.goto(origin);
      await signIn(page, "alpine", credentials.password, width === 320);
      return { context, page };
    }),
  );
  const [a, b] = [profiles[0]!, profiles[1]!];
  const oldCookie = (await b.context.cookies(origin))[0]!;
  assert(oldCookie.httpOnly && oldCookie.secure);
  const oldActor = (await (await b.context.request.get(origin + "/api/readiness")).json()) as {
    account_id: string;
  };
  const retry = a.page.getByRole("button", { name: "Retry" });
  await running.stop();
  await a.context.setOffline(true);
  await retry.tap();
  await a.page.getByText("Local instance unavailable").waitFor();
  assert(!(await a.page.innerText("main")).includes("alpine"));
  await a.context.setOffline(false);
  const restarted = await launch(database, running.port);
  await retry.tap();
  const remote = a.page.getByRole("button", { name: /Sign out Safari on iPhone, / });
  for (const colorScheme of ["dark", "light"] as const) {
    for (const { page } of profiles) {
      await page.emulateMedia({ colorScheme });
      await page.getByText("This device").waitFor();
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    }
    await remote.scrollIntoViewIfNeeded();
    await a.page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    assert(await a.page.evaluate(() => scrollY > 0));
  }
  await remote.tap();
  await remote.waitFor({ state: "detached" });
  await a.page.getByText("This device").waitFor();
  assert.equal(
    (
      await post(
        restarted.url,
        "sessions",
        { instance_id, account_id: oldActor.account_id },
        oldCookie.name + "=" + oldCookie.value,
      )
    ).status,
    401,
  );
  await b.page.reload();
  await b.page.getByText("Your session ended. Sign in again.").waitFor();
  assert(!(await b.page.innerText("main")).includes("alpine"));

  const sibling = await a.context.newPage();
  sibling.setDefaultTimeout(7000);
  let held!: () => void;
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    held = resolve;
  });
  const resumed = new Promise<void>((resolve) => {
    release = resolve;
  });
  let delivered!: () => void;
  const lateResponse = new Promise<void>((resolve) => {
    delivered = resolve;
  });
  await sibling.route(
    "**/api/readiness",
    async (route) => {
      const response = await route.fetch();
      held();
      await resumed;
      await route.fulfill({ response });
      delivered();
    },
    { times: 1 },
  );
  await sibling.goto(origin);
  await waiting;
  await a.page.getByRole("button", { name: "Sign out this device" }).tap();
  await sibling.getByText("Use your account on this instance.").waitFor();
  await signIn(a.page, "lake", credentials.password);
  await sibling.getByText("lake", { exact: true }).waitFor();
  release();
  await lateResponse;
  await sibling.getByText("This device").waitFor();
  for (const page of [a.page, sibling]) {
    assert(!(await page.innerText("main")).includes("alpine"));
    assert(!(await page.innerText("main")).includes("first workspace"));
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
  }
  database.sql("UPDATE sessions SET expires_at=now()");
  await retry.tap();
  await a.page.getByText("Your session ended. Sign in again.").waitFor();
  assert(!(await a.page.innerText("main")).includes("lake"));
  await Promise.all(profiles.map((profile) => profile.context.close()));
  await restarted.stop();
}

async function checkPhone(page: Page) {
  for (const colorScheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  }
}

async function browserWorkspaces(database: Postgres, browser: Browser, width: number) {
  const running = await launch(database);
  const instance_id = await identity(running.url);
  sessionCookie(
    await claim(running.url, {
      instance_id,
      username: "alex",
      password: workspacePassword,
      code: issueCode(database, "mobile-" + String(width)),
    }),
  );
  const origin = await webOrigin("127.0.0.1", running.url);
  async function signedIn(username: string) {
    const page = await browser.newPage({
      isMobile: true,
      hasTouch: true,
      viewport: { width, height: width === 320 ? 420 : 800 },
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(7000);
    if (width === 430 && username === "alex") {
      await page.addInitScript(() => {
        for (const storage of ["sessionStorage", "localStorage"])
          Object.defineProperty(window, storage, {
            get() {
              throw new DOMException("Storage is blocked", "SecurityError");
            },
          });
      });
    }
    await page.goto(origin);
    await signIn(page, username, workspacePassword, false, username === "bea");
    return page;
  }
  const page = await signedIn("alex");
  await page.getByLabel("Workspace name").waitFor();
  await page.route(
    "**/api/workspaces",
    async (route) => {
      await page.getByText("Checking workspace access…").waitFor();
      await checkPhone(page);
      await route.abort();
    },
    { times: 1 },
  );
  await page.reload();
  await page.getByText(/Could not check workspace access/).waitFor();
  await checkPhone(page);
  await page.getByRole("button", { name: "Retry" }).tap();
  const field = page.getByLabel("Workspace name");
  await field.waitFor();
  await checkPhone(page);
  if (width === 320) {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    assert(await page.evaluate(() => scrollY > 0));
    await field.scrollIntoViewIfNeeded();
  }
  await field.tap();
  await field.fill("   ");
  await page.keyboard.press("Enter");
  await page.getByText(/Use 1–100/).waitFor();
  assert(await field.evaluate((el) => document.activeElement === el));
  await field.fill("North");
  await page.route(
    "**/api/workspaces/create",
    async (route) => {
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      await route.abort();
    },
    { times: 1 },
  );
  await page.keyboard.press("Enter");
  await page.getByText(/Could not confirm creation/).waitFor();
  await checkPhone(page);
  const submit = page.getByRole("button", { name: "Create workspace" });
  await submit.tap();
  const current = (name: string) => page.getByRole("heading", { name, exact: true });
  await current("North").waitFor();
  // Whoever created it can get started, or go on Home.
  await current("Get started").waitFor();
  const north = page.url().replace("?page=start", "");
  await page.goto(north);
  await page.getByRole("heading", { name: "Welcome back, alex" }).waitFor();
  await phoneStation(page, width);
  assert(north.startsWith(origin + "/instances/" + instance_id + "/workspaces/"));
  // With storage blocked, nothing outlives the reload.
  const recent = page
    .getByRole("region", { name: "Recently visited" })
    .getByRole("button", { name: "Keyboard shortcuts" });
  await (width === 430 ? page.getByText("No apps yet.") : recent).waitFor();
  await page.getByRole("button", { name: "Open navigation" }).tap();
  const drawer = page.getByRole("dialog", { name: "Navigation" });
  await drawer.getByRole("button", { name: "Help" }).tap();
  await drawer.getByRole("button", { name: "Keyboard shortcuts" }).tap();
  await page.getByRole("heading", { name: "Keyboard shortcuts" }).waitFor();
  const shortcuts = page.url();
  assert.notEqual(shortcuts, north);
  await page.reload();
  await page.getByRole("heading", { name: "Keyboard shortcuts" }).waitFor();
  await page.goto(north);
  await current("North").waitFor();
  const switcher = page.getByRole("button", { name: "Switch workspace" });
  await switcher.press("Enter");
  const focusedItem = page.locator('[role="menuitem"]:focus');
  await focusedItem.waitFor();
  await page.keyboard.press("End");
  await focusedItem.filter({ hasText: "New workspace" }).waitFor();
  await page.keyboard.press("Enter");
  await field.waitFor();
  await field.fill("South");
  let committed = "";
  await page.route(
    "**/api/workspaces/create",
    async (route) => {
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      committed = ((await response.json()) as Workspace).workspace_id;
      await route.abort();
    },
    { times: 1 },
  );
  await submit.tap();
  await page.getByText(/Could not confirm creation/).waitFor();
  if (width === 430) {
    await page.getByRole("button", { name: "Cancel" }).tap();
    await newWorkspace();
    await page.getByText(/Enter the same name/).waitFor();
  }
  await page.reload();
  async function newWorkspace() {
    await switcher.tap();
    await page.getByRole("menuitem", { name: "New workspace" }).tap();
    await field.waitFor();
  }
  await newWorkspace();
  await page.getByText(/Enter the same name/).waitFor();
  await checkPhone(page);
  await field.fill("South");
  await submit.tap();
  await current("South").waitFor();
  const south = page.url().replace("?page=start", "");
  assert.equal(south, origin + "/instances/" + instance_id + "/workspaces/" + committed);
  assert.equal(page.url(), south + "?page=start");
  assert.notEqual(south, north);
  database.sql(readFileSync("apps/server/tests/fixtures/team.sql", "utf8"));
  if (width === 320) {
    const desktop = await browser.newPage({
      viewport: { width: 1200, height: 768 },
      hasTouch: true,
    });
    desktop.setDefaultTimeout(5000);
    await desktop.goto(north);
    await signIn(desktop, "alex", workspacePassword, false, true);
    await desktopStation(desktop, north, south);
    await desktop.getByRole("button", { name: "Settings", exact: true }).click();
    await desktop.getByRole("button", { name: "Sign out this device" }).click();
    await desktop.getByRole("button", { name: "Sign in" }).waitFor();
    await desktop.goto(north + "?page=shortcuts");
    await signIn(desktop, "cam", workspacePassword, false, true);
    await desktop.getByRole("heading", { name: "Keyboard shortcuts" }).waitFor();
    assert.equal(await desktop.getByRole("tab").count(), 1);
    assert.equal(
      await desktop
        .getByRole("separator", { name: "Resize the page list" })
        .getAttribute("aria-valuenow"),
      "240",
    );
    await desktop.keyboard.press("Control+k");
    const search = desktop.getByRole("combobox");
    for (const term of ["South", "New workspace"]) {
      await search.fill(term);
      await desktop.getByText("No matches").waitFor();
    }
    await search.press("Escape");
    await desktop.getByRole("dialog").waitFor({ state: "hidden" });
    await desktop.keyboard.press("Control+,");
    await desktop.getByRole("button", { name: "Workspace", exact: true }).click();
    await desktop.getByText("editor", { exact: true }).waitFor();
    await desktop.getByRole("button", { name: "Snowblocks instance" }).click();
    assert.equal(await desktop.getByRole("button", { name: "New workspace" }).count(), 0);
    await desktop.close();
    assert.equal(page.url(), south + "?page=start");
  }
  await switcher.tap();
  await page.getByRole("menuitem", { name: /North/ }).waitFor();
  assert.equal(await page.getByRole("menuitem").count(), 4);
  await checkPhone(page);
  await page.getByRole("menuitem", { name: /North/ }).tap();
  await current("North").waitFor();
  await page.getByRole("heading", { name: "Welcome back, alex" }).waitFor();
  assert.equal(page.url(), north);
  await page.goBack();
  await current("South").waitFor();
  await page.reload();
  await current("South").waitFor();
  await newWorkspace();
  assert.equal(await page.getByText(/Enter the same name/).count(), 0);
  await field.fill("South");
  let unconfirmed = "";
  await page.route(
    "**/api/workspaces/create",
    async (route) => {
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      unconfirmed = ((await response.json()) as Workspace).workspace_id;
      await route.abort();
    },
    { times: 1 },
  );
  await submit.tap();
  await page.getByRole("button", { name: "Start a separate request" }).tap();
  await submit.tap();
  await current("South").waitFor();
  assert.notEqual(page.url(), south);
  assert(!page.url().endsWith(unconfirmed));
  await page.goto(north.replace(instance_id, crypto.randomUUID()));
  await page.getByText("Workspace unavailable").waitFor();
  assert(!(await page.innerText("main")).includes("North"));
  await page.close();
  for (const username of ["bea", "operator", "guest"]) {
    const member = await signedIn(username);
    if (username === "bea") {
      await member.getByRole("heading", { name: "Welcome back, bea" }).waitFor();
      await member.getByRole("button", { name: "Switch workspace" }).tap();
      await member.getByRole("menuitem", { name: /South.*Viewer/i }).waitFor();
      assert.equal(await member.getByRole("menuitem").count(), 2);
      await member.getByRole("menuitem", { name: /South/ }).tap();
      await member.getByRole("heading", { name: "South" }).waitFor();
      assert.equal(member.url(), south);
      database.sql(
        "DELETE FROM memberships WHERE account_id=(SELECT id FROM accounts WHERE username='bea')",
      );
      await member.getByText("Your access to this workspace ended").waitFor();
      assert(!(await member.innerText("body")).includes("South"));
    } else {
      await member.getByText("No workspaces yet").waitFor();
      assert.equal(
        await member.getByRole("button", { name: "New workspace" }).count(),
        username === "operator" ? 1 : 0,
      );
      await member.getByText(/invitation link/).waitFor();
    }
    await checkPhone(member);
    await member.goto(north);
    await member.getByText("Workspace unavailable").waitFor();
    assert(!(await member.innerText("main")).includes("North"));
    await checkPhone(member);
    if (username === "guest") {
      // Model a later invitation grant outside the production API.
      database.sql(`INSERT INTO memberships(workspace_id, account_id, role)
        SELECT w.id, a.id, 'editor' FROM accounts a, workspaces w
        WHERE a.username='guest' AND w.name='North'`);
      await member.getByRole("button", { name: "Retry" }).tap();
      await member.getByRole("heading", { name: "North" }).waitFor();
    }
    await member.close();
  }
  await running.stop();
}

async function checkBrowserCookies(database: Postgres, browser: Browser) {
  const running = await launch(database);
  const instance_id = await identity(running.url);
  const code = issueCode(database, "cookie-" + browser.browserType().name());
  const credentials = { instance_id, username: "spruce", password: workspacePassword };
  const origin = await webOrigin("127.0.0.1", running.url);
  const page = await browser.newPage({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 320, height: 540 },
    colorScheme: "dark",
  });
  page.setDefaultTimeout(5000);
  const chromiumTest = browser.browserType() === chromium;
  if (chromiumTest) {
    await page.addInitScript(() =>
      Object.defineProperty(document, "cookie", {
        get: () => "",
        set: () => {},
        configurable: true,
      }),
    );
  }
  await page.goto(origin);
  async function submitClaim() {
    await page.getByLabel("Setup code").fill(code);
    await page.getByLabel("Username").fill(credentials.username);
    await page.getByLabel("Email address").fill("spruce@example.test");
    await page.getByLabel("Password").fill(credentials.password);
    await page.getByRole("button", { name: "Create administrator" }).tap();
  }
  await submitClaim();
  const guidance = page.getByText(/secure cookies/i);
  await guidance.waitFor();
  await checkPhone(page);
  assert.equal(await identity(running.url), instance_id);
  if (chromiumTest) {
    await page.evaluate(() => Reflect.deleteProperty(document, "cookie"));
    // The browser may accept a probe but drop Set-Cookie on the actual response.
    await page.route("**/api/claim", async (route) => {
      const response = await claim(running.url, route.request().postDataJSON());
      assert.equal(response.status, 204);
      await route.fulfill({ status: 204 });
    });
    await submitClaim();
    await page.getByText(/administrator was created/i).waitFor();
    await guidance.waitFor();
  } else {
    sessionCookie(await claim(running.url, { ...credentials, code }));
  }
  await page.close();
  for (const hostname of ["localhost", "127.0.0.1"]) {
    const login = await browser.newPage({ colorScheme: "light" });
    login.setDefaultTimeout(6000);
    await login.goto(await webOrigin(hostname, running.url));
    async function signInWithoutCookie() {
      const button = login.getByRole("button", { name: "Sign in" });
      await button.click();
      await login.getByLabel("Username").fill(credentials.username);
      await login.getByLabel("Password").fill(credentials.password);
      await button.click();
    }
    if (chromiumTest) {
      await login.route(
        "**/api/sign-in",
        async (route) => route.fulfill({ status: 409, json: { error: "access_changed" } }),
        { times: 1 },
      );
      await signInWithoutCookie();
      await login.getByText(/Access changed/).waitFor();
      await login.route("**/api/sign-in", async (route) => {
        const response = await post(running.url, "sign-in", route.request().postDataJSON());
        assert.equal(response.status, 204);
        await route.fulfill({ status: 204 });
      });
    }
    await signInWithoutCookie();
    await login.getByText(/secure cookies/i).waitFor();
    assert(!(await login.innerText("main")).includes(credentials.username));
    assert.equal(await login.getByText("This device").count(), 0);
    await login.close();
  }
  await running.stop();
}

async function retry(page: Page, message: string) {
  const ready = page.waitForResponse((response) => response.url().endsWith("/api/readiness"));
  await page.keyboard.press("Enter");
  await ready;
  await page.getByText(message).waitFor();
  assert.equal(await page.locator(":focus-visible").textContent(), "Retry");
}

assert(
  !(process.argv.includes("--browser") && process.argv.includes("--webkit")),
  "Choose --browser or --webkit. One run uses one engine.",
);
const mode = process.argv.includes("--browser")
  ? "browser"
  : process.argv.includes("--webkit")
    ? "webkit"
    : "api";
const only = process.argv.find((argument) => argument.startsWith("--only="))?.slice(7);

async function recovery(a: Postgres, b: Postgres, browser?: Browser) {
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
  if (pageA) {
    await retry(pageA, "This address now serves a different instance");
    assert.equal(await pageA.locator("input").count(), 0);
    await pageA.reload();
    await pageA.getByRole("button", { name: "Use this instance" }).press("Enter");
    await pageA.getByText("Ready for first setup").waitFor();
    await pageA.reload();
    await pageA.getByLabel("Setup code").waitFor();
    await pageA.getByRole("button", { name: "Retry" }).focus();
  }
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
  if (pageA) {
    const instance_id = await identity(recovered.url);
    sessionCookie(
      await claim(recovered.url, {
        instance_id,
        code: issueCode(a, "replacement"),
        username: "fresh",
        password: workspacePassword,
      }),
    );
    await retry(pageA, "This address now serves a different instance");
    assert.equal(await pageA.getByRole("button", { name: "Sign in" }).count(), 0);
    await pageA.getByRole("button", { name: "Use this instance" }).press("Enter");
    await pageA.getByRole("button", { name: "Sign in" }).waitFor();
  }
  a.stop();
  assert.equal((await fetch(recovered.url + "/api/readiness")).status, 503);

  a.start();
  const same = await fetch(recovered.url + "/api/readiness");
  assert.deepEqual(await same.json(), {
    status: pageA ? "claimed" : "setup_required",
    instance_id: "4a55d667-2648-4295-a0c9-c87edd1b7680",
  });
  a.reset();
  const next = await launch(a);
  await identity(next.url);
  assert.equal((await fetch(recovered.url + "/api/readiness")).status, 503);
  await next.stop();
  await recovered.stop();
  await other.stop();
  b.sql("UPDATE schema_migrations SET script = 'synthetic mismatch' WHERE version = 1");
  const incompatible = await launch(b);
  const mismatch = await fetch(incompatible.url + "/api/readiness");
  assert.equal(mismatch.status, 503);
  assert.deepEqual(await mismatch.json(), { status: "needs_attention" });
  assert.match(incompatible.logs(), /migration history mismatch/);
  b.sql("INSERT INTO schema_migrations VALUES(1000,'newer')");
  for (const [socket, reason] of [
    [b.socket, /newer schema/],
    [b.socket + "/missing", /connection failed/],
    ["relative", /absolute path/],
  ] as const) {
    const broken = await launch({ socket });
    assert.deepEqual(await (await fetch(broken.url + "/api/readiness")).json(), {
      status: "needs_attention",
    });
    assert.match(broken.logs(), reason);
    await broken.stop();
  }
}

/** The database that is frozen right now. An interrupt has to wake it, or it cannot be stopped. */
let frozen: number | undefined;

/** A server that is still waiting for its database stops when it is told to. */
async function stopsWhileStarting(database: Postgres) {
  const [pid] = readFileSync(path.join(database.socket, "data/postmaster.pid"), "utf8").split("\n");
  const port = await freePort();
  // It lets everyone connect and answers nobody.
  frozen = Number(pid);
  process.kill(frozen, "SIGSTOP");
  const child = spawn(binary, [], {
    env: {
      ...{ PATH: process.env.PATH, SNOWBLOCKS_DATABASE_SOCKET: database.socket },
      ...{ SNOWBLOCKS_HOST: "127.0.0.1", SNOWBLOCKS_PORT: String(port) },
    },
    stdio: "ignore",
  });
  servers.add(child);
  try {
    let status = "";
    for (let i = 0; status !== "starting" && i < 100; i++) {
      await delay(50);
      const answer = await fetch(`http://127.0.0.1:${port}/api/readiness`).catch(() => undefined);
      status = answer ? ((await answer.json()) as { status: string }).status : "";
    }
    assert.equal(status, "starting");
    const started = performance.now();
    await stop(child);
    assert(performance.now() - started < 3000, "It waited for the database before it stopped");
  } finally {
    process.kill(Number(pid), "SIGCONT");
    frozen = undefined;
  }
}

/** Starts the browser this run is about the first time a journey asks for it. */
type Open = () => Promise<Browser>;
type Journey = (a: Postgres, b: Postgres, open: Open) => Promise<void>;

/** Independent journeys, slowest first. Each has its own process and an empty, running `a`. */
const browserJourneys: Record<string, Journey> = {
  "pending-browser": async (a, _, open) => browserPending(a, await open(), "cases"),
  "live-browser": async (a, _, open) => browserLive(a, await open()),
  "pending-orders": async (a, _, open) => browserPending(a, await open(), "orders"),
  rename: async (a, _, open) => checkRename(a, await open()),
  "apart-browser": async (a, b, open) => checkApart(a, b, await open()),
  "pace-browser": async (a, _, open) => checkPace(a, await open()),
  "converge-browser": async (a, b, open) => {
    b.start();
    await browserConverge([a, b], await open());
  },
  "reopen-browser": async (a, _, open) => browserReopen(a, await open()),
  "stores-browser": async (a, _, open) => browserStores(a, await open()),
  "opening-browser": async (a, _, open) => browserOpening(a, await open()),
  "workspaces-320": async (a, _, open) => browserWorkspaces(a, await open(), 320),
  "restarts-browser": async (a, _, open) => browserRestarts(a, await open()),
  "arrange-browser": async (a, _, open) => browserArrange(a, await open()),
  "find-browser": async (a, _, open) => browserFind(a, await open()),
  "team-browser": async (a, _, open) => browserTeam(a, await open()),
  "invitations-browser": async (a, _, open) => browserInvitations(a, await open()),
  "joining-browser": async (a, _, open) => browserJoining(a, await open()),
  "transfer-browser": async (a, _, open) => browserTransfer(a, await open()),
  "departure-browser": async (a, _, open) => browserDeparture(a, await open()),
  "passwords-browser": async (a, _, open) => browserPasswords(a, await open()),
  "reset-browser": async (a, _, open) => browserReset(a, await open()),
  "held-up-browser": async (a, _, open) => browserHeldUp(a, await open()),
  "helper-browser": async (a, _, open) => browserHelper(a, await open()),
  "founder-browser": async (a, _, open) => browserFounder(a, await open()),
  "teammate-browser": async (a, _, open) => browserTeammate(a, await open()),
  "reopen-killed": (a) => browserKilled(a),
  "reopen-combined": (a) => browserKilledAndRestored(a),
  "block-recovery-browser": async (a, _, open) => browserBlockRecovery(a, await open()),
  "workspaces-430": async (a, _, open) => browserWorkspaces(a, await open(), 430),
  "blocks-browser": async (a, _, open) => browserBlocks(a, await open()),
  "restore-browser": async (a, _, open) => browserRestore(a, await open()),
  "reopen-restored": async (a, _, open) => browserReopenRestored(a, await open()),
  "reconnect-browser": async (a, _, open) => browserReconnect(a, await open()),
  "sign-in-browser": async (a, _, open) => {
    const browser = await open();
    await checkBrowserApproval(a, browser);
    a.reset();
    await claimThroughBrowser(a, browser);
    a.reset();
    await browserSessions(a, browser);
  },
  "block-edits-browser": async (a, _, open) => browserBlockEdits(a, await open()),
};
/** Those about coming back, where each browser has its own ways to sleep and to store. */
const webkitJourneys: Record<string, Journey> = Object.fromEntries(
  [
    ["reopen-browser", browserReopen],
    ["stores-browser", browserStores],
    ["restarts-browser", browserRestarts],
    ["restore-browser", browserRestore],
    ["reopen-restored", browserReopenRestored],
    ["reconnect-browser", browserReconnect],
  ].map(([name, journey]) => [
    name as string,
    async (a: Postgres, _: Postgres, open: Open) =>
      (journey as typeof browserReopen)(a, await open()),
  ]),
);
webkitJourneys["converge-browser"] = async (a, b, open) => {
  b.start();
  await browserConverge([a, b], await open(), false);
};
const journeys: Record<string, Journey> = {
  ...(mode === "browser" ? browserJourneys : {}),
  ...(mode === "webkit" ? webkitJourneys : {}),
  "sign-in": async (a, b) => {
    b.start();
    const other = await launch(b);
    await claimThroughApi(a, other.url);
    await checkRecovery(a, b, other.url);
    a.reset();
    await checkClientAuthorization(a, other.url);
    a.reset();
    await checkGuards(a);
    await other.stop();
  },
  recovery: async (a, b, open) => recovery(a, b, mode === "browser" ? await open() : undefined),
  "stops-while-starting": (a) => stopsWhileStarting(a),
  memberships: async (a, b) => {
    b.start();
    await migrateAccount(a);
    a.reset();
    const businesses = await setupBusinesses(a);
    a.sql(readFileSync("apps/server/tests/fixtures/team.sql", "utf8"));
    const other = await launch(b);
    await checkIndependentBusiness(b, other.url, businesses);
    await other.stop();
    await checkMemberships(a, businesses);
    await businesses.server.stop();
  },
  team: async (a) => {
    await checkTeam(a);
    a.reset();
    await upgradeTeam(a);
  },
  invitations: (a) => checkInvitations(a),
  "invitations-interrupted": (a) => checkInterruptedInvitations(a),
  "live-people": (a) => checkLivePeople(a),
  ownership: (a) => checkOwnership(a),
  "ownership-interrupted": (a) => checkInterruptedOwnership(a),
  "live-endings": (a) => checkLiveEndings(a),
  addresses: (a) => checkAddresses(a),
  passwords: (a) => checkPasswords(a),
  "passwords-interrupted": (a) => checkInterruptedPasswords(a),
  "password-flood": (a) => checkFlood(a),
  "password-attempts": (a) => checkAttempts(a),
  "password-tidying": (a) => checkTidying(a),
  "passwords-upgrade": (a, b) => upgradePasswords(a, b),
  blocks: (a) => checkBlocks(a),
  "block-edits": (a) => checkBlockEdits(a),
  live: (a) => checkLive(a),
  layout: (a) => checkLayout(a),
  histories: (a, b) => checkHistories(a, b),
  ...(mode === "api"
    ? {}
    : { cookies: async (a, _, open) => checkBrowserCookies(a, await open()) }),
};

const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

async function runJourney(name: string) {
  const journey = journeys[name];
  assert(journey, `Choose one of ${Object.keys(journeys).join(", ")}`);
  const databases: Postgres[] = [];
  function cleanupDatabases() {
    for (const db of databases) {
      db.close();
      assert(!existsSync(db.socket));
    }
  }
  // PostgreSQL runs outside the foreground process group. One Ctrl-C reaches
  // this process from the terminal and again from the runner, so keep listening:
  // without a listener the second one would end the cleanup halfway.
  for (const signal of signals)
    process.on(signal, () => {
      if (frozen !== undefined) process.kill(frozen, "SIGCONT");
      for (const child of servers) child.kill();
      cleanupDatabases();
      process.exit(1);
    });
  const a = Postgres.disposable();
  const b = Postgres.disposable();
  const local = Postgres.local();
  databases.push(a, b, local);
  console.log(`Databases in ${databases.map((db) => db.socket).join(" ")}`);
  let browser: Browser | undefined;
  try {
    assert.throws(() => local.reset(), /persistent/);
    a.start();
    await journey(a, b, async () => {
      return (browser ??= await (name in webkitJourneys && mode === "webkit"
        ? launchWebKit()
        : mode === "webkit"
          ? webkit.launch()
          : launchChromium()));
    });
  } finally {
    await Promise.all([...servers].map(stop));
    await browser?.close();
    await stopPreviews();
    cleanupDatabases();
  }
}

/** Run every journey, a few at a time, and show the output of any that fail. */
async function runAll() {
  // It measures how quick the pages are. On a small computer it has to be alone for that.
  const small = availableParallelism() < 8;
  const alone = small ? ["pace-browser"] : [];
  const waiting = Object.keys(journeys).filter((name) => !alone.includes(name));
  const last = Object.keys(journeys).filter((name) => alone.includes(name));
  const running = new Set<ReturnType<typeof spawn>>();
  const failed: string[] = [];
  // Stay until every journey has cleaned up, however often this is repeated.
  for (const signal of signals)
    process.on(signal, () => {
      waiting.length = last.length = 0;
      failed.push(signal);
      for (const child of running) child.kill(signal);
    });
  async function next() {
    for (let name = waiting.shift(); name; name = waiting.shift()) {
      const started = performance.now();
      const child = spawn(
        process.execPath,
        [process.argv[1]!, ...process.argv.slice(2), `--only=${name}`],
        { stdio: ["ignore", "pipe", "pipe"] },
      );
      running.add(child);
      let output = "";
      for (const stream of [child.stdout, child.stderr])
        stream.setEncoding("utf8").on("data", (text: string) => (output += text));
      const [code] = (await once(child, "close")) as [number | null];
      running.delete(child);
      const seconds = Math.round((performance.now() - started) / 1000);
      console.log(`${code === 0 ? "passed" : "FAILED"} ${name} in ${seconds}s`);
      if (code !== 0) {
        failed.push(name);
        console.log(output);
      }
    }
  }
  // macOS allows 32 PostgreSQL servers at once by default. A journey uses one or two.
  const lanes = small ? 2 : Math.min(6, Math.floor(availableParallelism() / 2.5));
  await Promise.all(Array.from({ length: lanes }, next));
  waiting.push(...last);
  await next();
  assert(!failed.length, `Failed: ${failed.join(", ")}. Repeat one with --only=NAME.`);
}

if (only) await runJourney(only);
else {
  await runAll();
  console.log(
    `Instance checks passed (${{ api: "API", browser: "API and Chromium, with finding blocks again", webkit: "API and WebKit" }[mode]}). Isolation, migration recovery, private setup, concurrent claims, sign-in, isolated revocation, administrator recovery, expiry, attempt limits, workspace retries, membership isolation, team roles and removal, transferred ownership, departures and deletions, one-use invitations, links for a new password, retry-safe blocks in commit order, conflicting edits and removals, live changes, pending edits, restored histories, reopening from what a device kept, and cleanup verified.`,
  );
}

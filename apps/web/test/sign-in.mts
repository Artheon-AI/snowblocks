import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import {
  claim,
  identity,
  issueCode,
  launch,
  post,
  recover,
  sessionCookie,
  type Session,
} from "./support.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

export async function checkRecovery(database: Postgres, other: Postgres, otherUrl: string) {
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

export async function checkGuards(database: Postgres) {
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
    "INSERT INTO accounts(username,name,email,password_hash) SELECT 'cedar','cedar','cedar@example.test',password_hash FROM accounts WHERE instance_admin",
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
  assert.deepEqual(await read(first), { status: "session_ended", files: "missing", instance_id });
  assert.equal((await post(url, "sessions", actor, first)).status, 401);
  assert.equal((await post(url, "sessions", otherActor, second)).status, 200);
  for (let i = 0; i < 7; i++) sessionCookie(await post(url, "sign-in", member));
  assert.equal(database.sql("SELECT count(*) FROM sessions WHERE expires_at<=now()"), "0");
  assert.deepEqual(await read(first), { status: "session_ended", files: "missing", instance_id });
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

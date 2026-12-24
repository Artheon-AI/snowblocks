import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import type { Browser } from "playwright";

import {
  claim,
  currentActor,
  freePort,
  issueCode,
  launch,
  native,
  nextRequest,
  post,
  sessionCookie,
  webOrigin,
  workspacePassword,
  type Session,
} from "./support.mts";
import type { Postgres } from "../../../scripts/postgres.ts";
import { draw } from "./passwords.mts";
import { expect, fits } from "./team.mts";

type Request = { link: string; code: string; expires_in: number; ask_again_in: number };
const digest = (secret: string) => createHash("sha256").update(secret).digest("hex");
const refused = (error: string) => ({ error });

/** What a terminal does to sign in, and what the person does about it in a browser. */
export function terminals(
  url: string,
  person: { cookie: string; actor: { instance_id: string; account_id: string } },
) {
  const { instance_id } = person.actor;
  const answer = (request: string, allow: boolean, { actor, cookie } = person, origin = url) =>
    post(url, "terminal-sign-in/answer", { actor, request, allow }, cookie, origin);
  const start = (changes = {}, extra = {}) =>
    native(
      url,
      "terminal-sign-in/start",
      { instance_id, challenge: digest(draw()), name: "aspen-vps", ...changes },
      "",
      extra,
    );
  return {
    answer,
    start,
    /** A terminal that keeps its secret. */
    begin: async (name = "aspen-vps") => {
      const secret = draw();
      const started = await start({ challenge: digest(secret), name });
      const request = JSON.parse(await expect(started, 200)) as Request;
      return { secret, id: request.link.split("/").pop()!, ...request };
    },
    look: (request: string, { actor, cookie } = person) =>
      post(url, "terminal-sign-in/preview", { actor, request }, cookie),
    collect: (secret: string, changes = {}, extra = {}) =>
      native(url, "terminal-sign-in/collect", { instance_id, secret, ...changes }, "", extra),
  };
}

/** A terminal gets a session only with its own secret, and only after a browser allowed it. */
export async function checkTerminals(database: Postgres) {
  const running = await launch(database);
  const { url } = running;
  const { instance_id } = (await (await fetch(url + "/api/readiness")).json()) as {
    instance_id: string;
  };
  const cookie = sessionCookie(
    await claim(url, {
      instance_id,
      username: "aspen",
      password: "synthetic aspen password",
      code: issueCode(database, "terminals"),
    }),
  );
  const person = { cookie, actor: await currentActor(url, cookie) };
  const { actor } = person;
  const { answer, begin, start, look, collect } = terminals(url, person);
  const reason = async (response: Response, status: number, error: string) =>
    assert.deepEqual(JSON.parse(await expect(response, status)), refused(error));
  const sessions = async () =>
    JSON.parse(await expect(await post(url, "sessions", actor, cookie), 200)) as Session[];
  const works = async (token: string) =>
    (await native(url, "sessions", actor, token)).status === 200;

  // The link leads to the web client and names nothing that collects a session.
  const first = await begin();
  assert.match(first.link, /^http:\/\/127\.0\.0\.1:5173\/connect\/[0-9a-f]{32}$/);
  assert.match(first.code, /^[BCDFGHJKLMNPQRSTVWXZ]{4}-[BCDFGHJKLMNPQRSTVWXZ]{4}$/);
  assert(first.expires_in > 590 && first.expires_in <= 600);
  assert(first.ask_again_in >= 2 && first.ask_again_in <= 5);

  // Looking changes nothing. A terminal that asks again at once is told to wait longer.
  for (const pause of [first.ask_again_in, 10]) {
    const seen = JSON.parse(await expect(await look(first.id), 200)) as { expires_at: string };
    assert.deepEqual(seen, {
      code: first.code,
      name: "aspen-vps",
      expires_at: seen.expires_at,
    });
    assert.deepEqual(JSON.parse(await expect(await collect(first.secret), 200)), {
      status: "waiting",
      ask_again_in: pause,
    });
  }

  // Neither the link, the code nor the digest is the secret.
  await expect(await answer(first.id, true), 204);
  for (const guess of [first.id, first.code, draw()])
    await reason(await collect(guess), 404, "sign_in_unknown");
  await reason(await collect(digest(first.secret)), 404, "sign_in_unknown");
  // A page can never collect it, even on the instance's own origin.
  for (const extra of [{ origin: url }, { "sec-fetch-site": "same-origin" }] as const) {
    await expect(await collect(first.secret, {}, extra), 400);
    await expect(await start({}, extra), 400);
  }
  await expect(await collect(first.secret, { instance_id: crypto.randomUUID() }), 403);

  const collected = await collect(first.secret);
  assert.equal(collected.headers.get("cache-control"), "no-store");
  assert(!collected.headers.has("set-cookie"));
  const session = JSON.parse(await expect(collected, 200)) as { token: string };
  assert.match(session.token, /^[0-9a-f]{32}$/);
  assert.deepEqual(session, {
    status: "allowed",
    instance_id,
    username: "aspen",
    token: session.token,
  });
  assert(await works(session.token));
  assert.deepEqual((await sessions()).map(({ device }) => device).toSorted(), [
    "Browser",
    "CLI on aspen-vps",
  ]);

  // The same answer again is no second one, because the first may have got lost.
  await expect(await answer(first.id, true), 204);
  await reason(await answer(first.id, false), 410, "sign_in_used");
  await reason(await look(first.id), 410, "sign_in_used");
  // Two have the secret then, so neither keeps the session.
  await reason(await collect(first.secret), 410, "sign_in_used");
  assert(!(await works(session.token)));
  await reason(await collect(first.secret), 410, "sign_in_used");

  const unwanted = await begin();
  await expect(await answer(unwanted.id, false), 204);
  await expect(await answer(unwanted.id, false), 204);
  await reason(await answer(unwanted.id, true), 410, "sign_in_refused");
  await reason(await look(unwanted.id), 410, "sign_in_refused");
  await reason(await collect(unwanted.secret), 410, "sign_in_refused");

  // Ten minutes later, whether or not someone allowed it.
  const late = [await begin(), await begin()] as const;
  await expect(await answer(late[1].id, true), 204);
  database.sql("UPDATE terminal_requests SET expires_at = now() WHERE collected_at IS NULL");
  for (const { id, secret } of late) {
    await reason(await collect(secret), 410, "sign_in_expired");
    await reason(await look(id), 410, "sign_in_expired");
  }
  await reason(await answer(late[0].id, true), 410, "sign_in_expired");

  // Only a browser allows one, whichever way another client shows its session.
  const own = await begin();
  await expect(await answer(own.id, true), 204);
  const terminal = JSON.parse(await expect(await collect(own.secret), 200)) as { token: string };
  const next = await begin();
  const allow = { actor, request: next.id, allow: true };
  await expect(await native(url, "terminal-sign-in/answer", allow, terminal.token), 403);
  const disguised = cookie.replace(/=.*/, "=" + terminal.token);
  await reason(await answer(next.id, true, { actor, cookie: disguised }), 403, "forbidden");
  await expect(await answer(next.id, true, { actor, cookie: "" }), 401);
  await expect(await answer(next.id, true, person, "http://127.0.0.1:49321"), 400);
  await expect(await look(next.id, { actor, cookie: "" }), 401);
  const stranger = { ...actor, account_id: crypto.randomUUID() };
  await expect(await answer(next.id, true, { actor: stranger, cookie }), 401);
  await reason(await look(draw()), 404, "sign_in_unknown");
  await reason(await answer(draw(), true), 404, "sign_in_unknown");
  assert.equal(
    (JSON.parse(await expect(await collect(next.secret), 200)) as { status: string }).status,
    "waiting",
  );

  // Whoever allowed it signed out before the terminal came.
  const elsewhere = sessionCookie(
    await post(url, "sign-in", {
      instance_id,
      username: "aspen",
      password: "synthetic aspen password",
    }),
  );
  await expect(await answer(next.id, true, { actor, cookie: elsewhere }), 204);
  const other = JSON.parse(
    await expect(await post(url, "sessions", actor, elsewhere), 200),
  ) as Session[];
  const ended = other.find(({ current }) => current)!.id;
  await expect(await post(url, "sessions/revoke", { actor, session_id: ended }, cookie), 204);
  await reason(await collect(next.secret), 404, "sign_in_unknown");

  // The name is whatever a terminal says, so nothing in it can act on a screen.
  const odd = await begin("\u001b[31m Nora\u202e's\n\u0000 Mac_1.local " + "x".repeat(100));
  const { name } = JSON.parse(await expect(await look(odd.id), 200)) as { name: string };
  assert.equal(name, ("31m Noras Mac_1.local " + "x".repeat(100)).slice(0, 64));
  await reason(await start({ name: "\u001b\n" }), 422, "invalid_name");
  await reason(await start({ challenge: "short" }), 400, "invalid_request");

  // Many strangers ask at once and hold up the count. Whoever is signed in goes on working, others
  // still sign in with a password, and a terminal that already has a link gets its answer.
  const early = await begin();
  database.sql(`DELETE FROM attempts;
    CREATE FUNCTION hold() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN PERFORM pg_sleep(0.05); RETURN NEW; END $$;
    CREATE TRIGGER hold BEFORE INSERT ON attempts FOR EACH ROW WHEN (NEW.kind = 'terminal')
      EXECUTE FUNCTION hold()`);
  let over = false;
  const crowd = Promise.all(Array.from({ length: 120 }, () => start())).then((all) => {
    over = true;
    return all;
  });
  for (let i = 0; i < 5; i++) {
    await expect(await post(url, "sessions", actor, cookie), 200);
    const password = "synthetic aspen password";
    await expect(await post(url, "sign-in", { instance_id, username: "aspen", password }), 204);
  }
  assert(!over, "The strangers were done before anyone else came");
  for (const response of await crowd)
    if (response.status !== 200) await reason(response, 429, "busy");
  database.sql("DROP FUNCTION hold CASCADE");
  // As fast as they can now, and still only so many get into the database.
  const counted = () =>
    Number(database.sql("SELECT count(*) FROM attempts WHERE kind = 'terminal'"));
  for (let i = 0; i < 4; i++) {
    const flood = await Promise.all(Array.from({ length: 100 }, () => start()));
    for (const response of flood)
      if (response.status !== 200) await reason(response, 429, "rate_limited");
  }
  assert.equal(counted(), 300);
  await reason(await start(), 429, "rate_limited");
  await expect(await post(url, "sessions", actor, cookie), 200);
  await expect(await answer(early.id, true), 204);
  await expect(await collect(early.secret), 200);
  assert(!running.logs().includes(first.id) && !running.logs().includes(first.secret));
  await running.stop();
}

/** Someone opens the link of a terminal on a phone, signs in there and answers. */
export async function browserTerminals(database: Postgres, browser: Browser) {
  const webPort = await freePort();
  const running = await launch(database, 0, undefined, webPort);
  const origin = await webOrigin("127.0.0.1", running.url, webPort);
  const { instance_id } = (await (await fetch(running.url + "/api/readiness")).json()) as {
    instance_id: string;
  };
  const login = { instance_id, username: "aspen", password: workspacePassword };
  const cookie = sessionCookie(
    await claim(running.url, { ...login, code: issueCode(database, "terminals") }),
  );
  const person = { cookie, actor: await currentActor(running.url, cookie) };
  const workspace = { creation_id: crypto.randomUUID(), name: "Aspen Works", first_setup: true };
  const body = { actor: person.actor, ...workspace };
  await expect(await post(running.url, "workspaces/create", body, cookie), 200);
  const { begin, collect } = terminals(running.url, person);
  const status = async (secret: string) => {
    const answer = (await (await collect(secret)).json()) as { status?: string; error?: string };
    return answer.status ?? answer.error;
  };
  const context = await browser.newContext({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 320, height: 640 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const allow = page.getByRole("button", { name: "Allow", exact: true });
  const says = (title: string) => page.getByRole("heading", { name: title }).waitFor();

  // Signing in on the way leads back to the same question, and answers nothing.
  const first = await begin("aspen-with-a-rather-long-name-for-a-machine.example.test");
  assert(first.link.startsWith(origin + "/connect/"));
  await page.goto(first.link);
  await page.getByLabel("Username").fill(login.username);
  await page.getByLabel("Password", { exact: true }).fill(login.password);
  await fits(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).tap();
  await page.getByText(first.code, { exact: true }).waitFor();
  await page.getByText("A terminal that calls itself aspen-with-a-rather").waitFor();
  await fits(page);
  assert.equal(page.url(), first.link);
  assert.equal(await status(first.secret), "waiting");
  await allow.focus();
  await page.keyboard.press("Enter");
  await says("You’re signed in there");
  assert.equal(await status(first.secret), "allowed");
  await page.reload();
  await says("This link was already used");
  assert.equal(await allow.count(), 0);

  const unwanted = await begin();
  await page.goto(unwanted.link);
  await page.getByRole("button", { name: "Don’t allow" }).tap();
  await says("Nobody was signed in");
  assert.equal(await status(unwanted.secret), "sign_in_refused");

  // Nobody knows whether the answer arrived, so the same one again has to be right.
  const lost = await begin();
  await page.goto(lost.link);
  await allow.waitFor();
  await nextRequest(page, "**/api/terminal-sign-in/answer").losesReply();
  await allow.tap();
  await page.getByText("Could not confirm your answer").waitFor();
  await allow.tap();
  await says("You’re signed in there");
  const { token } = (await (await collect(lost.secret)).json()) as { token: string };
  const works = async () =>
    (await native(running.url, "sessions", person.actor, token)).status === 200;
  assert(await works());

  // Settings names the terminal, and ends it from there.
  await page.goto(origin);
  await page.getByRole("button", { name: "Open navigation" }).tap();
  await page.getByRole("button", { name: "Settings", exact: true }).tap();
  const there = page.getByRole("button", { name: /^Log out CLI on aspen-vps, / });
  await there.tap();
  await there.waitFor({ state: "detached" });
  await page.getByText("CLI on aspen-with-a-rather").waitFor();
  await fits(page);
  assert.equal(await works(), false);

  const late = await begin();
  await page.goto(late.link);
  await allow.waitFor();
  database.sql("UPDATE terminal_requests SET expires_at = now() WHERE collected_at IS NULL");
  await allow.tap();
  await says("This link has expired");
  assert.equal(await status(late.secret), "sign_in_expired");
  await page.goto(origin + "/connect/nothing");
  await says("This sign-in link isn’t valid");

  // A page framing the question could trick a person into allowing it.
  const framed = await begin();
  await page.goto(origin);
  await page.evaluate((src) => {
    const frame = document.createElement("iframe");
    frame.src = src;
    document.body.append(frame);
  }, framed.link);
  await page.frameLocator("iframe").getByText("This sign-in link isn’t valid").waitFor();

  // Someone else is at this browser.
  await page.goto(framed.link);
  await page.getByRole("button", { name: "Use another account" }).tap();
  await page.getByLabel("Username").waitFor();
  assert.equal(page.url(), framed.link);
  assert.equal(await status(framed.secret), "waiting");
  await context.close();
  await running.stop();
}

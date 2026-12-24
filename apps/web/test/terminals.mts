import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import {
  claim,
  currentActor,
  issueCode,
  launch,
  native,
  post,
  sessionCookie,
  type Session,
} from "./support.mts";
import type { Postgres } from "../../../scripts/postgres.ts";
import { draw } from "./passwords.mts";
import { expect } from "./team.mts";

type Request = { link: string; code: string; expires_in: number; ask_again_in: number };
const refused = (error: string) => ({ error });

/** What a terminal does to sign in, and what the person does about it in a browser. */
function terminals(
  url: string,
  person: { cookie: string; actor: { instance_id: string; account_id: string } },
) {
  const { instance_id } = person.actor;
  const answer = (request: string, allow: boolean, { actor, cookie } = person, origin = url) =>
    post(url, "terminal-sign-in/answer", { actor, request, allow }, cookie, origin);
  return {
    answer,
    start: (changes = {}, extra = {}) =>
      native(
        url,
        "terminal-sign-in/start",
        {
          instance_id,
          challenge: createHash("sha256").update(draw()).digest("hex"),
          name: "aspen-vps",
          ...changes,
        },
        "",
        extra,
      ),
    /** A terminal that keeps its secret. */
    async begin(name = "aspen-vps") {
      const secret = draw();
      const challenge = createHash("sha256").update(secret).digest("hex");
      const started = await this.start({ challenge, name });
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
  const begins = begin.bind({ start });
  const reason = async (response: Response, status: number, error: string) =>
    assert.deepEqual(JSON.parse(await expect(response, status)), refused(error));
  const sessions = async () =>
    JSON.parse(await expect(await post(url, "sessions", actor, cookie), 200)) as Session[];
  const works = async (token: string) =>
    (await native(url, "sessions", actor, token)).status === 200;

  // The link leads to the web client and names nothing that collects a session.
  const first = await begins();
  assert.match(first.link, /^http:\/\/127\.0\.0\.1:5173\/connect\/[0-9a-f]{32}$/);
  assert.match(first.code, /^[BCDFGHJKLMNPQRSTVWXZ]{4}-[BCDFGHJKLMNPQRSTVWXZ]{4}$/);
  assert(first.expires_in > 590 && first.expires_in <= 600);
  assert(first.ask_again_in >= 2 && first.ask_again_in <= 5);

  // Looking changes nothing.
  for (let i = 0; i < 2; i++) {
    const seen = JSON.parse(await expect(await look(first.id), 200)) as { expires_at: string };
    assert.deepEqual(seen, {
      code: first.code,
      name: "aspen-vps",
      expires_at: seen.expires_at,
    });
    assert.deepEqual(JSON.parse(await expect(await collect(first.secret), 200)), {
      status: "waiting",
      ask_again_in: first.ask_again_in,
    });
  }

  // Neither the link, the code nor the digest is the secret.
  const challenge = createHash("sha256").update(first.secret).digest("hex");
  await expect(await answer(first.id, true), 204);
  for (const guess of [first.id, first.code, draw()])
    await reason(await collect(guess), 404, "sign_in_unknown");
  await reason(await collect(challenge), 404, "sign_in_unknown");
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

  const unwanted = await begins();
  await expect(await answer(unwanted.id, false), 204);
  await expect(await answer(unwanted.id, false), 204);
  await reason(await answer(unwanted.id, true), 410, "sign_in_refused");
  await reason(await look(unwanted.id), 410, "sign_in_refused");
  await reason(await collect(unwanted.secret), 410, "sign_in_refused");

  // Ten minutes later, whether or not someone allowed it.
  const late = [await begins(), await begins()] as const;
  await expect(await answer(late[1].id, true), 204);
  database.sql("UPDATE terminal_requests SET expires_at = now() WHERE collected_at IS NULL");
  for (const { id, secret } of late) {
    await reason(await collect(secret), 410, "sign_in_expired");
    await reason(await look(id), 410, "sign_in_expired");
  }
  await reason(await answer(late[0].id, true), 410, "sign_in_expired");

  // Only a browser allows one, whichever way another client shows its session.
  const own = await begins();
  await expect(await answer(own.id, true), 204);
  const terminal = JSON.parse(await expect(await collect(own.secret), 200)) as { token: string };
  const next = await begins();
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
  const odd = await begins("\u001b[31m Nora\u202e's\n\u0000 Mac_1.local " + "x".repeat(100));
  const { name } = JSON.parse(await expect(await look(odd.id), 200)) as { name: string };
  assert.equal(name, ("31m Noras Mac_1.local " + "x".repeat(100)).slice(0, 64));
  await reason(await start({ name: "\u001b\n" }), 422, "invalid_name");
  await reason(await start({ challenge: "short" }), 400, "invalid_request");

  // Until each terminal has a limit of its own, all of them share one.
  let limited: Response | undefined;
  for (let i = 0; i < 31 && limited?.status !== 429; i++) limited = await start();
  assert(limited);
  await reason(limited, 429, "rate_limited");
  await expect(await post(url, "sessions", actor, cookie), 200);
  assert(!running.logs().includes(first.id) && !running.logs().includes(first.secret));
  await running.stop();
}

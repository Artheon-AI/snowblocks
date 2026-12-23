import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { invitee, inviter } from "./invitations.mts";
import {
  arriving,
  asking,
  draw,
  forgive,
  fresh,
  holds,
  later,
  mailing,
  refused,
  secretIn,
  settled,
  what,
} from "./passwords.mts";
import { launch, post, sessionCookie, workspacePassword } from "./support.mts";
import { expect, seedTeam, signIn, waitForLock } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

const release = (database: Postgres) => database.sql("DROP FUNCTION hold CASCADE");
const stranger = () => `nobody-${draw().slice(0, 12)}`;
async function timed<T>(work: Promise<T>) {
  const start = performance.now();
  const result = await work;
  return { result, ms: performance.now() - start };
}

/** Strangers try invented names, slowly and then as fast as they can. Nobody else is stopped. */
export async function checkFlood(database: Postgres) {
  const { running, instance_id } = await seedTeam(database, "password-flood");
  const { url } = running;
  const ask = asking(url, instance_id);
  const [alex, cam, bea] = [
    await ask.enter("alex"),
    await ask.enter("cam"),
    await ask.enter("bea"),
  ];
  const north = await (await signIn(url, instance_id, "alex")).enter("North");
  const { secret: invitation } = await inviter(north).link("viewer");
  const { secret: another } = await inviter(north).link("viewer");
  const [link, second] = [draw(), draw()];
  await expect(await ask.makeLink(alex, bea.actor.account_id, link), 200);

  // As many as make a minute crowded, and then about one in a second.
  const guess = () =>
    ask.login(stranger(), "a wrong guess, again").then(
      (r) => r.status,
      () => 0,
    );
  for (let i = 0; i < 15; i++) assert((await Promise.all([1, 2, 3, 4].map(guess))).every(Boolean));
  const guesses = Array.from({ length: 4 }, guess);
  let going = true;
  const slowly = (async () => {
    for (const until = Date.now() + 20_000; going && Date.now() < until;) {
      await delay(900);
      guesses.push(guess());
    }
  })();
  await delay(2500);
  // Whoever waits holds no connection and no slot, so the others do not notice.
  const page = await timed(fetch(url + "/api/readiness"));
  assert(page.result.ok && page.ms < 1000, `The instance answered after ${String(page.ms)} ms`);
  const known = await timed(
    Promise.all([
      ask.change(cam, workspacePassword, fresh),
      ask.reset(link),
      ask.makeLink(alex, cam.actor.account_id, second),
      invitee(url, instance_id).join(invitation, "erin"),
    ]),
  );
  assert.deepEqual(
    known.result.map((r) => r.status),
    [204, 204, 200, 200],
  );
  assert(known.ms < 3500, `People who are known waited ${String(known.ms)} ms`);
  // A sign-in waits its four seconds like those of the strangers, and works each time.
  for (const [name, password] of [
    ["cam", fresh],
    ["bea", fresh],
    ["alex", workspacePassword],
  ] as const) {
    const { result, ms } = await timed(ask.login(name, password));
    sessionCookie(result);
    assert(ms > 3900 && ms < 12_000, `Signing in took ${String(ms)} ms while many names are tried`);
  }
  going = false;
  await slowly;
  // Each of the strangers was heard as well.
  const told = await Promise.all(guesses);
  assert.deepEqual(
    told.filter((status) => status !== 401),
    [],
  );

  // Many more at once than can wait. They hear that others wait, and not that they tried too
  // often. Whoever is known still gets through.
  const flood = Array.from({ length: 120 }, () => ask.login(stranger(), "a wrong guess, again"));
  await delay(1000);
  const during = await timed(
    Promise.all([
      ask.change(cam, fresh, "one more unusual sentence"),
      ask.makeLink(alex, bea.actor.account_id, draw()),
      invitee(url, instance_id).join(another, "finn"),
    ]),
  );
  assert.deepEqual(
    during.result.map((r) => r.status),
    [204, 200, 200],
  );
  const answers = await Promise.all(
    flood.map(async (r) => [(await r).status, await (await r).text()] as const),
  );
  const [checked, busy] = [401, 429].map((status) => answers.filter(([s]) => s === status));
  assert.equal(checked!.length + busy!.length, 120);
  assert(busy!.length > 0 && busy!.every(([, text]) => text === '{"error":"busy"}'));
  await running.stop();
}

/** What someone with an open session, a link or an invitation can try, and what is told. */
export async function checkAttempts(database: Postgres) {
  const { running, instance_id } = await seedTeam(database, "password-attempts");
  const { url } = running;
  const ask = asking(url, instance_id);
  const [alex, cam] = [await ask.enter("alex"), await ask.enter("cam")];
  const { account_id } = cam.actor;
  const phone = await ask.enter("cam");
  const wrong = refused("wrong_password");

  // The password that is in place is no proof that it was changed just now.
  await expect(await ask.change(cam, "not my password", workspacePassword), 422, wrong);
  assert(await ask.works(phone));
  forgive(database);
  // Six guesses are six, whatever is entered as the new one.
  const guesses = ["guess one of twelve", "guess two of twelve", workspacePassword];
  for (let i = 0; i < 6; i++)
    await expect(await ask.change(cam, "a wrong guess, again", guesses[i % 3]!), 422, wrong);
  await expect(await ask.change(cam, workspacePassword, fresh), 429, refused("rate_limited"));
  forgive(database);
  // The same form again is the same change, for as long as its password is in place.
  const form = draw();
  const twice = [0, 1].map(() => ask.change(cam, workspacePassword, fresh, form));
  for (const response of await Promise.all(twice)) await expect(response, 204);
  assert.deepEqual(what(await ask.details(cam)), ["password_changed"]);
  assert.equal((await ask.details(cam)).events[0]!.times, 1);
  await expect(await ask.change(cam, fresh, workspacePassword), 204);
  await expect(await ask.change(cam, "no longer mine", fresh, form), 422, wrong);
  await expect(await ask.change(cam, workspacePassword, fresh, "x"), 400);
  forgive(database);

  // Nothing pushes out what someone else did: not the person who got in with a link, not the
  // administrator who goes on making links, and not a stranger who asks for email.
  const link = draw();
  await expect(await ask.makeLink(alex, account_id, link), 200);
  await expect(await ask.reset(link), 204);
  const there = await ask.enter("cam", fresh);
  database.sql("UPDATE account_events SET at = at - interval '29 days'");
  for (let i = 0; i < 5; i++) {
    await expect(await ask.change(there, fresh, workspacePassword), 204);
    await expect(await ask.change(there, workspacePassword, fresh), 204);
  }
  for (let i = 0; i < 5; i++) {
    await expect(await ask.makeLink(alex, account_id, draw()), 200);
    await expect(await ask.cancelLink(alex, account_id), 204);
  }
  database.sql(`INSERT INTO account_events (account_id, what, at)
    SELECT id, 'link_sent', now() - n * interval '1 day' FROM accounts, generate_series(1, 20) n
    WHERE username = 'cam'`);
  const { events } = await ask.details(there);
  const seen = events.map(({ what, by, times }) => [what, by, times].join());
  for (const one of ["password_reset,alex,1", "link_made,alex,1", "link_made,alex,5"])
    assert(seen.includes(one), `${one} is not in ${seen.join(" ")}`);
  assert(seen.includes("link_cancelled,alex,5") && seen.includes("password_changed,,10"));
  // After 30 days the last ten are left.
  database.sql("UPDATE account_events SET at = at - interval '40 days'");
  assert.equal((await ask.details(there)).events.length, 10);
  forgive(database);

  // An administrator whose password changes while they make a link does not get one.
  database.sql(holds("INSERT ON account_events", 2));
  const changing = ask.change(alex, workspacePassword, fresh);
  await waitForLock(database, 1, "Timeout");
  const late = ask.makeLink(alex, account_id, draw());
  await expect(await changing, 204);
  await expect(await late, 409, refused("access_changed"));
  release(database);
  assert.equal(database.sql("SELECT count(*) FROM password_resets WHERE ended IS NULL"), "0");
  const { link_id } = JSON.parse(
    await expect(await ask.makeLink(alex, account_id, draw(), fresh), 200),
  ) as { link_id: string };
  const list = JSON.parse(await expect(await ask.accounts(alex), 200)) as {
    accounts: { account_id: string; link_id: string | null }[];
  };
  assert.equal(list.accounts.find((one) => one.account_id === account_id)!.link_id, link_id);

  // Twenty names for one invitation are enough for a day. A new one works at once.
  const owner = inviter(await (await signIn(url, instance_id, "alex", fresh)).enter("North"));
  const { secret, invitation } = await owner.link("viewer");
  const { join } = invitee(url, instance_id);
  for (let i = 0; i < 20; i++) {
    await expect(await join(secret, "cam"), 409, refused("username_taken"));
    database.sql("UPDATE attempts SET at = at - interval '2 minutes' WHERE kind = 'join'");
  }
  await expect(await join(secret, "erin"), 429, refused("too_many_today"));
  const replaced = draw();
  await expect(await owner.replace(invitation, replaced), 200);
  await expect(await join(replaced, "erin"), 200);

  // Without email that is what everyone hears, whatever they enter.
  for (const name of ["cam", "cam@example.com"])
    await expect(await ask.forgot(name), 409, refused("email_off"));
  await running.stop();
}

/** Asking for a link says nothing about a name, is not forgotten and ends nothing too early. */
export async function checkResetRequests(database: Postgres) {
  const place = await mailing(database, "password-requests");
  const { mailbox, ask, url, confirmed } = place;
  const { taken } = mailbox;
  const [cam, bea] = [await ask.enter("cam"), await ask.enter("bea")];
  const home = "cam@example.com";
  const fast = async (why: string) => {
    for (let i = 0; i < 20; i++) {
      const { result, ms } = await timed(fetch(url + "/api/readiness"));
      assert(result.ok && ms < 700, `${why}: ${String(result.status)} after ${String(ms)} ms`);
    }
  };

  // A code belongs to the instance that it was asked at.
  await expect(await ask.setEmail(cam, home), 204);
  const { code } = await arriving(mailbox, 0, home);
  await settled(database);
  const elsewhere = { ...cam, actor: { ...cam.actor, instance_id: crypto.randomUUID() } };
  await expect(await ask.confirm(elsewhere, code), 401, refused("unauthorized"));
  await expect(await ask.confirm(cam, code), 204);
  await confirmed(bea, "bea@example.com");

  // Looking up cam takes long here. Whoever asks, and the rest of the instance, do not
  // notice. Asked at the same time and killed at once, bea's request is there afterwards.
  let count = taken.length;
  database.sql(holds("INSERT ON password_resets", 2));
  const [asked] = await Promise.all([
    timed(Promise.all(Array.from({ length: 30 }, () => ask.forgot("cam")))),
    delay(300).then(() => fast("While cam is looked up")),
  ]);
  assert(asked.result.every((r) => r.status === 204));
  await mailbox.until(() => taken.length > count, "cam's link");
  release(database);
  await settled(database);
  assert.equal(taken.length, count + 1);
  later(database);
  count = taken.length;
  database.sql(holds("INSERT ON password_resets", 1));
  const [, last] = await Promise.all([
    Promise.all(Array.from({ length: 20 }, () => ask.forgot("cam").catch(() => undefined))),
    ask.forgot("bea").then((response) => {
      place.server().kill();
      return response;
    }),
  ]);
  await expect(last, 204);
  await delay(1500);
  release(database);
  await place.restart();
  const wanted = () => taken.slice(count).some(({ to }) => to[0] === "bea@example.com");
  await mailbox.until(wanted, "a request that was saved before the server died");
  await settled(database);

  // No more wait than there is room for, and what is old is left alone.
  later(database);
  database.sql(`CREATE FUNCTION hold() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(3); RETURN OLD; END $$;
    CREATE TRIGGER hold BEFORE DELETE ON reset_requests FOR EACH ROW EXECUTE FUNCTION hold();
    INSERT INTO reset_requests (subject) SELECT sha256(n::text::bytea)
    FROM generate_series(1, 1000) n`);
  await expect(await ask.forgot("cam"), 429, refused("busy"));
  release(database);
  await mailbox.until(
    () => database.sql("SELECT count(*) FROM reset_requests") === "0",
    "an empty queue",
    30,
  );
  count = taken.length;
  database.sql(`INSERT INTO reset_requests (subject, at)
    VALUES (sha256('cam'), now() - interval '2 hours'); NOTIFY snowblocks, 'forgot'`);
  await delay(2500);
  assert.equal(taken.length, count, "An old request was answered");
  database.sql("SELECT forget_recipients()");
  assert.equal(database.sql("SELECT count(*) FROM reset_requests"), "0");
  // Someone who enters their address hears what to enter.
  await expect(await ask.forgot(home), 422, refused("invalid_username"));

  // A link works until a newer one was sent, and not only asked for.
  const link = async () => {
    later(database);
    const before = taken.length;
    await expect(await ask.forgot("cam"), 204);
    const secret = secretIn((await arriving(mailbox, before, home)).link);
    await settled(database);
    return secret;
  };
  const state = () =>
    database.sql("SELECT state FROM invitation_emails ORDER BY turn DESC LIMIT 1");
  const first = await link();
  later(database);
  mailbox.plan("rcpt", "550 5.1.1 No such user");
  await expect(await ask.forgot("cam"), 204);
  await mailbox.until(() => state() === "failed", "a link that cannot be sent");
  await expect(await ask.look(first), 200);
  // Nor does one end it that has to wait, or that was refused after it was handed over.
  later(database);
  mailbox.plan("content", "451 4.3.0 Later");
  const given = mailbox.given.length;
  await expect(await ask.forgot("cam"), 204);
  await mailbox.until(() => mailbox.given.length > given && state() === "queued", "a refusal");
  await expect(await ask.look(first), 200);
  // The next one is sent instead of the one that waits, and then ends the first.
  const second = await link();
  await expect(await ask.look(first), 410, refused("reset_replaced"));
  await expect(await ask.reset(first), 410, refused("reset_replaced"));
  count = taken.length;
  database.sql(`UPDATE invitation_emails SET due_at = now() WHERE state = 'queued';
    NOTIFY snowblocks, 'email'`);
  await delay(500);
  assert.equal(taken.length, count, "A link left after a newer one");
  // Nobody knows whether this one arrived, so it counts.
  later(database);
  mailbox.plan("content", "vanish");
  await expect(await ask.forgot("cam"), 204);
  await mailbox.until(() => state() === "unknown", "a message without an answer");
  await expect(await ask.look(second), 410, refused("reset_replaced"));

  // A code that could not be sent does not keep the next one from leaving.
  mailbox.plan("rcpt", "550 5.1.1 No such user");
  await expect(await ask.setEmail(cam, "new@example.com"), 204);
  await mailbox.until(() => state() === "failed", "a code that cannot be sent");
  count = taken.length;
  await expect(await ask.setEmail(cam, "new@example.com"), 204);
  await arriving(mailbox, count, "new@example.com");
  await settled(database);

  // Tidying up after a day off, while the same person asks for another code.
  forgive(database);
  database.sql(`DELETE FROM invitation_emails WHERE code_id IS DISTINCT FROM
      (SELECT id FROM address_codes);
    UPDATE address_codes SET expires_at = now() - interval '1 day';
    UPDATE invitation_emails SET created_at = now() - interval '2 days';
    CREATE FUNCTION hold() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF current_query() LIKE '%forget_recipients%' THEN PERFORM pg_sleep(1); END IF;
      RETURN NULL; END $$;
    CREATE TRIGGER hold AFTER UPDATE OR DELETE ON invitation_emails
      FOR EACH ROW EXECUTE FUNCTION hold()`);
  // Every server tidies up when it starts.
  const other = await launch(database);
  await waitForLock(database, 1, "Timeout");
  const next = ask.setEmail(cam, "newer@example.com");
  await expect(await next, 204);
  release(database);
  await other.stop();
  const log = readFileSync(path.join(database.socket, "data/server.log"), "utf8");
  assert(!log.includes("deadlock"), "Tidying up and a change waited for each other");
  assert.equal(
    (await post(url, "password/forgot", { instance_id: draw(), username: "cam" })).status,
    400,
  );
  await place.finish([workspacePassword]);
}

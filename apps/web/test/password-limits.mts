import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { invitee, inviter } from "./invitations.mts";
import { asking, draw, forgive, fresh, holds, refused, what } from "./passwords.mts";
import { launch, sessionCookie, workspacePassword } from "./support.mts";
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
  // administrator who goes on making links.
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
    SELECT id, 'password_recovered', now() - n * interval '1 day'
    FROM accounts, generate_series(1, 20) n WHERE username = 'cam'`);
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
  await running.stop();
}

/** The server forgets what is old by itself, and nobody has to wait for that. */
export async function checkTidying(database: Postgres) {
  const { running, instance_id } = await seedTeam(database, "password-tidying");
  const ask = asking(running.url, instance_id);
  const [alex, cam, bea] = [
    await ask.enter("alex"),
    await ask.enter("cam"),
    await ask.enter("bea"),
  ];
  const [old, recent] = [draw(), draw()];
  await expect(await ask.makeLink(alex, cam.actor.account_id, old), 200);
  await expect(await ask.makeLink(alex, bea.actor.account_id, recent), 200);
  await expect(await ask.change(cam, "a wrong guess, again", fresh), 422);
  database.sql(`UPDATE password_resets SET expires_at = now() - interval '31 days'
      WHERE account_id = '${cam.actor.account_id}';
    UPDATE attempts SET forget_at = now() - interval '1 minute';
    CREATE FUNCTION hold() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF current_query() LIKE '%forget_old_attempts%' THEN PERFORM pg_sleep(1); END IF;
      RETURN NULL; END $$;
    CREATE TRIGGER hold AFTER DELETE ON password_resets
      FOR EACH ROW EXECUTE FUNCTION hold()`);
  // Every server tidies up when it starts. Meanwhile an administrator makes a link for the
  // same person.
  const other = await launch(database);
  await waitForLock(database, 1, "Timeout");
  await expect(await ask.makeLink(alex, cam.actor.account_id, draw()), 200);
  const left = () =>
    database.sql(`SELECT (SELECT count(*) FROM attempts WHERE forget_at < now()),
      (SELECT count(*) FROM password_resets WHERE expires_at < now())`);
  for (let i = 0; left() !== "0|0" && i < 100; i++) await delay(50);
  assert.equal(left(), "0|0");
  release(database);
  await other.stop();
  await expect(await ask.look(old), 404, refused("reset_unknown"));
  await expect(await ask.look(recent), 200);
  const log = readFileSync(path.join(database.socket, "data/server.log"), "utf8");
  assert(!log.includes("deadlock"), "Tidying up and a change waited for each other");
  await running.stop();
}

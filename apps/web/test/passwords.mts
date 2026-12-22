import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { inviter, invitee } from "./invitations.mts";
import { readMessage, startMailServer, type MailServer } from "./mail-server.mts";
import { mailSettings, publicOrigin } from "./mail.mts";
import {
  binary,
  currentActor,
  launch,
  native,
  post,
  sessionCookie,
  workspacePassword,
  type Hosting,
} from "./support.mts";
import { expect, seedTeam, signIn, waitForLock } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

export const draw = () => randomBytes(16).toString("hex");
export const refused = (error: string) => ({ error });
export const fresh = "a quite different passphrase";
const verifier = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
const challenge = createHash("sha256").update(verifier).digest("hex");
export type Person = { cookie: string; actor: { instance_id: string; account_id: string } };
type Details = {
  email: string | null;
  email_confirmed: boolean;
  waiting: { address: string; code_id: string; state: string; problem: string | null } | null;
  sending: string;
  events: { what: string; by: string | null; at: string; times: number }[];
};
type Account = {
  account_id: string;
  username: string;
  instance_admin: boolean;
  email_confirmed: boolean;
  link_until: string | null;
  link_id: string | null;
};

/** What the operator of the host does for an administrator. */
export function recover(
  database: Pick<Postgres, "socket">,
  username: string,
  password: string,
  hosting: Hosting = {},
) {
  const result = spawnSync(binary, ["--recover-admin", username], {
    env: { ...process.env, ...hosting, SNOWBLOCKS_DATABASE_SOCKET: database.socket },
    input: password + "\n",
    encoding: "utf8",
  });
  assert(!(result.stdout + result.stderr).includes(password));
  return result.status;
}

/** Everything a client can ask about passwords. */
export function asking(url: string, instance_id: string) {
  const own = (operation: string, person: Person, body: object = {}) =>
    post(url, operation, { actor: person.actor, ...body }, person.cookie);
  return {
    login: (username: string, password = workspacePassword) =>
      post(url, "sign-in", { instance_id, username, password }),
    async enter(username: string, password = workspacePassword): Promise<Person> {
      const cookie = sessionCookie(await this.login(username, password));
      return { cookie, actor: await currentActor(url, cookie) };
    },
    works: async ({ cookie, actor }: Person) =>
      (await post(url, "sessions", actor, cookie)).status === 200,
    details: async ({ cookie, actor }: Person) =>
      JSON.parse(await expect(await post(url, "account", actor, cookie), 200)) as Details,
    /** `form` is what one page repeats when it sends the same form again. */
    change: (person: Person, current: string, password: string, form = draw()) =>
      own("account/password", person, { current, password, form }),
    setEmail: (person: Person, email: string | null, password = workspacePassword) =>
      own("account/email", person, { email, password }),
    confirm: (person: Person, code: string) => own("account/email/confirm", person, { code }),
    accounts: ({ cookie, actor }: Person) => post(url, "accounts", actor, cookie),
    makeLink: (person: Person, account_id: string, secret: string, password = workspacePassword) =>
      own("accounts/reset", person, { account_id, secret, password }),
    cancelLink: (person: Person, account_id: string) =>
      own("accounts/reset/cancel", person, { account_id }),
    forgot: (username: string) => post(url, "password/forgot", { instance_id, username }),
    look: (secret: string) => post(url, "password/link", { instance_id, secret }),
    reset: (secret: string, password = fresh, form = draw()) =>
      post(url, "password/reset", { instance_id, secret, form, password }),
  };
}
export const what = ({ events }: Details) => events.map((event) => event.what);

/** Attempts of the last minute, without waiting for it to pass. */
export const forgive = (database: Postgres) => database.sql("DELETE FROM attempts");
/** Let the next link by email be asked for at once. */
export const later = (database: Postgres, by = "10 minutes") =>
  database.sql(`UPDATE password_resets SET created_at = created_at - interval '${by}'`);

/** Nothing private in what the server or PostgreSQL wrote down, or in any table. */
function nothingKept(database: Postgres, said: string, secrets: string[]) {
  const written = said + readFileSync(path.join(database.socket, "data/server.log"), "utf8");
  const tables = ["accounts", "sessions", "password_resets", "address_codes", "account_events"];
  const stored = [...tables, "attempts", "reset_requests", "invitation_emails"]
    .map((table) => database.sql(`SELECT string_agg(t::text, ' ') FROM ${table} t`))
    .join(" ");
  for (const secret of secrets)
    for (const form of [secret, Buffer.from(secret).toString("hex")])
      assert(!(written + stored).includes(form), "A secret was kept");
  return written;
}
/** Whoever does this holds what they have for a while before they go on. */
export const holds = (
  on: string,
  seconds = 1,
) => `CREATE FUNCTION hold() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN PERFORM pg_sleep(${String(seconds)}); RETURN NULL; END $$;
  CREATE TRIGGER hold AFTER ${on} FOR EACH ROW EXECUTE FUNCTION hold()`;

/** Change a password, and let an administrator make a link, on an instance without email. */
export async function checkPasswords(database: Postgres) {
  const { running, instance_id } = await seedTeam(database, "passwords");
  const { url } = running;
  const ask = asking(url, instance_id);
  const alex = await ask.enter("alex");
  const [cam, phone] = [await ask.enter("cam"), await ask.enter("cam")];
  const bea = await ask.enter("bea");

  // A desktop app of the same person, and another one that nobody has let in yet.
  const approve = async (person: Person) => {
    const body = { actor: person.actor, challenge, port: 49321 };
    const answer = await expect(
      await post(url, "client-authorization/approve", body, person.cookie),
      200,
    );
    return (JSON.parse(answer) as { code: string }).code;
  };
  const exchange = (code: string) =>
    native(url, "client-authorization/exchange", { instance_id, code, verifier, port: 49321 });
  const desktop = JSON.parse(await expect(await exchange(await approve(cam)), 200)) as {
    token: string;
  };
  const inApp = async () =>
    (await native(url, "sessions", cam.actor, desktop.token)).status === 200;
  assert(await inApp());
  const waiting = await approve(cam);

  // What is refused changes nothing.
  const wrong = refused("wrong_password");
  await expect(await ask.change(cam, "not my password at all", fresh), 422, wrong);
  for (const weak of ["short", "password12345678", "cam cam cam cam cam", "x".repeat(300)])
    await expect(await ask.change(cam, workspacePassword, weak), 422, refused("invalid_password"));
  await expect(await ask.change({ ...cam, actor: bea.actor }, workspacePassword, fresh), 401);
  await expect(await ask.change({ ...cam, cookie: "" }, workspacePassword, fresh), 401);
  const crossSite = await post(
    url,
    "account/password",
    { actor: cam.actor, current: workspacePassword, password: fresh, form: draw() },
    cam.cookie,
    "https://evil.example",
  );
  assert.equal(crossSite.status, 400);
  assert((await ask.works(cam)) && (await ask.works(phone)) && (await inApp()));

  // Every other session ends at once, also the app and the one nobody let in yet.
  const sameForm = draw();
  await expect(await ask.change(cam, workspacePassword, fresh, sameForm), 204);
  assert(await ask.works(cam), "The session that changed it ended");
  assert(!(await ask.works(phone)), "Another browser is still signed in");
  assert(!(await inApp()), "The desktop app is still signed in");
  await expect(await exchange(waiting), 403);
  await expect(await ask.login("cam"), 401, refused("invalid_credentials"));
  assert(await ask.works(bea), "Someone else was signed out");
  assert.deepEqual(what(await ask.details(cam)), ["password_changed"]);
  // Sent again after its answer got lost, it says so and signs nobody else out.
  const again = await ask.enter("cam", fresh);
  await expect(await ask.change(cam, workspacePassword, fresh, sameForm), 204);
  assert(await ask.works(again), "A repeated change signed someone out");
  assert.deepEqual(what(await ask.details(cam)), ["password_changed"]);

  // Two changes at once from two places: one wins, and the other one's session is over.
  const other = "one more unusual sentence";
  const two = await Promise.all([
    ask.change(cam, fresh, other),
    ask.change(again, fresh, other + "!"),
  ]);
  assert.deepEqual(
    two.map((r) => r.status).sort((a, b) => a - b),
    [204, 401],
  );
  const [winner, password] = two[0].status === 204 ? [cam, other] : [again, other + "!"];
  assert.equal(
    database.sql(`SELECT count(*) FROM sessions s JOIN accounts a
    ON a.id = s.account_id WHERE a.username = 'cam'`),
    "1",
  );
  // Two from the same session, with the same current password: the later one finds that it is
  // not the current one any more.
  const wanted = ["the first of two sentences", "the second of two sentences"];
  const same = await Promise.all(wanted.map((next) => ask.change(winner, password, next)));
  assert.deepEqual(
    same.map((r) => r.status).sort((a, b) => a - b),
    [204, 422],
  );
  const kept = wanted[same.findIndex((r) => r.status === 204)]!;
  sessionCookie(await ask.login("cam", kept));
  await expect(await ask.change(winner, kept, workspacePassword), 204);
  // And a sign-in with the old password that was checked a moment before.
  database.sql(`CREATE FUNCTION hold() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(1); RETURN NEW; END $$;
    CREATE TRIGGER hold BEFORE INSERT ON sessions FOR EACH ROW EXECUTE FUNCTION hold()`);
  const late = ask.login("cam");
  await waitForLock(database, 1, "Timeout");
  const changing = ask.change(winner, workspacePassword, fresh);
  const slow = sessionCookie(await late);
  await expect(await changing, 204);
  database.sql("DROP FUNCTION hold CASCADE");
  assert(!(await ask.works({ ...winner, cookie: slow })), "A sign-in outlived the change");

  // Guesses at an open session are counted, at once or one by one, also after a restart.
  forgive(database);
  const guesses = await Promise.all(
    Array.from({ length: 9 }, () => ask.change(winner, "a wrong guess, again", fresh + "?")),
  );
  let checked = guesses.filter((r) => r.status === 422).length;
  assert(checked <= 6 && guesses.every((r) => [422, 429].includes(r.status)));
  for (; checked < 6; checked++)
    await expect(await ask.change(winner, "a wrong guess, again", fresh + "?"), 422, wrong);
  const limited = refused("rate_limited");
  await expect(await ask.change(winner, fresh, fresh + "?"), 429, limited);
  // A stranger who tries the name cannot use up those of its owner, or the other way round.
  sessionCookie(await ask.login("cam", fresh));
  for (let i = 0; i < 6; i++) await expect(await ask.login("bea", "no such password"), 401);
  await running.stop();
  const restarted = await launch(database, running.port);
  await expect(await ask.login("bea"), 429, limited);
  await expect(await ask.change(winner, fresh, fresh + "?"), 429, limited);
  await expect(await ask.change(bea, workspacePassword, other), 204);
  forgive(database);

  // Only an instance administrator sees accounts, and no address of anyone.
  const forbidden = refused("forbidden");
  await expect(await ask.accounts(bea), 403, forbidden);
  await expect(await ask.makeLink(bea, winner.actor.account_id, draw(), other), 403, forbidden);
  await expect(await ask.cancelLink(bea, winner.actor.account_id), 403, forbidden);
  database.sql("UPDATE accounts SET email = 'cam@example.com' WHERE username = 'cam'");
  const listing = await expect(await ask.accounts(alex), 200);
  assert(!listing.includes("example.com"));
  const accounts = JSON.parse(listing) as { reset_address: string; accounts: Account[] };
  assert.equal(accounts.reset_address, "http://127.0.0.1:5173/reset");
  const account = async (username: string) =>
    (JSON.parse(await expect(await ask.accounts(alex), 200)) as typeof accounts).accounts.find(
      (one) => one.username === username,
    )!;
  const { account_id } = await account("cam");
  // They confirm it with their own password, and cannot do it to an administrator.
  await expect(await ask.makeLink(alex, account_id, draw(), "not the password"), 422, wrong);
  for (const { account_id: id } of [await account("alex"), await account("operator")])
    await expect(await ask.makeLink(alex, id, draw()), 403, forbidden);
  assert.equal((await account("cam")).link_until, null);

  const [first, second] = [draw(), draw()];
  for (let i = 0; i < 2; i++) await expect(await ask.makeLink(alex, account_id, first), 200);
  assert(Date.parse((await account("cam")).link_until!) > Date.now() + 23 * 3600_000);
  assert.equal((JSON.parse(await expect(await ask.look(first), 200)) as Account).username, "cam");
  assert(await ask.works(winner), "Making a link signed someone out");
  await expect(await ask.makeLink(alex, account_id, second), 200);
  await expect(await ask.look(first), 410, refused("reset_replaced"));
  await expect(await ask.reset(first), 410, refused("reset_replaced"));
  await expect(await ask.makeLink(alex, account_id, first), 409, refused("access_changed"));

  // A weak password spends nothing. Neither does looking, or a form that is not one.
  await expect(await ask.reset(second, "cam"), 422, refused("invalid_password"));
  await expect(await ask.reset(second, other, "x"), 400);
  for (let i = 0; i < 3; i++) await expect(await ask.look(second), 200);
  // Two forms at once: one of them sets the password.
  const forms = [draw(), draw()];
  const both = await Promise.all(forms.map((form, i) => ask.reset(second, `${other} ${i}`, form)));
  assert.deepEqual(
    both.map((r) => r.status).sort((a, b) => a - b),
    [204, 410],
  );
  const won = both.findIndex((r) => r.status === 204);
  assert(
    both.every((r) => !r.headers.has("set-cookie")),
    "A reset signed someone in",
  );
  assert(!(await ask.works(winner)), "A session outlived a reset");
  await expect(await ask.reset(second, `${other} ${won}`, forms[won]), 204);
  const used = refused("reset_used");
  await expect(await ask.reset(second, `${other} ${won}`), 410, used);
  await expect(await ask.look(second), 410, used);
  await expect(await ask.login("cam", fresh), 401);
  const back = await ask.enter("cam", `${other} ${won}`);

  // The person sees who made the links, and so do those who answer for the workspace.
  const { events } = await ask.details(back);
  assert.deepEqual(
    events.slice(0, 2).map(({ what, by, times }) => [what, by, times]),
    [
      ["password_reset", "alex", 1],
      ["link_made", "alex", 2],
    ],
  );
  const team = async (username: string) => {
    const place = await (await signIn(url, instance_id, username)).enter("North");
    return JSON.parse(await expect(await place.list(), 200)) as {
      username: string;
      password_reset: { by: string | null } | null;
    }[];
  };
  const marks = Object.fromEntries((await team("dev")).map((m) => [m.username, m.password_reset]));
  assert.equal(marks["cam"]?.by, "alex");
  assert.equal(marks["dev"], null);

  // Cancelled, expired, and one that a change of the password overtook.
  const third = draw();
  await expect(await ask.makeLink(alex, account_id, third), 200);
  for (let i = 0; i < 2; i++) await expect(await ask.cancelLink(alex, account_id), 204);
  await expect(await ask.reset(third), 410, refused("reset_replaced"));
  const fourth = draw();
  await expect(await ask.makeLink(alex, account_id, fourth), 200);
  database.sql("UPDATE password_resets SET expires_at = now() WHERE ended IS NULL");
  await expect(await ask.reset(fourth), 410, refused("reset_expired"));
  const fifth = draw();
  await expect(await ask.makeLink(alex, account_id, fifth), 200);
  await expect(await ask.change(back, `${other} ${won}`, workspacePassword), 204);
  await expect(await ask.reset(fifth), 410, refused("reset_replaced"));

  // A link is for one thing. What is no link says nothing else, and a flood ends early.
  const sixth = draw();
  await expect(await ask.makeLink(alex, account_id, sixth), 200);
  const join = invitee(url, instance_id);
  await expect(await join.preview(sixth), 404, refused("invitation_unknown"));
  const invitation = draw();
  const north = await (await signIn(url, instance_id, "alex")).enter("North");
  await expect(await inviter(north).invite("viewer", invitation), 200);
  await expect(await ask.look(invitation), 404, refused("reset_unknown"));
  await expect(await ask.look("not a secret"), 404, refused("reset_unknown"));
  const flood = await Promise.all(Array.from({ length: 40 }, () => ask.reset(draw())));
  assert(flood.some((r) => r.status === 429) && flood.every((r) => [404, 429].includes(r.status)));
  await expect(await ask.look(sixth), 200);
  // It belongs to a browser, and an app may not carry its credential there.
  const bearer = await native(url, "password/link", { instance_id, secret: sixth }, desktop.token);
  assert.equal(bearer.status, 403);

  // Without email nobody can ask for a link or set an address, whoever they are.
  for (const name of ["cam", "nobody-at-all"])
    await expect(await ask.forgot(name), 409, refused("email_off"));
  await expect(await ask.setEmail(alex, "alex@example.com"), 409, refused("email_off"));
  assert.equal((await ask.details(alex)).sending, "off");

  // The operator of the host is the last way in, and that is written down too.
  assert.notEqual(recover(database, "cam", fresh), 0);
  assert.notEqual(recover(database, "alex", "alexalexalexalexalex"), 0);
  assert(await ask.works(alex));
  assert.equal(recover(database, "Alex", fresh), 0);
  assert(!(await ask.works(alex)));
  const owner = await ask.enter("alex", fresh);
  assert.deepEqual(what(await ask.details(owner)), ["password_recovered"]);

  await restarted.stop();
  const cookies = [alex, cam, phone, back].map(({ cookie }) => cookie.split("=")[1]!);
  const said = nothingKept(database, running.logs() + restarted.logs(), [
    ...[workspacePassword, fresh, other, desktop.token, first, second, sixth, ...forms],
    ...cookies,
  ]);
  for (const name of ["cam", "bea"]) assert(!new RegExp(`\\b${name}\\b`).test(said));
}

/** The server dies in the middle, or its answer gets lost. Either all of it happened or nothing. */
export async function checkInterruptedPasswords(database: Postgres) {
  const { running, instance_id } = await seedTeam(database, "passwords-stop");
  const { url, port } = running;
  const ask = asking(url, instance_id);
  let server = running;
  const alex = await ask.enter("alex");
  let password = workspacePassword;
  const secret = draw();
  const form = draw();
  const cam = await ask.enter("cam");
  await expect(await ask.makeLink(alex, cam.actor.account_id, secret), 200);
  for (const [i, act] of (
    [
      (to) => ask.change(cam, workspacePassword, to, form),
      (to) => ask.reset(secret, to, form),
    ] as ((to: string) => Promise<Response>)[]
  ).entries()) {
    if (i === 1) {
      // The change ended the link, so there has to be a new one.
      await expect(await ask.look(secret), 410);
      database.sql(`UPDATE password_resets SET ended = NULL, ended_at = NULL`);
    }
    const next = `${fresh} ${i}`;
    const phone = await ask.enter("cam", password);
    // After everything else, right before it is saved.
    database.sql(holds("INSERT ON account_events"));
    const cut = act(next).catch(() => undefined);
    await waitForLock(database, 1, "Timeout");
    server.kill();
    assert.equal(await cut, undefined);
    await delay(1500);
    database.sql("DROP FUNCTION hold CASCADE");
    server = await launch(database, port);
    const saved = (await ask.login("cam", next)).status === 204;
    assert.equal((await ask.login("cam", password)).status === 204, !saved);
    assert.equal(await ask.works(phone), !saved, "Half of it was saved");
    for (let twice = 0; twice < 2; twice++) await expect(await act(next), 204);
    assert(!(await ask.works(phone)));
    await expect(await ask.login("cam", password), 401);
    sessionCookie(await ask.login("cam", next));
    password = next;
    forgive(database);
  }
  await server.stop();
}

/** An instance that sends email, with cam's address confirmed the way a person does it. */
export async function mailing(database: Postgres, name: string) {
  const mailbox = await startMailServer();
  const settings = mailSettings(database, mailbox);
  const { running, instance_id } = await seedTeam(database, name, undefined, settings);
  await mailbox.until(() => running.logs().includes("The mail server is ready"), "the mail server");
  const ask = asking(running.url, instance_id);
  const logs = [running.logs];
  let server = running;
  return {
    ...{ mailbox, settings, instance_id, ask, url: running.url },
    server: () => server,
    async restart() {
      server = await launch(database, running.port, undefined, 5173, settings);
      logs.push(server.logs);
    },
    confirmed: async (person: Person, address: string, password = workspacePassword) => {
      const count = mailbox.taken.length;
      await expect(await ask.setEmail(person, address, password), 204);
      const { code } = await arriving(mailbox, count, address);
      await settled(database);
      await expect(await ask.confirm(person, code), 204);
    },
    finish: async (secrets: string[]) => {
      await server.stop();
      await mailbox.close();
      const sent = mailbox.given.map(({ data }) => readMessage(data));
      const private_ = sent.flatMap(({ link, code }) => [link.split(".").at(-1)!, code]);
      const said = nothingKept(
        database,
        logs.map((read) => read()).join(""),
        [...secrets, ...private_].filter(Boolean),
      );
      for (const { to } of mailbox.given) assert(!said.includes(to[0]!), "A log has an address");
    },
  };
}
/** The message after those that were there, to the one who should get it. */
export async function arriving(mailbox: MailServer, count: number, to: string) {
  const message = await mailbox.next(count);
  assert.deepEqual(message.to, [to]);
  return readMessage(message.data);
}
/** The server wrote down what became of every message. */
export async function settled(database: Postgres) {
  for (let i = 0; i < 100; i++) {
    if (
      database.sql(`SELECT count(*) FROM invitation_emails
        WHERE state IN ('queued', 'sending', 'handed_over')`) === "0"
    )
      return;
    await delay(50);
  }
  assert.fail("A message was never settled");
}
/** Everyone who asked for a link was looked up, and what that sends had time to leave. */
export async function lookedUp(database: Postgres) {
  for (let i = 0; i < 100; i++) {
    if (database.sql("SELECT count(*) FROM reset_requests") === "0") return delay(500);
    await delay(50);
  }
  assert.fail("Nobody looked up who asked for a link");
}
export const secretIn = (link: string) => link.split(".").at(-1)!;

/** Say which address is one's own, and reset a password with a link that is sent there. */
export async function checkPasswordEmails(database: Postgres) {
  const place = await mailing(database, "password-emails");
  const { mailbox, ask, instance_id, confirmed } = place;
  const { taken } = mailbox;
  const alex = await ask.enter("alex");
  const cam = await ask.enter("cam");
  const quiet = async (count: number, why: string) => {
    await lookedUp(database);
    assert.equal(taken.length, count, why);
  };

  // An address counts for nothing until its owner types the code that went there.
  const home = "cam@example.com";
  await expect(await ask.setEmail(cam, home, "not the password"), 422, refused("wrong_password"));
  await expect(await ask.setEmail(cam, "no address"), 422, refused("invalid_email"));
  await quiet(0, "A refused request sent something");
  await expect(await ask.setEmail(cam, home), 204);
  // Asked again after a lost answer, no second code leaves.
  await expect(await ask.setEmail(cam, home), 204);
  const first = await arriving(mailbox, 0, home);
  assert.match(first.code, /^\d{8}$/);
  assert.equal(first.link, "");
  assert(first.text.includes("“cam”") && first.html.includes(first.code));
  await settled(database);
  await quiet(1, "A repeated request sent a second code");
  let own = await ask.details(cam);
  assert.deepEqual([own.email, own.email_confirmed, own.waiting?.address], [null, false, home]);
  await expect(await ask.forgot("cam"), 204);
  await quiet(1, "A link went to an address nobody confirmed");

  // Five wrong ones, and the right one is worth nothing any more.
  const wrong = first.code === "00000000" ? "00000001" : "00000000";
  for (let i = 0; i < 4; i++)
    await expect(await ask.confirm(cam, wrong), 422, refused("invalid_code"));
  await expect(await ask.confirm(cam, wrong), 410, refused("code_expired"));
  await expect(await ask.confirm(cam, first.code), 410, refused("code_expired"));
  // A newer code ends the one before, and someone else's is not theirs.
  const codeFor = async (address: string) => {
    const count = taken.length;
    await expect(await ask.setEmail(cam, address), 204);
    const { code } = await arriving(mailbox, count, address);
    await settled(database);
    return code;
  };
  const older = await codeFor("cam.old@example.com");
  const code = await codeFor(home);
  if (older !== code) await expect(await ask.confirm(cam, older), 422, refused("invalid_code"));
  await expect(await ask.confirm(alex, code), 410, refused("code_expired"));
  await expect(await ask.confirm(cam, code), 204);
  own = await ask.details(cam);
  assert.deepEqual([own.email, own.email_confirmed, own.waiting], [home, true, null]);

  // Every name gets the same answer, and only one of them a link.
  const answers = [];
  let count = taken.length;
  for (const name of ["cam", "bea", "nobody-at-all"]) {
    const response = await ask.forgot(name);
    const names: string[] = [];
    response.headers.forEach((_, name) => names.push(name));
    answers.push([response.status, await response.text(), names.sort().join()]);
  }
  assert.deepEqual(answers[0], answers[1]);
  assert.deepEqual(answers[0], answers[2]);
  assert.equal(answers[0]![0], 204);
  const sent = await arriving(mailbox, count, home);
  assert(sent.link.startsWith(`${publicOrigin}/reset#${instance_id}.`), sent.link);
  assert.equal(sent.subject, "Set a new Snowblocks password");
  await quiet(count + 1, "More than one link was sent");
  // Asked again too soon, nothing more is sent and the link in the mailbox still works.
  for (let i = 0; i < 3; i++) await expect(await ask.forgot("CAM"), 204);
  await quiet(count + 1, "An impatient person got a second link");
  const old = secretIn(sent.link);
  await expect(await ask.look(old), 200);
  // Later there is a new one, and the old one ends with it.
  later(database);
  count = taken.length;
  await expect(await ask.forgot("cam"), 204);
  const newer = secretIn((await arriving(mailbox, count, home)).link);
  await settled(database);
  await expect(await ask.look(old), 410, refused("reset_replaced"));
  await expect(await ask.reset(old), 410, refused("reset_replaced"));

  // It signs out every device, signs nobody in and tells the person.
  const phone = await ask.enter("cam");
  count = taken.length;
  const done = await ask.reset(newer);
  await expect(done, 204);
  assert(!done.headers.has("set-cookie"));
  for (const session of [cam, phone]) assert(!(await ask.works(session)));
  const told = await arriving(mailbox, count, home);
  assert.equal(told.subject, "Your password was reset on Snowblocks");
  assert.equal(told.link, "");
  await expect(await ask.reset(newer), 410, refused("reset_used"));
  await expect(await ask.login("cam"), 401);
  const back = await ask.enter("cam", fresh);
  assert.deepEqual(what(await ask.details(back)).slice(0, 3), [
    ...["password_reset", "link_sent", "email_confirmed"],
  ]);

  // An hour later a link is over. No more than ten in a day, however patient someone is.
  later(database);
  count = taken.length;
  await expect(await ask.forgot("cam"), 204);
  const stale = secretIn((await arriving(mailbox, count, home)).link);
  database.sql("UPDATE password_resets SET expires_at = expires_at - interval '61 minutes'");
  await expect(await ask.reset(stale), 410, refused("reset_expired"));
  database.sql(`INSERT INTO password_resets (account_id, created_at, expires_at, ended, ended_at)
    SELECT id, now() - interval '20 minutes', now(), 'replaced', now()
    FROM accounts, generate_series(1, 7) WHERE username = 'cam'`);
  later(database);
  count = taken.length;
  await expect(await ask.forgot("cam"), 204);
  await quiet(count, "An eleventh link was sent in a day");
  database.sql("DELETE FROM password_resets");

  // A new address does not end the old one before it is confirmed. Then the old one is told
  // and no link that went there works.
  await expect(await ask.forgot("cam"), 204);
  const toHome = secretIn((await arriving(mailbox, count, home)).link);
  await settled(database);
  const work = "cam@work.example.com";
  // Nobody can use this to flood someone else's mailbox.
  await expect(await ask.setEmail(back, work, fresh), 409, refused("email_limit"));
  forgive(database);
  await expect(await ask.setEmail(back, work, fresh), 204);
  const next = await arriving(mailbox, count + 1, work);
  await settled(database);
  assert.equal((await ask.details(back)).email, home);
  await expect(await ask.look(toHome), 200);
  await expect(await ask.confirm(back, next.code), 204);
  const notice = await arriving(mailbox, count + 2, home);
  assert.equal(notice.subject, "Your email address was changed or removed on Snowblocks");
  assert(!notice.text.includes(work), "The old address learned the new one");
  await expect(await ask.look(toHome), 410, refused("reset_replaced"));

  // Someone who has an administrator's link is not cut off by a stranger who asks for email.
  await settled(database);
  count = taken.length;
  const handed = draw();
  await expect(await ask.makeLink(alex, cam.actor.account_id, handed), 200);
  const warned = await arriving(mailbox, count, work);
  assert.equal(warned.subject, "A link to reset your password was made on Snowblocks");
  assert(!warned.text.includes(handed));
  later(database);
  await expect(await ask.forgot("cam"), 204);
  const byMail = secretIn((await arriving(mailbox, count + 1, work)).link);
  await expect(await ask.look(handed), 200);
  // Whichever is used first ends the other.
  await expect(await ask.reset(byMail, workspacePassword), 204);
  await expect(await ask.reset(handed), 410, refused("reset_replaced"));
  await arriving(mailbox, count + 2, work);

  // A change tells the person too. Without an address nothing is sent.
  const last = await ask.enter("cam");
  await expect(await ask.change(last, workspacePassword, fresh), 204);
  const changed = await arriving(mailbox, count + 3, work);
  assert.equal(changed.subject, "Your password was changed on Snowblocks");
  await expect(await ask.setEmail(last, null, fresh), 204);
  await arriving(mailbox, count + 4, work);
  later(database);
  await expect(await ask.forgot("cam"), 204);
  await quiet(count + 5, "A link went to an address that was removed");

  // The server that runs tells an administrator what the operator did beside it.
  await confirmed(alex, "alex@example.com");
  count = taken.length;
  assert.equal(recover(database, "alex", fresh, place.settings), 0);
  const recovered = await arriving(mailbox, count, "alex@example.com");
  assert.equal(recovered.subject, "Your password was reset on Snowblocks");

  // An invitation still goes out as before, through the same queue.
  await settled(database);
  // After a day nobody can read from the queue whom a message went to.
  database.sql("UPDATE invitation_emails SET created_at = created_at - interval '2 days'");
  database.sql("SELECT forget_recipients()");
  assert.equal(database.sql("SELECT count(*) FROM invitation_emails"), "0");
  await place.finish([workspacePassword, fresh, handed]);
}

/** The mail server refuses, thinks, or takes a message and never says so. The server dies. */
export async function checkPasswordMailTrouble(database: Postgres) {
  const place = await mailing(database, "password-trouble");
  const { mailbox, ask, confirmed } = place;
  const cam = await ask.enter("cam");
  const home = "cam@example.com";
  const hurry = () =>
    database.sql(`UPDATE invitation_emails SET due_at = now() WHERE state = 'queued';
      UPDATE invitation_emails SET claimed_until = now() WHERE claimed_until IS NOT NULL;
      NOTIFY snowblocks, 'email'`);
  const state = () =>
    database.sql("SELECT state FROM invitation_emails ORDER BY turn DESC LIMIT 1");
  const reaches = (wanted: string) => mailbox.until(() => state() === wanted, wanted);

  // The person sees that a code could not be sent. After a refusal that can pass, it is.
  mailbox.plan("rcpt", "550 5.1.1 No such user");
  await expect(await ask.setEmail(cam, "typo@example.com"), 204);
  await reaches("failed");
  assert.deepEqual((await ask.details(cam)).waiting?.problem, "address");
  mailbox.plan("rcpt", "450 4.2.0 Later");
  const count = mailbox.taken.length;
  await expect(await ask.setEmail(cam, home), 204);
  await mailbox.until(
    () => database.sql("SELECT count(*) FROM invitation_emails WHERE problem = 'busy'") === "1",
    "a refusal",
  );
  hurry();
  const { code } = await arriving(mailbox, count, home);
  await settled(database);
  await expect(await ask.confirm(cam, code), 204);

  // A message that was refused leaves no link behind. The next attempt has another one.
  mailbox.plan("content", "451 4.3.0 Later");
  let given = mailbox.given.length;
  await expect(await ask.forgot("cam"), 204);
  await mailbox.until(() => mailbox.given.length > given, "a message that is refused");
  await reaches("queued");
  const lost = secretIn(readMessage(mailbox.given[given]!.data).link);
  await expect(await ask.look(lost), 404, refused("reset_unknown"));
  hurry();
  await mailbox.until(() => mailbox.given.length > given + 1, "another attempt");
  await settled(database);
  const link = secretIn(readMessage(mailbox.given.at(-1)!.data).link);
  assert.notEqual(link, lost);
  await expect(await ask.look(link), 200);

  // Taken without an answer, its link works and it is not sent again.
  later(database);
  mailbox.plan("content", "vanish");
  given = mailbox.given.length;
  await expect(await ask.forgot("cam"), 204);
  await reaches("unknown");
  hurry();
  await delay(500);
  assert.equal(mailbox.given.length, given + 1, "It was sent twice");
  await expect(await ask.look(secretIn(readMessage(mailbox.given.at(-1)!.data).link)), 200);

  // The server dies before the message left. The next one sends it, once.
  later(database);
  const held = mailbox.hold("rcpt");
  given = mailbox.given.length;
  await expect(await ask.forgot("cam"), 204);
  await held.arrived;
  place.server().kill();
  await delay(200);
  held.release();
  await place.restart();
  hurry();
  await mailbox.until(() => mailbox.given.length > given, "the message after a restart");
  await settled(database);
  assert.equal(mailbox.given.length, given + 1);
  // It changes while a message is on its way: the one that comes late opens nothing.
  later(database);
  const slow = mailbox.hold("rcpt");
  given = mailbox.given.length;
  await expect(await ask.forgot("cam"), 204);
  await slow.arrived;
  await expect(await ask.change(cam, workspacePassword, fresh), 204);
  slow.release();
  await mailbox.until(() => mailbox.given.length > given, "the notice of the change");
  await settled(database);
  assert.equal(mailbox.given.length, given + 1, "A link left after the password had changed");
  assert.equal(
    readMessage(mailbox.given.at(-1)!.data).subject,
    "Your password was changed on Snowblocks",
  );

  // No mail server at all: asking says the same, and nothing else suffers.
  await confirmed(await ask.enter("alex"), "alex@example.com");
  await mailbox.close();
  later(database);
  for (const name of ["cam", "nobody-at-all"]) await expect(await ask.forgot(name), 204);
  sessionCookie(await ask.login("cam", fresh));
  await place.server().stop();
}

/** An instance from before, with people, sessions, a waiting invitation and addresses. */
export async function upgradePasswords(database: Postgres, other: Postgres) {
  // The hash of a password that is known. How it is made did not change.
  other.start();
  await (await seedTeam(other, "passwords-hash")).running.stop();
  const hash = other.sql("SELECT password_hash FROM accounts WHERE username = 'alex'");
  const names = readdirSync("apps/server/migrations").sort();
  database.sql(
    "CREATE TABLE schema_migrations (version integer PRIMARY KEY, script text NOT NULL)",
  );
  const before = names.filter((name) => name < "022");
  assert.equal(before.length, 21);
  for (const [index, name] of before.entries()) {
    const script = readFileSync(path.join("apps/server/migrations", name), "utf8");
    database.sql(script);
    database.sql(
      `INSERT INTO schema_migrations VALUES (${String(index + 1)},$migration$${script}$migration$)`,
    );
  }
  const fixture = (name: string) => readFileSync(`apps/server/tests/fixtures/${name}.sql`, "utf8");
  database.sql(fixture("account"));
  database.sql("UPDATE accounts SET username='alex'; UPDATE installation SET claimed=true");
  for (const name of ["businesses", "team", "agency"]) database.sql(fixture(name));
  database.sql(`UPDATE accounts SET password_hash = '${hash}', email = username || '@example.com'`);
  const invitation = draw();
  database.sql(`INSERT INTO invitations (workspace_id, role, secret_hash, invited_by, inviter,
      operation_id) SELECT m.workspace_id, 'viewer', sha256('${invitation}'), m.account_id, m.id, 'one'
      FROM memberships m JOIN workspaces w ON w.id = m.workspace_id
      WHERE w.name = 'North' AND m.role = 'owner';
    INSERT INTO invitation_emails (invitation_id, workspace_id, operation_id, recipient)
    SELECT id, workspace_id, 'one', 'erin@example.com' FROM invitations`);
  const picture = () =>
    database.sql(`SELECT string_agg(concat_ws('/', a.id, a.username, a.password_hash, a.email,
        a.instance_admin, (SELECT count(*) FROM sessions s WHERE s.account_id = a.id),
        (SELECT count(*) FROM memberships m WHERE m.account_id = a.id)), E'\\n' ORDER BY a.id)
      FROM accounts a`);
  const old = picture();

  // It stops right before the new version is saved, and the next start does it again.
  database.sql(fixture("pause"));
  const cut = await launch(database, 0, async () => {
    await waitForLock(database, 1, "Timeout");
    database.stop("immediate");
  });
  await cut.stop();
  database.start();
  assert.equal(database.sql("SELECT max(version) FROM schema_migrations"), "21");
  assert.equal(database.sql("SELECT to_regclass('password_resets') IS NULL"), "t");
  database.sql("DROP TRIGGER pause_after_ddl ON schema_migrations");

  const mailbox = await startMailServer();
  const settings = mailSettings(database, mailbox);
  let running = await launch(database, 0, undefined, 5173, settings);
  const { url, port } = running;
  assert.equal(picture(), old, "The upgrade changed an account");
  const { instance_id } = (await (await fetch(url + "/api/readiness")).json()) as {
    instance_id: string;
  };
  const ask = asking(url, instance_id);
  // Whoever was signed in still is, and what waited is sent.
  const cookie = `__Host-snowblocks-${instance_id}=synthetic-session`;
  const alex = { cookie, actor: await currentActor(url, cookie) };
  assert(await ask.works(alex));
  assert.equal(
    readMessage((await mailbox.next(0)).data).subject,
    "Invitation to “North” on Snowblocks",
  );
  await expect(await invitee(url, instance_id).preview(invitation), 200);
  // Nobody proved these addresses, so no link goes there.
  const own = await ask.details(alex);
  assert.deepEqual(
    [own.email, own.email_confirmed, own.events.length],
    ["alex@example.com", false, 0],
  );
  await expect(await ask.forgot("alex"), 204);
  await lookedUp(database);
  assert.equal(mailbox.taken.length, 1);
  const cam = await ask.enter("cam");
  await expect(await ask.change(cam, workspacePassword, fresh), 204);
  await expect(await ask.change(cam, fresh, workspacePassword), 204);

  // A copy brings back a password, a link and an address that were given up since. The guide
  // ends what can be ended.
  await expect(await ask.setEmail(cam, "cam@example.com"), 204);
  const { code } = await arriving(mailbox, 1, "cam@example.com");
  await settled(database);
  await expect(await ask.confirm(cam, code), 204);
  const handed = draw();
  await expect(await ask.makeLink(alex, cam.actor.account_id, handed), 200);
  await arriving(mailbox, 2, "cam@example.com");
  await settled(database);
  await running.stop();
  database.backUp();
  running = await launch(database, port, undefined, 5173, settings);
  await expect(await ask.reset(handed), 204);
  await running.stop();
  database.restore();
  const guide = readFileSync("docs/restore.md", "utf8");
  const [clear, lock] = [...guide.matchAll(/```sql\n([^`]+)```/g)].map((match) => match[1]!);
  database.sql(clear!);
  // Someone else knew dev's password, and alex is an administrator.
  assert(lock?.includes("password_hash = ''"));
  database.sql(lock!.replace("THEIR_USERNAME", "dev"));
  assert.equal(recover(database, "alex", fresh), 0);
  running = await launch(database, port, undefined, 5173, settings);
  for (const person of [alex, cam]) assert(!(await ask.works(person)), "A session came back");
  await expect(await ask.reset(handed), 410, refused("reset_replaced"));
  const count = mailbox.taken.length;
  await expect(await ask.forgot("cam"), 204);
  await lookedUp(database);
  assert.equal(mailbox.taken.length, count, "A link went to an address from the copy");
  sessionCookie(await ask.login("cam"));
  for (const [name, password] of [
    ["dev", workspacePassword],
    ["dev", ""],
    ["alex", workspacePassword],
  ])
    await expect(await ask.login(name!, password), 401);
  const admin = await ask.enter("alex", fresh);
  const { accounts } = JSON.parse(await expect(await ask.accounts(admin), 200)) as {
    accounts: Account[];
  };
  const { account_id } = accounts.find((one) => one.username === "dev")!;
  const forDev = draw();
  await expect(await ask.makeLink(admin, account_id, forDev, fresh), 200);
  await expect(await ask.login("dev"), 401);
  await expect(await ask.reset(forDev), 204);
  sessionCookie(await ask.login("dev", fresh));
  await running.stop();
  await mailbox.close();
}

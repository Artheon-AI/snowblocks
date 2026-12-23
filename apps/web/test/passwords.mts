import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { inviter, invitee } from "./invitations.mts";
import {
  binary,
  currentActor,
  launch,
  native,
  post,
  sessionCookie,
  workspacePassword,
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
  email: string;
  events: { what: string; by: string | null; at: string; times: number }[];
};
type Account = {
  account_id: string;
  username: string;
  instance_admin: boolean;
  link_until: string | null;
  link_id: string | null;
};

/** What the operator of the host does for an administrator. */
export function recover(database: Pick<Postgres, "socket">, username: string, password: string) {
  const result = spawnSync(binary, ["--recover-admin", username], {
    env: { ...process.env, SNOWBLOCKS_DATABASE_SOCKET: database.socket },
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
    changeEmail: (person: Person, email: string, password = workspacePassword) =>
      own("account/email", person, { email, password }),
    accounts: ({ cookie, actor }: Person) => post(url, "accounts", actor, cookie),
    makeLink: (person: Person, account_id: string, secret: string, password = workspacePassword) =>
      own("accounts/reset", person, { account_id, secret, password }),
    cancelLink: (person: Person, account_id: string) =>
      own("accounts/reset/cancel", person, { account_id }),
    look: (secret: string) => post(url, "password/link", { instance_id, secret }),
    reset: (secret: string, password = fresh, form = draw()) =>
      post(url, "password/reset", { instance_id, secret, form, password }),
  };
}
export const what = ({ events }: Details) => events.map((event) => event.what);

/** Attempts of the last minute, without waiting for it to pass. */
export const forgive = (database: Postgres) => database.sql("DELETE FROM attempts");

/** Nothing private in what the server or PostgreSQL wrote down, or in any table. */
function nothingKept(database: Postgres, said: string, secrets: string[]) {
  const written = said + readFileSync(path.join(database.socket, "data/server.log"), "utf8");
  const tables = ["accounts", "sessions", "password_resets", "account_events", "attempts"];
  const stored = tables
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

/** Change a password, and let an administrator make a link. */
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
  const teamSeenBy = async (username: string) => {
    const place = await (await signIn(url, instance_id, username)).enter("North");
    return JSON.parse(await expect(await place.list(), 200)) as {
      username: string;
      password_reset: { by: string | null } | null;
    }[];
  };
  const marks = Object.fromEntries(
    (await teamSeenBy("dev")).map((m) => [m.username, m.password_reset]),
  );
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

  // The operator of the host is the last way in, and that is written down too.
  assert.notEqual(recover(database, "cam", fresh), 0);
  assert.notEqual(recover(database, "alex", "alexalexalexalexalex"), 0);
  assert(await ask.works(alex));
  assert.equal(recover(database, "Alex", fresh), 0);
  assert(!(await ask.works(alex)));
  const owner = await ask.enter("alex", fresh);
  assert.deepEqual(what(await ask.details(owner)), ["password_recovered"]);

  // Links that someone hands over lead to where the others open Snowblocks.
  await restarted.stop();
  const publicOrigin = "https://snowblocks.test";
  const hosting = { SNOWBLOCKS_PUBLIC_ORIGIN: publicOrigin };
  const hosted = await launch(database, running.port, undefined, 5173, hosting);
  const { reset_address } = JSON.parse(await expect(await ask.accounts(owner), 200)) as {
    reset_address: string;
  };
  assert.equal(reset_address, `${publicOrigin}/reset`);
  const team = await (await signIn(url, instance_id, "alex", fresh)).enter("North");
  assert.equal((await inviter(team).all()).join_address, `${publicOrigin}/join`);
  await hosted.stop();
  const cookies = [alex, cam, phone, back].map(({ cookie }) => cookie.split("=")[1]!);
  const said = nothingKept(database, running.logs() + restarted.logs() + hosted.logs(), [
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

/** An instance from before, with people, sessions, and links that were copied or sent. */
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
  const migrate = (name: string, version: number) => {
    const script = readFileSync(path.join("apps/server/migrations", name), "utf8");
    database.sql(script);
    database.sql(
      `INSERT INTO schema_migrations VALUES (${String(version)},$migration$${script}$migration$)`,
    );
  };
  for (const [index, name] of before.entries()) migrate(name, index + 1);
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
  // The version that sent email, with a link from an administrator, one that somebody asked
  // for, and what was written down about them.
  migrate(names[21]!, 22);
  const handed = draw();
  database.sql(`UPDATE accounts SET email_confirmed_at = now() WHERE username = 'cam';
    INSERT INTO password_resets (account_id, made_by, secret_hash, expires_at)
    SELECT c.id, a.id, sha256('${handed}'), now() + interval '1 day'
    FROM accounts c, accounts a WHERE c.username = 'cam' AND a.username = 'alex';
    INSERT INTO password_resets (account_id, expires_at)
    SELECT id, now() + interval '1 hour' FROM accounts WHERE username = 'cam';
    INSERT INTO reset_requests (subject) VALUES (sha256('cam'));
    INSERT INTO account_events (account_id, what) SELECT id, t.what FROM accounts,
      (VALUES ('email_confirmed'), ('link_sent'), ('link_made')) t(what) WHERE username = 'cam'`);

  // It stops right before the new version is saved, and the next start does it again.
  database.sql(fixture("pause"));
  const cut = await launch(database, 0, async () => {
    await waitForLock(database, 1, "Timeout");
    database.stop("immediate");
  });
  await cut.stop();
  database.start();
  assert.equal(database.sql("SELECT max(version) FROM schema_migrations"), "22");
  assert.equal(database.sql("SELECT to_regclass('invitation_emails') IS NULL"), "f");
  database.sql("DROP TRIGGER pause_after_ddl ON schema_migrations");

  let running = await launch(database);
  const { url, port } = running;
  assert.equal(picture(), old, "The upgrade changed an account");
  const { instance_id } = (await (await fetch(url + "/api/readiness")).json()) as {
    instance_id: string;
  };
  const ask = asking(url, instance_id);
  // Whoever was signed in still is, and a link that was handed over still works.
  const cookie = `__Host-snowblocks-${instance_id}=synthetic-session`;
  const alex = { cookie, actor: await currentActor(url, cookie) };
  assert(await ask.works(alex));
  await expect(await invitee(url, instance_id).preview(invitation), 200);
  await expect(await ask.look(handed), 200);
  const cam = await ask.enter("cam");
  assert.deepEqual(what(await ask.details(cam)), ["link_made"]);
  assert.equal(database.sql("SELECT count(*) FROM password_resets"), "1");
  await expect(await ask.change(cam, workspacePassword, fresh), 204);
  await expect(await ask.change(cam, fresh, workspacePassword), 204);

  // A copy brings back a password and a link that were given up since. The guide ends what
  // can be ended.
  const later = draw();
  await expect(await ask.makeLink(alex, cam.actor.account_id, later), 200);
  await running.stop();
  database.backUp();
  running = await launch(database, port);
  await expect(await ask.reset(later), 204);
  await running.stop();
  database.restore();
  const guide = readFileSync("docs/restore.md", "utf8");
  const [clear, lock] = [...guide.matchAll(/```sql\n([^`]+)```/g)].map((match) => match[1]!);
  database.sql(clear!);
  // Someone else knew dev's password, and alex is an administrator.
  assert(lock?.includes("password_hash = ''"));
  database.sql(lock!.replace("THEIR_USERNAME", "dev"));
  assert.equal(recover(database, "alex", fresh), 0);
  running = await launch(database, port);
  for (const person of [alex, cam]) assert(!(await ask.works(person)), "A session came back");
  await expect(await ask.reset(later), 410, refused("reset_replaced"));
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
}

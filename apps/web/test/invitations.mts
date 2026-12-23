import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import type { Browser, Page } from "playwright";

import { capture } from "./station.mts";
import { promptly, stillWaiting } from "./live.mts";
import {
  addressOf,
  freePort,
  launch,
  native,
  post,
  sessionCookie,
  webOrigin,
  workspacePassword,
  type Hosting,
} from "./support.mts";
import { expect, fits, seedTeam, signIn, waitForLock } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

type Invitation = {
  invitation_id: string;
  role: string;
  invited_by: string;
  created_at: string;
  expires_at: string;
  state: string;
  accepted_by: string | null;
  manageable: boolean;
};
type Invitations = { join_address: string; roles: string[]; invitations: Invitation[] };
type Workspace = { workspace_id: string; membership_id: string; name: string; role: string };
type Joined = { workspace: Workspace; joined: boolean };
export type Person = Awaited<ReturnType<typeof signIn>>;
export type Place = Awaited<ReturnType<Person["enter"]>>;

export const drawSecret = () => randomBytes(16).toString("hex");
const refused = (error: string) => ({ error });

/** What a manager's client does. It draws the secret, and the instance keeps a digest. */
export function inviter(place: Place) {
  const { context: workspace } = place;
  const list = () => place.send("invitations", workspace);
  return {
    list,
    all: async () => JSON.parse(await expect(await list(), 200)) as Invitations,
    invite: (role: string, secret = drawSecret(), operation_id: string = crypto.randomUUID()) =>
      place.send("invitations/create", { workspace, operation_id, secret, role }),
    replace: (
      { invitation_id }: Pick<Invitation, "invitation_id">,
      secret = drawSecret(),
      operation_id: string = crypto.randomUUID(),
    ) => place.send("invitations/replace", { workspace, operation_id, secret, invitation_id }),
    revoke: ({ invitation_id }: Pick<Invitation, "invitation_id">) =>
      place.send("invitations/revoke", { workspace, invitation_id }),
    /** Invite someone and return the secret of their link. */
    async link(role = "editor") {
      const secret = drawSecret();
      const text = await expect(
        await place.send("invitations/create", {
          ...{ workspace, operation_id: crypto.randomUUID(), secret, role },
        }),
        200,
      );
      return { secret, invitation: JSON.parse(text) as Invitation };
    },
  };
}

/** What whoever holds a link can do on one instance. */
export function invitee(url: string, instance_id: string) {
  return {
    preview: (secret: string, person?: Person) =>
      post(
        url,
        "invitations/preview",
        { instance_id, secret, actor: person?.actor ?? null },
        person?.cookie,
      ),
    accept: (secret: string, { actor, cookie }: Person) =>
      post(url, "invitations/accept", { actor, secret }, cookie),
    /** `form` is what one page repeats when it sends the same form again. */
    join: (
      ...[
        secret,
        username,
        password = workspacePassword,
        cookie = "",
        form = drawSecret(),
        email,
      ]: [
        ...[secret: string, username: string, password?: string, cookie?: string, form?: string],
        email?: string,
      ]
    ) =>
      post(
        url,
        "invitations/join",
        { instance_id, secret, form, username, email: email ?? addressOf(username), password },
        cookie,
      ),
  };
}
const joined = async (response: Response) => JSON.parse(await expect(response, 200)) as Joined;

/** Who may invite whom, what a link says and does, and what is left when it is spent. */
export async function checkInvitations(database: Postgres) {
  const { running, instance_id } = await seedTeam(database, "invitations");
  const { url } = running;
  const person = (username: string) => signIn(url, instance_id, username);
  const { preview, accept, join } = invitee(url, instance_id);
  const alex = await person("alex");
  const [dev, cam] = [await person("dev"), await person("cam")];
  const [bea, guest] = [await person("bea"), await person("guest")];
  const north = await alex.enter("North");
  const owner = inviter(north);
  const admin = inviter(await dev.enter("North"));
  const accounts = () => Number(database.sql("SELECT count(*) FROM accounts"));
  const secrets: string[] = [];
  const link = async (from = owner, role?: string) => {
    const made = await from.link(role);
    secrets.push(made.secret);
    return made;
  };

  // Making a link creates no account. Whoever has it sees where it leads, twice.
  const before = accounts();
  const first = await link();
  assert.deepEqual(
    { ...first.invitation, invitation_id: "", created_at: "", expires_at: "" },
    {
      ...{ invitation_id: "", created_at: "", expires_at: "" },
      ...{ role: "editor", invited_by: "alex", state: "pending" },
      ...{ accepted_by: null, manageable: true },
    },
  );
  const lasts = Date.parse(first.invitation.expires_at) - Date.parse(first.invitation.created_at);
  assert.equal(Math.round(lasts / 3600_000), 7 * 24);
  const open = {
    status: "open",
    workspace_name: "North",
    role: "editor",
    invited_by: "alex",
    expires_at: first.invitation.expires_at,
  };
  for (let i = 0; i < 2; i++) {
    await expect(await preview(first.secret), 200, open);
    await expect(await preview(first.secret, guest), 200, open);
  }
  assert.equal(accounts(), before);
  assert.deepEqual((await guest.directory()).workspaces, []);

  // Accepting gives one membership, and a repeated acceptance answers with the same one.
  const got = await joined(await accept(first.secret, guest));
  assert.equal(got.joined, true);
  assert.deepEqual([got.workspace.name, got.workspace.role], ["North", "editor"]);
  assert.deepEqual((await guest.directory()).workspaces, [got.workspace]);
  assert.deepEqual(await joined(await accept(first.secret, guest)), got);
  await expect(await preview(first.secret, guest), 200, {
    ...{ status: "member", workspace: got.workspace },
  });
  // For everyone else the link is spent, and it no longer says where it led.
  await expect(await preview(first.secret), 410, refused("invitation_used"));
  await expect(await preview(first.secret, bea), 410, refused("invitation_used"));
  await expect(await accept(first.secret, bea), 410, refused("invitation_used"));
  await expect(await join(first.secret, "late"), 410, refused("invitation_used"));
  assert.equal(accounts(), before);
  assert.deepEqual(
    (await owner.all()).invitations.map((i) => [i.state, i.accepted_by, i.manageable]),
    [["accepted", "guest", false]],
  );

  // A member keeps the role they have, and the link stays good for someone else.
  const second = await link(owner, "admin");
  const kept = await joined(await accept(second.secret, cam));
  assert.deepEqual([kept.joined, kept.workspace.role], [false, "editor"]);
  await expect(await preview(second.secret, cam), 200, {
    ...{ status: "member", workspace: kept.workspace },
  });

  // Joining with a new account makes the account, the session and the membership at once.
  const refusedNames: [string, string, number, string][] = [
    ["", workspacePassword, 422, "invalid_username"],
    ["no spaces", workspacePassword, 422, "invalid_username"],
    ["erin", "too short", 422, "invalid_password"],
    ["CAM", workspacePassword, 409, "username_taken"],
  ];
  for (const [name, password, status, error] of refusedNames)
    await expect(await join(second.secret, name, password), status, refused(error));
  assert.equal(accounts(), before, "A refused sign-up left an account");
  await expect(
    await join(second.secret, "erin", workspacePassword, cam.cookie),
    ...([409, refused("access_changed")] as const),
  );
  const form = drawSecret();
  secrets.push(form);
  const sendAgain = (name = "erin", password = workspacePassword) =>
    join(second.secret, name, password, "", form);
  const welcome = await sendAgain();
  const cookie = welcome.headers.get("set-cookie")!;
  assert.match(cookie, /^__Host-snowblocks-.*HttpOnly; Secure; SameSite=Strict/);
  const erin = await joined(welcome);
  assert.deepEqual([erin.joined, erin.workspace.role], [true, "admin"]);
  assert.equal(accounts(), before + 1);
  const mine = await (
    await fetch(url + "/api/readiness", { headers: { cookie: cookie.split(";")[0]! } })
  ).json();
  assert.equal(mine.status, "signed_in");
  assert.equal(mine.username, "erin");
  // Whoever else has the link hears that it was used, and nothing about by whom. The right
  // name and even the right password get the same answer as any other, as fast and as often
  // as someone asks, and none of that counts as an attempt to sign in as erin.
  const used = refused("invitation_used");
  const soonest: Record<string, number> = {};
  for (const [name, password] of [
    ["frank", "a wrong synthetic guess"],
    ["erin", "a wrong synthetic guess"],
    ["erin", workspacePassword],
  ] as const)
    for (let i = 0; i < 8; i++) {
      const started = performance.now();
      await expect(await join(second.secret, name, password), 410, used);
      const took = performance.now() - started;
      soonest[name + password] = Math.min(took, soonest[name + password] ?? Infinity);
    }
  assert(Math.max(...Object.values(soonest)) < 50, "The answer took as long as a password does");
  // The reply was lost, so the same page sends the same form again and gets in. Nobody can
  // try passwords with it for long, and erin can still sign in.
  assert.deepEqual(await joined(await sendAgain()), erin);
  await expect(await sendAgain("frank"), 410, used);
  // Joining and coming back were the first two of the six times that a link takes a password.
  const guesses = [];
  for (let i = 0; i < 5; i++)
    guesses.push((await sendAgain("erin", "another synthetic passphrase")).status);
  assert.deepEqual(guesses, [410, 410, 410, 410, 429]);
  await person("erin");
  assert.equal(accounts(), before + 1);

  // Each role against the API directly. Editors, Viewers and outsiders learn nothing.
  const third = await link(owner, "admin");
  assert.deepEqual((await owner.all()).roles, ["admin", "editor", "viewer"]);
  const forAdmin = await admin.all();
  assert.deepEqual(forAdmin.roles, ["editor", "viewer"]);
  assert.deepEqual(
    forAdmin.invitations.filter((i) => i.state === "pending").map((i) => [i.role, i.manageable]),
    [["admin", false]],
  );
  const forbidden = refused("forbidden");
  await expect(await admin.invite("admin"), 403, forbidden);
  await expect(await admin.revoke(third.invitation), 403, forbidden);
  await expect(await admin.replace(third.invitation), 403, forbidden);
  await expect(await owner.invite("owner"), 403, forbidden);
  await expect(await owner.invite("superuser"), 400);
  await expect(await owner.invite("editor", "guess"), 400);
  await expect(await owner.invite("editor", drawSecret(), "not an operation"), 400);
  const beaSouth = inviter(await bea.enter("South"));
  for (const outsider of [inviter(await cam.enter("North")), beaSouth]) {
    await expect(await outsider.list(), 403, forbidden);
    for (const role of ["admin", "editor", "viewer"])
      await expect(await outsider.invite(role), 403, forbidden);
    await expect(await outsider.revoke(third.invitation), 403, forbidden);
    await expect(await outsider.replace(third.invitation), 403, forbidden);
  }
  // A manager of another business reaches nothing here.
  const elsewhere = inviter(await alex.enter("South"));
  await expect(await elsewhere.revoke(third.invitation), 409, refused("access_changed"));
  await expect(await elsewhere.replace(third.invitation), 409, refused("access_changed"));
  assert.deepEqual((await elsewhere.all()).invitations, []);
  await expect(await preview(third.secret), 200);

  // Repeating a change does nothing twice, and its ID stands for nothing else.
  const [secret, operation] = [drawSecret(), crypto.randomUUID()];
  secrets.push(secret);
  const once = await expect(await admin.invite("viewer", secret, operation), 200);
  assert.equal(await expect(await admin.invite("viewer", secret, operation), 200), once);
  await expect(await admin.invite("editor", secret, operation), 409, refused("operation_reused"));
  await expect(await admin.invite("viewer", secret), 409, refused("operation_reused"));
  const old = JSON.parse(once) as Invitation;
  const [next, change] = [drawSecret(), crypto.randomUUID()];
  secrets.push(next);
  const renewed = await expect(await owner.replace(old, next, change), 200);
  assert.equal(await expect(await owner.replace(old, next, change), 200), renewed);
  const successor = JSON.parse(renewed) as Invitation;
  assert.deepEqual([successor.role, successor.invited_by], ["viewer", "alex"]);
  assert.notEqual(successor.invitation_id, old.invitation_id);
  await expect(await admin.replace(old), 409, refused("access_changed"));
  await expect(await admin.revoke(old), 409, refused("access_changed"));
  await expect(await preview(secret), 410, refused("invitation_replaced"));
  await expect(await accept(secret, bea), 410, refused("invitation_replaced"));
  await expect(await preview(next), 200);
  for (let i = 0; i < 2; i++) await expect(await admin.revoke(successor), 204);
  await expect(await admin.replace(successor), 409, refused("access_changed"));
  for (const answer of [await preview(next), await accept(next, bea), await join(next, "frank")])
    await expect(answer, 410, refused("invitation_revoked"));
  const { invitation: spent } = first;
  await expect(await owner.revoke(spent), 409, refused("access_changed"));
  await expect(await owner.replace(spent), 409, refused("access_changed"));

  // Time runs out for a link like for a session.
  const fourth = await link();
  database.sql(
    `UPDATE invitations SET expires_at = now() WHERE id = '${fourth.invitation.invitation_id}'`,
  );
  for (const answer of [
    await preview(fourth.secret),
    await accept(fourth.secret, bea),
    await join(fourth.secret, "frank"),
  ])
    await expect(answer, 410, refused("invitation_expired"));
  const state = async (of: Invitation) =>
    (await owner.all()).invitations.find((i) => i.invitation_id === of.invitation_id)?.state;
  assert.equal(await state(fourth.invitation), "expired");
  const renewal = drawSecret();
  secrets.push(renewal);
  await expect(await owner.replace(fourth.invitation, renewal), 200);
  await expect(await preview(renewal), 200);

  // An invitation is as good as what its maker may still do.
  const theirs = await link(admin, "viewer");
  const team = JSON.parse(await expect(await north.list(), 200)) as Parameters<
    Place["change"]
  >[0][];
  const member = (name: string) => team.find((m) => m.username === name)!;
  await expect(await north.change(member("dev"), "editor"), 204);
  for (const answer of [
    await preview(theirs.secret),
    await accept(theirs.secret, bea),
    await join(theirs.secret, "frank"),
  ])
    await expect(answer, 410, refused("invitation_revoked"));
  assert.equal(await state(theirs.invitation), "suspended");
  await expect(await north.change({ ...member("dev"), role: "editor" }, "admin"), 204);
  await expect(await preview(theirs.secret), 200);
  await expect(await north.remove({ ...member("dev"), role: "admin" }), 204);
  await expect(await accept(theirs.secret, bea), 410, refused("invitation_revoked"));
  // The Owner can take it over.
  const taken = drawSecret();
  secrets.push(taken);
  await expect(await owner.replace(theirs.invitation, taken), 200);
  // Someone who was removed comes back with a new membership.
  const again = await joined(await accept(taken, dev));
  assert.deepEqual([again.joined, again.workspace.role], [true, "viewer"]);
  assert.notEqual(again.workspace.membership_id, member("dev").membership_id);

  // A guess, a wrong instance and a lost session learn nothing of any workspace.
  const unknown = refused("invitation_unknown");
  await expect(await preview(drawSecret()), 404, unknown);
  await expect(await accept(drawSecret(), bea), 404, unknown);
  await expect(await join(drawSecret(), "cam"), 404, unknown);
  for (const guess of ["", "guess", third.secret.toUpperCase(), third.secret + "0"])
    await expect(await preview(guess), 404, unknown);
  const wrong = invitee(url, crypto.randomUUID());
  await expect(await wrong.preview(third.secret), 404, unknown);
  await expect(await wrong.join(third.secret, "frank"), 404, unknown);
  const lost = { ...bea, cookie: "" };
  await expect(await preview(third.secret, lost), 401);
  await expect(await accept(third.secret, lost), 401);
  await expect(await accept(third.secret, { ...bea, actor: cam.actor }), 401);
  const from = (origin: string) =>
    post(
      url,
      "invitations/preview",
      { instance_id, secret: third.secret, actor: null },
      "",
      origin,
    );
  await expect(await from("https://wrong.example"), 400);
  // The desktop app brings its own session. It cannot get another one here.
  const code = sessionCookie(
    await post(url, "sign-in", { instance_id, username: "bea", password: workspacePassword }),
  ).split("=")[1]!;
  const body = { secret: third.secret };
  await expect(
    await native(url, "invitations/preview", { ...body, instance_id, actor: bea.actor }, code),
    200,
  );
  await expect(
    await native(
      url,
      "invitations/join",
      {
        ...{ ...body, instance_id, form: drawSecret() },
        ...{ username: "frank", email: addressOf("frank"), password: workspacePassword },
      },
      code,
    ),
    ...([403, forbidden] as const),
  );
  // Guesses run out before long, and a real link still works.
  let status = 404;
  for (let i = 0; i < 40 && status === 404; i++) status = (await preview(drawSecret())).status;
  assert.equal(status, 429);
  await expect(await preview(third.secret), 200);
  // So do the names someone tries with one link.
  const names = [];
  for (let i = 0; i < 7; i++) names.push((await join(third.secret, "bea")).status);
  assert.deepEqual(names, [...Array.from({ length: 6 }, () => 409), 429]);

  // Only so many can be open at a time. One that ends makes room.
  const pending = (await owner.all()).invitations.filter((i) => i.state === "pending");
  for (let i = pending.length; i < 50; i++) await link();
  await expect(await owner.invite("editor"), 409, refused("invitation_limit"));
  await expect(await owner.revoke(third.invitation), 204);
  // Many who ask at once get no more than that either.
  const rush = await Promise.all([1, 2, 3, 4, 5].map(() => owner.invite("editor")));
  assert.deepEqual(
    rush.map((r) => r.status).sort((a, b) => a - b),
    [200, 409, 409, 409, 409],
  );

  // The database and the logs have no secret. Neither do the lists.
  const listed = await expect(await owner.list(), 200);
  const stored = database.sql("SELECT string_agg(i::text, ' ') FROM (SELECT * FROM invitations) i");
  for (const one of secrets)
    for (const text of [running.logs(), listed, stored])
      // PostgreSQL shows bytes in hexadecimal.
      for (const written of [one, Buffer.from(one).toString("hex")])
        assert(!text.includes(written), "A secret was kept");
  await races(database, url, instance_id);
  const log = readFileSync(path.join(database.socket, "data/server.log"), "utf8");
  for (const one of secrets) assert(!(log + running.logs()).includes(one), "A secret was logged");
  await running.stop();
}

/** Whoever may see the people hears of a change at once, and nobody else hears anything. */
export async function checkLivePeople(database: Postgres) {
  const { running, instance_id } = await seedTeam(database, "people");
  const person = (username: string) => signIn(running.url, instance_id, username);
  const [alex, dev, cam] = [await person("alex"), await person("dev"), await person("cam")];
  const { accept } = invitee(running.url, instance_id);
  const north = await alex.enter("North");
  const owner = inviter(north);
  /** Follow a workspace like an open page, from what it was told last. */
  async function watch(who: Person, name: string) {
    const place = await who.enter(name);
    const read = async (wait: boolean, people?: string) =>
      JSON.parse(
        await expect(
          await place.send("blocks/changes", {
            ...{ workspace: place.context, after: 0, wait, people },
          }),
          200,
        ),
      ) as { people: string; changes: unknown[] };
    let { people } = await read(false);
    return {
      /** Resolves with the next answer. The page then knows it. */
      next: async () => ({ people } = await read(true, people)),
      now: async () => (await read(false)).people,
    };
  }
  const [managing, administering] = [await watch(alex, "North"), await watch(dev, "North")];
  const [editing, elsewhere] = [await watch(cam, "North"), await watch(cam, "South")];
  const quiet = [editing.next(), elsewhere.next()];
  async function told(act: () => Promise<unknown>, what: string) {
    const heard = [managing.next(), administering.next()];
    await delay(150);
    const acted = act();
    await promptly(Promise.all(heard), what);
    await acted;
  }
  await told(() => owner.link(), "A new invitation");
  const { secret, invitation } = await owner.link("viewer");
  await managing.next();
  await administering.next();
  const guest = await person("guest");
  await told(() => accept(secret, guest), "Someone who joins");
  // Another role shows in the lists of every manager, and in what its owner's links are
  // worth. Whoever may not see the team hears nothing of it.
  const members = JSON.parse(await expect(await north.list(), 200)) as Parameters<
    Place["change"]
  >[0][];
  const joiner = members.find((m) => m.username === "guest")!;
  await told(() => north.change(joiner, "editor"), "Another role");
  const spare = await owner.link();
  await managing.next();
  await administering.next();
  await told(() => owner.revoke(spare.invitation), "A revoked invitation");
  await stillWaiting(Promise.race(quiet), 300);
  assert.equal(invitation.role, "viewer");

  // The person who joins hears of it on every page they have open elsewhere.
  const invited = await inviter(await alex.enter("South")).link();
  const theirs = await watch(guest, "North");
  const heard = theirs.next();
  await delay(150);
  await expect(await accept(invited.secret, guest), 200);
  await promptly(heard, "A workspace someone joined");
  await Promise.all(quiet);
  // Being told that nothing happened after a while is no news either.
  const before = await editing.now();
  await expect(await owner.invite("editor"), 200);
  assert.equal(await editing.now(), before);
  await running.stop();
}

/** What can happen to a link while someone is accepting it, each order decided by the test. */
async function races(database: Postgres, url: string, instance_id: string) {
  const person = (username: string) => signIn(url, instance_id, username);
  const { preview, accept, join } = invitee(url, instance_id);
  const [alex, bea] = [await person("alex"), await person("bea")];
  const operator = await person("operator");
  const north = await alex.enter("North");
  const owner = inviter(north);
  database.sql("DELETE FROM invitations");
  const leave = (name: string) =>
    database.sql(
      `DELETE FROM memberships USING accounts a WHERE a.id = account_id AND a.username = '${name}' AND role <> 'owner'`,
    );
  const count = (name: string) =>
    Number(
      database.sql(
        `SELECT count(*) FROM memberships m JOIN accounts a ON a.id = m.account_id
         JOIN workspaces w ON w.id = m.workspace_id WHERE a.username = '${name}' AND w.name = 'North'`,
      ),
    );
  const outcomes = async (answers: Promise<Response>[]) =>
    (await Promise.all(answers)).map((r) => r.status).sort((a, b) => a - b);

  // Two people race for one link, and one person presses twice.
  for (let round = 0; round < 5; round++) {
    const { secret } = await owner.link();
    assert.deepEqual(await outcomes([accept(secret, bea), accept(secret, operator)]), [200, 410]);
    assert.equal(count("bea") + count("operator"), 1);
    leave("bea");
    leave("operator");
    const twice = await owner.link("viewer");
    const answers = await Promise.all([1, 2, 3].map(() => accept(twice.secret, bea)));
    const [one, ...others] = await Promise.all(answers.map(joined));
    for (const other of others) assert.deepEqual(other, one);
    assert.equal(count("bea"), 1);
    leave("bea");
  }
  // Two strangers sign up with one link, and one sends the form twice.
  const accounts = () => Number(database.sql("SELECT count(*) FROM accounts"));
  const before = accounts();
  const contested = await owner.link();
  assert.deepEqual(
    await outcomes([join(contested.secret, "gail"), join(contested.secret, "hugo")]),
    [200, 410],
  );
  assert.equal(accounts(), before + 1);
  const doubled = await owner.link();
  const form = drawSecret();
  const pair = await Promise.all(
    [1, 2].map(() => join(doubled.secret, "ivan", workspacePassword, "", form)),
  );
  const [a, b] = await Promise.all(pair.map(joined));
  assert.deepEqual(a, b);
  assert.equal(accounts(), before + 2);
  // Two links, one name. The one that lost its name is still good.
  const [left, right] = [await owner.link(), await owner.link()];
  assert.deepEqual(
    await outcomes([join(left.secret, "judy"), join(right.secret, "JUDY")]),
    [200, 409],
  );
  const still = [await preview(left.secret), await preview(right.secret)].map((r) => r.status);
  assert.deepEqual(
    still.sort((a, b) => a - b),
    [200, 410],
  );

  /** Let `first` change its row and keep its locks while `second` waits for them. */
  async function inOrder(
    on: string,
    first: () => Promise<Response>,
    second: () => Promise<Response>,
  ) {
    database.sql(`CREATE FUNCTION hold() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN PERFORM pg_sleep(0.8); RETURN NULL; END $$;
      CREATE TRIGGER hold AFTER ${on} FOR EACH ROW EXECUTE FUNCTION hold()`);
    try {
      const started = first();
      for (let i = 0; ; i++) {
        if (database.sql("SELECT 1 FROM pg_stat_activity WHERE wait_event = 'PgSleep'")) break;
        assert(i < 100, "The first change never reached the database");
        await delay(20);
      }
      const waiting = second();
      await waitForLock(database, 1);
      return [await started, await waiting] as const;
    } finally {
      database.sql("DROP FUNCTION hold CASCADE");
    }
  }
  const spending = "UPDATE ON invitations";
  for (const [ending, error] of [
    ["revoke", "invitation_revoked"],
    ["replace", "invitation_replaced"],
  ] as const) {
    const lost = await owner.link();
    const end = (of: typeof lost) => owner[ending](of.invitation);
    const [ended, late] = await inOrder(
      spending,
      () => end(lost),
      () => accept(lost.secret, bea),
    );
    assert(ended.ok);
    await expect(late, 410, refused(error));
    assert.equal(count("bea"), 0);
    const won = await owner.link();
    const [taken, tooLate] = await inOrder(
      spending,
      () => accept(won.secret, bea),
      () => end(won),
    );
    await expect(taken, 200);
    await expect(tooLate, 409, refused("access_changed"));
    assert.equal(count("bea"), 1);
    leave("bea");
  }

  // The inviter is removed while someone accepts.
  await expect(await accept((await owner.link("admin")).secret, operator), 200);
  const theirs = inviter(await operator.enter("North"));
  const orphan = await theirs.link();
  const team = JSON.parse(await expect(await north.list(), 200)) as Parameters<
    Place["change"]
  >[0][];
  const [gone, refusedLate] = await inOrder(
    "DELETE ON memberships",
    () => north.remove(team.find((m) => m.username === "operator")!),
    () => accept(orphan.secret, bea),
  );
  await expect(gone, 204);
  await expect(refusedLate, 410, refused("invitation_revoked"));

  // Time runs out while the acceptance waits behind something else.
  const [dying, other] = [await owner.link(), await owner.link()];
  const [, expired] = await inOrder(
    spending,
    async () => {
      database.sql(
        `ALTER TABLE invitations DISABLE TRIGGER hold;
         UPDATE invitations SET expires_at = clock_timestamp() + interval '500 ms'
         WHERE id = '${dying.invitation.invitation_id}';
         ALTER TABLE invitations ENABLE TRIGGER hold`,
      );
      return owner.revoke(other.invitation);
    },
    () => accept(dying.secret, bea),
  );
  await expect(expired, 410, refused("invitation_expired"));
  assert.equal(count("bea"), 0);
}

/** The instance stops while someone joins. Asking again afterwards finishes it once. */
export async function checkInterruptedInvitations(database: Postgres) {
  const { running, instance_id } = await seedTeam(database, "interrupted");
  const alex = await signIn(running.url, instance_id, "alex");
  const guest = await signIn(running.url, instance_id, "guest");
  const owner = inviter(await alex.enter("North"));
  const [one, two] = [await owner.link(), await owner.link("viewer")];
  const holds = invitee(running.url, instance_id);
  const kate = [two.secret, "kate", workspacePassword, "", drawSecret()] as const;
  database.sql(`CREATE FUNCTION hold() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(2); RETURN NULL; END $$;
    CREATE TRIGGER hold AFTER INSERT ON memberships FOR EACH ROW EXECUTE FUNCTION hold()`);
  const status = (answer: Promise<Response>) =>
    answer.then(
      (r) => r.status,
      () => 0,
    );
  // A new password takes a while on a busy computer, so that one goes first.
  const joining = status(holds.join(...kate));
  await waitForLock(database, 1, "Timeout");
  const cut = [joining, status(holds.accept(one.secret, guest))];
  await waitForLock(database, 1);
  running.kill();
  assert.deepEqual(await Promise.all(cut), [0, 0]);
  database.sql("DROP FUNCTION hold CASCADE");
  const again = await launch(database);
  const { accept, join, preview } = invitee(again.url, instance_id);
  const [guests, kates] = [
    await joined(await accept(one.secret, guest)),
    await joined(await join(...kate)),
  ];
  assert.deepEqual([guests.workspace.role, kates.workspace.role], ["editor", "viewer"]);
  for (const { secret } of [one, two])
    await expect(await preview(secret), 410, refused("invitation_used"));
  // Nobody is without a workspace, and no spent link is without its member.
  assert.equal(
    database.sql(
      `SELECT count(*) FROM accounts a WHERE username = 'kate'
         AND NOT EXISTS (SELECT FROM memberships m WHERE m.account_id = a.id)`,
    ),
    "0",
  );
  assert.equal(database.sql("SELECT count(*) FROM memberships WHERE role = 'viewer'"), "2");
  await again.stop();
}

const uuid = "[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}";

/** Everything a page left where another page, or a later one, can find it. */
function stored(page: Page) {
  return page.evaluate(async () => {
    const databases = await indexedDB.databases();
    const stored: unknown[] = [];
    for (const { name } of databases) {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(name!);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(new Error("Could not read the stored copies"));
      });
      for (const store of Array.from(db.objectStoreNames))
        stored.push(
          await new Promise((resolve) => {
            const all = db.transaction(store).objectStore(store).getAll();
            all.onsuccess = () => resolve(all.result);
          }),
        );
      db.close();
    }
    return JSON.stringify([
      ...[document.title, document.cookie],
      ...[Object.entries(localStorage), Object.entries(sessionStorage), history.state, stored],
    ]);
  });
}

/** One instance with its web client, and people who come to it in browsers of their own. */
export async function visitors(
  database: Postgres,
  browser: Browser,
  name: string,
  hosting?: Hosting,
) {
  const port = await freePort();
  const { running, instance_id } = await seedTeam(database, name, port, hosting);
  return receive(browser, running, instance_id, await webOrigin("127.0.0.1", running.url, port));
}

/** People who come to an instance that runs already, whoever has set it up. */
export function receive(
  browser: Browser,
  running: Awaited<ReturnType<typeof launch>>,
  instance_id: string,
  origin: string,
) {
  const pages: Page[] = [];
  const said: string[] = [];
  const asked: string[] = [];
  async function open(width: number, height: number, colorScheme: "light" | "dark" = "light") {
    const context = await browser.newContext({
      ...{ viewport: { width, height }, isMobile: width < 640, hasTouch: true },
      ...{ reducedMotion: "reduce", colorScheme },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(7000);
    page.on("console", (message) => said.push(message.text()));
    page.on("pageerror", (error) => said.push(String(error)));
    // Everything that a proxy, a log or another site could see of a request.
    page.on("request", (r) => asked.push(r.url(), r.headers().referer ?? ""));
    pages.push(page);
    const button = (label: string | RegExp) =>
      page.getByRole("button", { name: label, exact: typeof label === "string" });
    return {
      ...{ page, context, button },
      says: (text: string | RegExp) => page.getByText(text).first().waitFor(),
      titled: (text: string) => page.getByRole("heading", { name: text, exact: true }).waitFor(),
      /** Look at a whole screen, at the width of a small phone too. */
      async look(shot: string) {
        await fits(page);
        for (const control of await page
          .locator("button:visible, input:visible:not([aria-hidden=true])")
          .all()) {
          const box = await control.boundingBox();
          if (width < 640)
            assert(
              box && box.height >= 44,
              `${shot}: too small is ${await control.evaluate((e) => e.outerHTML)}`,
            );
        }
        await capture(page, shot);
      },
      async signIn(username: string) {
        await page.getByLabel("Username").fill(username);
        await page.getByLabel("Password", { exact: true }).fill(workspacePassword);
        await button("Sign in").tap();
      },
      async settings() {
        if (width < 640) await button("Open navigation").tap();
        await button("Settings").tap();
        await button("Workspace").tap();
        await page.getByRole("heading", { name: "Invitations", exact: true }).waitFor();
      },
    };
  }
  type Visitor = Awaited<ReturnType<typeof open>>;
  return {
    ...{ running, instance_id, origin, open, stored },
    link: (secret: string) => `${origin}/join#${instance_id}.${secret}`,
    /** The secret is gone from the page that used it, and nothing else ever had it. */
    forgets: async (secret: string, ...visitors: Visitor[]) => {
      for (const { page } of visitors) {
        assert(!page.url().includes(secret), "The address has the secret");
        assert(!(await stored(page)).includes(secret), "The page kept the secret in storage");
        const kept = await page.evaluate(() =>
          JSON.stringify([
            document.documentElement.outerHTML,
            Array.from(document.querySelectorAll("input"), (input) => input.value),
          ]),
        );
        assert(!kept.includes(secret), "The page kept the secret");
      }
      for (const text of [...said, ...asked, running.logs()])
        assert(!text.includes(secret), "The secret was sent or logged");
    },
  };
}
const secretIn = (link: string) => link.split(".").at(-1)!;

/** A manager makes, copies, replaces and revokes links, and a newcomer joins with one. */
export async function browserInvitations(database: Postgres, browser: Browser) {
  const { running, instance_id, origin, open, forgets } = await visitors(
    ...([database, browser, "invite"] as const),
  );
  const alexApi = await signIn(running.url, instance_id, "alex");
  const north = await alexApi.enter("North");
  const owner = inviter(north);
  const place = `${origin}/instances/${instance_id}/workspaces/${north.context.workspace_id}`;
  const alex = await open(1200, 860);
  await alex.page.goto(place);
  await alex.signIn("alex");
  await alex.titled("North");
  await alex.settings();
  await alex.says("Nobody is invited yet.");
  assert.equal(await alex.page.getByText(/Only this computer/).count(), 0);
  const invite = alex.button("Invite a teammate");
  await invite.press("Enter");
  const window = alex.page.getByRole("dialog", { name: "Invite a teammate" });
  await window.getByText("You get a link to send them. It works once, for 7 days.").waitFor();
  await window.getByText(/Only this computer can open links to 127\.0\.0\.1/).waitFor();
  const role = window.getByRole("combobox", { name: "Role for the invitation" });
  await role.and(alex.page.locator(":focus")).waitFor();
  assert.equal(await role.innerText(), "Editor");
  await capture(alex.page, "invite-empty");

  // The reply is lost after the link was made. Trying again gives that same link.
  await alex.page.route(
    "**/invitations/create",
    async (route) => {
      assert.equal((await route.fetch()).status(), 200);
      await route.abort();
    },
    { times: 1 },
  );
  await alex.button("Create link").press("Enter");
  await alex.says("Could not confirm the new link. Try again.");
  assert.equal((await owner.all()).invitations.length, 1, "It was not made");
  await alex.button("Create link").press("Enter");
  const field = alex.page.getByRole("textbox", { name: /^Link for/ });
  const link = await field.inputValue();
  assert.match(link, new RegExp(`^${origin}/join#${uuid}\\.[0-9a-f]{32}$`));
  assert.equal((await owner.all()).invitations.length, 1, "A retry made another invitation");
  await alex.button("Copy link").and(alex.page.locator(":focus")).waitFor();
  await capture(alex.page, "invite-link");
  // Copying works with permission and without it.
  await alex.context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  await alex.button("Copy link").press("Enter");
  await alex.says("Copied. Now send it to them.");
  assert.equal(await alex.page.evaluate(() => navigator.clipboard.readText()), link);
  await alex.page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error("Not allowed"));
    document.execCommand = () => false;
  });
  await alex.button("Copy link").press("Enter");
  await alex.says("Your browser didn’t let us copy it.");
  assert.equal(await alex.page.evaluate(() => getSelection()?.toString()), link);

  // A robot that opens the link sees a page without anything about it.
  const robot = await (await fetch(link)).text();
  for (const word of ["North", "alex", secretIn(link)]) assert(!robot.includes(word));

  // A newcomer on a small phone opens it twice, and nothing is used up.
  const erin = await open(320, 640, "dark");
  await erin.page.goto(link);
  await erin.titled("Join North");
  assert.equal(erin.page.url(), origin + "/join");
  await erin.look("join-new-320-dark");
  await erin.page.goto(origin);
  await erin.page.goto(link);
  await erin.titled("Join North");
  assert.equal((await owner.all()).invitations[0]!.state, "pending");
  const username = erin.page.getByLabel("Username");
  const password = erin.page.getByLabel("Password", { exact: true });
  const join = erin.button("Create account and join");
  const email = erin.page.getByLabel("Email address");
  await username.fill("cam");
  await password.fill("short");
  await join.tap();
  await erin.says("Enter a whole address");
  await email.fill("CAM@example.test");
  await join.tap();
  await erin.says("Use 15 to 256 characters, and nothing easy to guess");
  await password.fill(workspacePassword);
  await join.tap();
  await erin.says("Someone here has this username.");
  assert(await username.evaluate((el) => el === document.activeElement));
  await erin.look("join-taken-320-dark");
  await username.fill("erin");
  await join.tap();
  await erin.says("Someone here has this email address.");
  assert(await email.evaluate((el) => el === document.activeElement));
  assert.deepEqual(
    [await username.inputValue(), await password.inputValue()],
    ["erin", workspacePassword],
  );
  await erin.look("join-email-taken-320-dark");
  await email.fill("erin@example.test");
  // The account is made and nobody hears of it. Sending the form again gets in.
  await erin.page.route(
    "**/invitations/join",
    async (route) => {
      const { method, headers, body } = {
        ...{ method: "POST", headers: route.request().headers() },
        body: route.request().postData()!,
      };
      assert.equal((await fetch(route.request().url(), { method, headers, body })).status, 200);
      await route.abort();
    },
    { times: 1 },
  );
  await join.tap();
  await erin.says("Could not confirm that you joined. Try again.");
  await window.getByText("Accepted by erin").waitFor();
  assert.equal(await alex.button("Create link").count(), 0, "The window looks new again");
  await join.tap();
  await erin.titled("North");
  await erin.titled("Welcome to North, erin");
  await capture(erin.page, "joined-320-dark");
  // The Owner saw it happen without doing anything, in both lists.
  assert.equal(await alex.page.getByText(link).count(), 0);
  await capture(alex.page, "invite-accepted");
  await alex.button("Done").press("Enter");
  await window.waitFor({ state: "hidden" });
  await alex.page.getByRole("combobox", { name: "Role of erin" }).waitFor();
  await invite.and(alex.page.locator(":focus")).waitFor();
  await erin.page.goBack().catch(() => {});
  await forgets(secretIn(link), erin, alex);
  await erin.page.goto(place);

  // Replacing and revoking ask first. A link that ends meanwhile is not offered again.
  await invite.tap();
  await alex.button("Create link").tap();
  const first = await field.inputValue();
  await alex.button("Done").tap();
  await window.waitFor({ state: "hidden" });
  assert.equal(await field.count(), 0);
  await alex.button(/^New link for Editor/).tap();
  await alex.page.getByRole("dialog", { name: "Make a new link?" }).waitFor();
  await capture(alex.page, "invite-replace");
  await alex.button("Make new link").tap();
  await alex.page.getByRole("dialog", { name: "Your new link" }).waitFor();
  const second = await field.inputValue();
  assert.notEqual(second, first);
  await alex.button("Copy link").and(alex.page.locator(":focus")).waitFor();
  await alex.button("Done").tap();
  await field.waitFor({ state: "detached" });
  const late = await open(430, 800, "dark");
  await late.page.goto(first);
  await late.titled("This invitation was replaced by a newer one");
  assert(!(await late.page.innerText("body")).includes("North"));
  await late.look("join-replaced-430");
  // The next link is opened in the same tab, which loads no new page.
  await late.page.evaluate((url) => location.assign(url), second);
  await late.titled("Join North");
  assert.equal(late.page.url(), origin + "/join");
  await alex.button(/^Revoke Editor/).tap();
  await alex.page.getByRole("alertdialog", { name: "Revoke this invitation?" }).waitFor();
  await alex.button("Revoke").tap();
  await alex.page.getByRole("alertdialog").waitFor({ state: "hidden" });
  await alex.page
    .getByRole("listitem")
    .getByText(/^Revoked/)
    .waitFor();
  await late.page.getByLabel("Username").fill("frank");
  await late.page.getByLabel("Email address").fill("frank@example.test");
  await late.page.getByLabel("Password", { exact: true }).fill(workspacePassword);
  await late.page.route("**/invitations/preview", (route) => route.abort());
  await late.button("Create account and join").tap();
  // The answer to that is enough, although nothing can be asked after it.
  await late.titled("This invitation was withdrawn");
  await late.look("join-revoked-430-dark");
  assert.equal(database.sql("SELECT count(*) FROM accounts WHERE username = 'frank'"), "0");

  // Another manager does it while the link is on screen, and while someone is asked.
  const heading = alex.page
    .getByRole("heading", { name: "Invitations" })
    .and(alex.page.locator(":focus"));
  const newest = async () => (await owner.all()).invitations[0]!;
  await invite.tap();
  await alex.button("Create link").tap();
  await alex.button("Copy link").and(alex.page.locator(":focus")).waitFor();
  await expect(await owner.replace(await newest()), 200);
  await window.getByText("Replaced by a newer invitation").waitFor();
  assert.equal(await alex.button("Copy link").count(), 0);
  await alex.button("Done").and(alex.page.locator(":focus")).press("Enter");
  await window.waitFor({ state: "hidden" });
  for (const [role, button, title, said, end] of [
    [
      "alertdialog",
      /^Revoke Editor/,
      "There is nothing left to revoke",
      "Replaced by a newer invitation.",
      "replace",
    ],
    [
      "dialog",
      /^New link for Editor/,
      "You can’t make a new link from this one",
      "Revoked.",
      "revoke",
    ],
  ] as const) {
    await alex.button(button).first().press("Enter");
    await alex.page.getByRole(role).last().getByRole("button", { name: "Cancel" }).waitFor();
    assert((await owner[end](await newest())).ok);
    const over = alex.page.getByRole(role, { name: title });
    await over.getByText(said).waitFor();
    assert.deepEqual(await over.getByRole("button").allInnerTexts(), ["Close"]);
    await alex.button("Close").and(alex.page.locator(":focus")).waitFor();
    await capture(alex.page, `invite-over-${end}`);
    await alex.page.keyboard.press("Enter");
    await over.waitFor({ state: "hidden" });
    await heading.waitFor();
  }
  // Nobody hears that it was revoked. The list does, so there is nothing to try again.
  await invite.tap();
  await alex.button("Create link").tap();
  await alex.button("Done").tap();
  await alex.page.route(
    "**/invitations/revoke",
    async (route) => {
      assert.equal((await route.fetch()).status(), 204);
      await route.abort();
    },
    { times: 1 },
  );
  await alex.button(/^Revoke Editor/).tap();
  await alex.button("Revoke").tap();
  await alex.page.getByRole("alertdialog").getByText("Revoked.").waitFor();
  await alex.button("Close").tap();
  assert.equal(await alex.page.getByText(/Try again/).count(), 0);

  // An Admin on a phone sees an invitation to become Admin, and cannot touch it.
  await owner.link("admin");
  await owner.link("viewer");
  const dev = await open(320, 640);
  await dev.page.goto(place);
  await dev.signIn("dev");
  await dev.titled("North");
  await dev.settings();
  await dev.button(/^Revoke Viewer/).waitFor();
  assert.equal(await dev.button(/^(Revoke|New link for) Admin/).count(), 0);
  await dev.button("Invite a teammate").tap();
  await dev.page.getByRole("combobox", { name: "Role for the invitation" }).tap();
  await dev.page.getByRole("option", { name: "Viewer" }).waitFor();
  assert.deepEqual(await dev.page.getByRole("option").allInnerTexts(), ["Editor", "Viewer"]);
  await dev.page.keyboard.press("Escape");
  await dev.page.getByRole("option").first().waitFor({ state: "hidden" });
  await dev.look("invite-window-320");
  await dev.button("Cancel").tap();
  await dev.page.getByRole("heading", { name: "Invitations" }).scrollIntoViewIfNeeded();
  await fits(dev.page);
  await capture(dev.page, "invite-admin-320");

  // An Admin becomes an Editor. The Owner sees what that ends, as soon as other changes.
  const devNorth = await (await signIn(running.url, instance_id, "dev")).enter("North");
  await inviter(devNorth).link("editor");
  const theirs = alex.page.getByRole("listitem").filter({ hasText: "invited by dev" });
  await theirs.getByText(/^Works until/).waitFor();
  const members = JSON.parse(await expect(await north.list(), 200)) as Parameters<
    Place["change"]
  >[0][];
  await expect(
    await north.change(
      members.find((m) => m.username === "dev")!,
      "editor",
    ),
    204,
  );
  await theirs.getByText("Doesn’t work, because dev can’t invite").waitFor({ timeout: 4000 });
  const demoted = alex.page.getByRole("combobox", { name: "Role of dev" });
  await demoted.filter({ hasText: "Editor" }).waitFor({ timeout: 4000 });
  // An invitation runs out, and nothing else happens. The page says so.
  const viewer = alex.page.getByRole("listitem").filter({ hasText: "Viewer" });
  database.sql(`UPDATE invitations SET expires_at = now() + interval '1 second'
    WHERE role = 'viewer' AND ended IS NULL`);
  await viewer.getByText("Expired").waitFor({ timeout: 12_000 });
  await alex.page.getByRole("list", { name: "Invitations" }).scrollIntoViewIfNeeded();
  await capture(alex.page, "invite-states");
}

/** People who have an account already, and links that do not work. */
export async function browserJoining(database: Postgres, browser: Browser) {
  const { running, instance_id, origin, open, link, forgets } = await visitors(
    ...([database, browser, "joining"] as const),
  );
  const alexApi = await signIn(running.url, instance_id, "alex");
  const owner = inviter(await alexApi.enter("North"));
  const { secret } = await owner.link("viewer");

  // Without a workspace, someone pastes the link. A wrong one stays where it is.
  const guest = await open(430, 800);
  await guest.page.goto(origin);
  await guest.signIn("guest");
  await guest.says("No workspaces yet");
  await guest.look("no-workspace-430");
  await guest.button("Join a workspace").tap();
  const paste = guest.page.getByLabel("Invitation link");
  await paste.fill("https://example.com/join");
  await guest.button("Continue").tap();
  await guest.says("This isn’t a whole invitation link.");
  await guest.look("join-paste-430");
  await paste.fill(link(secret).replace(instance_id, crypto.randomUUID()));
  await guest.button("Continue").tap();
  await guest.titled("This invitation is for another Snowblocks");
  await guest.look("join-elsewhere-430");
  // Whatever the page knows about a link, someone can take another one, or leave it behind.
  const leave = guest.page.getByRole("link", { name: "Back to Snowblocks" });
  const elsewhere = async () => {
    await guest.says("Signed in as guest");
    await guest.button("Use another account").waitFor();
    await guest.button("Use another link").tap();
    await paste.and(guest.page.locator(":focus")).waitFor();
    assert.equal(await guest.button("Use another link").count(), 0);
  };
  const backToPaste = async () => {
    await leave.tap();
    await guest.button("Join a workspace").tap();
    await paste.waitFor();
  };
  await elsewhere();
  // Only the link counts in what they paste, also when a line break before a name got lost.
  for (const text of [
    `Hi, here is your link: ${link(secret)} See you there!`,
    ...[
      `${link(secret)}.`,
      `(<${link(secret)}>)`,
      `${link(secret)}Bea`,
      link(secret).toUpperCase(),
    ],
  ]) {
    await paste.fill(text.replace("/JOIN#", "/join#"));
    await guest.button("Continue").tap();
    await guest.titled("Join North");
    await backToPaste();
  }
  // Leaving forgets it, by the link here and with the button of the browser.
  for (const back of [() => leave.tap(), () => guest.page.goBack()]) {
    await paste.fill(link(secret));
    await guest.button("Continue").tap();
    await guest.titled("Join North");
    await back();
    await guest.button("Join a workspace").tap();
    await guest.titled("Join a workspace");
    await paste.waitFor();
  }
  // A browser may keep the page of someone who goes to another site, and show it again.
  await paste.fill(link(secret));
  await guest.button("Continue").tap();
  await guest.titled("Join North");
  await guest.page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));
  await guest.titled("Join a workspace");
  // Nor does anyone have to stay with one that cannot be checked or does not work.
  await guest.page.route("**/invitations/preview", (route) => route.abort());
  await paste.fill(link(secret));
  await guest.button("Continue").tap();
  await guest.titled("Could not check the invitation");
  await guest.look("join-unchecked-430");
  await elsewhere();
  await guest.page.unroute("**/invitations/preview");
  await paste.fill(link(drawSecret()));
  await guest.button("Continue").tap();
  await guest.titled("This invitation link isn’t valid");
  await elsewhere();
  await paste.fill(link(secret));
  await guest.button("Continue").tap();
  await guest.titled("Join North");
  await guest.says("Signed in as guest");
  await guest.look("join-signed-in-430");

  // It is the wrong account. Signing out and in again comes back to the same invitation.
  await guest.button("Use another account").tap();
  await guest.titled("Create your account");
  await guest.button("I already have an account").tap();
  // The answer to signing in is lost. What it says to do is there to do.
  await guest.page.route(
    "**/sign-in",
    async (route) => {
      await route.abort();
    },
    { times: 1 },
  );
  await guest.signIn("bea");
  await guest.says("Could not confirm that you signed in. Try again.");
  await guest.button("Sign in").tap();
  await guest.button("Join as bea").waitFor();
  assert.equal(guest.page.url(), origin + "/join");
  assert.deepEqual(
    (await owner.all()).invitations.map((i) => i.state),
    ["pending"],
  );

  // Bea has South open elsewhere, which hears of the new workspace by itself.
  const south = await guest.context.newPage();
  await south.goto(origin);
  await south.getByRole("heading", { name: "South", exact: true }).waitFor();
  await south.getByRole("button", { name: /Switch workspace/ }).tap();
  await south.getByRole("menuitem", { name: /Join a workspace/ }).waitFor();
  assert.equal(await south.getByRole("menuitem", { name: /North/ }).count(), 0);
  // The instance stops after it let her in and before she hears of it.
  await guest.page.route(
    "**/invitations/accept",
    async (route) => {
      assert.equal((await route.fetch()).status(), 200);
      await route.abort();
    },
    { times: 1 },
  );
  await guest.button("Join as bea").tap();
  await guest.says("Could not confirm that you joined. Try again.");
  await south.getByRole("menuitem", { name: /North.*Viewer/i }).waitFor({ timeout: 4000 });
  await capture(south, "switcher-joined");
  await guest.look("join-unconfirmed-430");
  await running.stop();
  await guest.button("Join as bea").tap();
  await guest.button("Join as bea").and(guest.page.locator(":not([aria-disabled=true])")).waitFor();
  await guest.says("Could not confirm that you joined. Try again.");
  const again = await launch(database, running.port, undefined, Number(new URL(origin).port));
  await guest.button("Join as bea").tap();
  await guest.titled("North");
  await forgets(secret, guest);
  await guest.page.goto(link(secret));
  await guest.titled("You’re already in North");
  await guest.look("join-member-430");
  // The link is still good for the other account, which can take it from here.
  const spare = await owner.link();
  await guest.page.goto(link(spare.secret));
  await guest.titled("You’re already in North");
  await guest.says("Signed in as bea");
  await guest.button("Use another account").tap();
  await guest.titled("Create your account");
  await guest.button("I already have an account").tap();
  await guest.signIn("guest");
  await guest.button("Join as guest").waitFor();
  // It is withdrawn meanwhile. That answer is shown, although no other one comes.
  await guest.page.route("**/invitations/preview", (route) => route.abort());
  await expect(await owner.revoke(spare.invitation), 204);
  await guest.button("Join as guest").tap();
  await guest.titled("This invitation was withdrawn");
  await guest.page.unroute("**/invitations/preview");
  await guest.page.goto(link(secret));
  await guest.titled("This invitation was already used");
  await guest.says("If that was you with another account, use that one.");
  await guest.look("join-used-430");
  await guest.button("Use another account").tap();
  await guest.signIn("bea");
  await guest.titled("You’re already in North");
  await guest.button("Open North").tap();
  await guest.titled("North");

  // Everyone else hears that it was used, on a desktop in both themes.
  const other = await open(1200, 768);
  await other.page.goto(link(secret));
  await other.titled("This invitation was already used");
  await other.look("join-used");
  await other.page.emulateMedia({ colorScheme: "dark" });
  await capture(other.page, "join-used-dark");
  await other.page.goto(link(drawSecret()));
  await other.titled("This invitation link isn’t valid");
  await other.page.goto(origin + "/join#" + instance_id);
  await other.says("That invitation link is incomplete.");
  const expired = await owner.link();
  database.sql("UPDATE invitations SET expires_at = now() WHERE ended IS NULL");
  await other.page.goto(link(expired.secret));
  await other.titled("This invitation has expired");
  const last = await owner.link("admin");
  await other.page.route("**/invitations/preview", (route) => route.abort(), { times: 1 });
  await other.page.goto(link(last.secret));
  await other.titled("Could not check the invitation");
  await other.button("Retry").press("Enter");
  await other.titled("Join North");
  await capture(other.page, "join-new-dark");

  // Search offers it too, and only the keyboard is needed.
  await south.close();
  await guest.page.keyboard.press("Control+k");
  await guest.page.getByRole("combobox").fill("invitation");
  await guest.page.getByRole("option", { name: "Join a workspace" }).waitFor();
  await delay(100);
  await guest.page.keyboard.press("Enter");
  await guest.page.getByLabel("Invitation link").and(guest.page.locator(":focus")).waitFor();
  await again.stop();
}

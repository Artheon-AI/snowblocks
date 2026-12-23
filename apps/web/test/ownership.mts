import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import type { Browser, Page, Route } from "playwright";

import { add, crm } from "./blocks.mts";
import { inviter, invitee, visitors, type Person, type Place } from "./invitations.mts";
import { promptly, stillWaiting } from "./live.mts";
import { deviceOf } from "./device.mts";
import { launch, post, workspacePassword } from "./support.mts";
import { expect, seedTeam, signIn, waitForLock } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

type Member = Parameters<Place["change"]>[0];
const refused = (error: string) => ({ error });
const forbidden = refused("forbidden");
const changed = refused("access_changed");
const stays = refused("owner_must_transfer");
const operation = (): string => crypto.randomUUID();

/** What someone can do with their own membership, or with the whole workspace. */
export function holder(place: Place) {
  const { context: workspace } = place;
  return {
    ...place,
    /** `target` is the member as this person last saw them. */
    transfer: (target: Pick<Member, "membership_id" | "role">, id = operation()) =>
      place.send("transfer", {
        ...{ workspace, operation_id: id },
        ...{ membership_id: target.membership_id, from: target.role },
      }),
    leave: (id = operation()) => place.send("leave", { workspace, operation_id: id }),
    erase: (id = operation()) => place.send("delete", { workspace, operation_id: id }),
  };
}

/** Who is in a workspace, as the database says and not the instance. */
const rolesIn = (database: Postgres, id: string) =>
  database.sql(`SELECT string_agg(a.username || ':' || m.role, ' ' ORDER BY a.username)
    FROM memberships m JOIN accounts a ON a.id = m.account_id WHERE m.workspace_id = '${id}'`);
const everything = (database: Postgres, id: string) =>
  database.sql(`SELECT (SELECT count(*) FROM workspaces WHERE id = '${id}'),
    (SELECT count(*) FROM memberships WHERE workspace_id = '${id}'),
    (SELECT count(*) FROM blocks WHERE workspace_id = '${id}'),
    (SELECT count(*) FROM changes WHERE workspace_id = '${id}'),
    (SELECT count(*) FROM invitations WHERE workspace_id = '${id}'),
    (SELECT count(*) FROM invitation_emails WHERE workspace_id = '${id}'),
    (SELECT count(*) FROM layouts l WHERE NOT EXISTS
      (SELECT FROM memberships m WHERE m.id = l.membership_id))`);

/** A business of its own for one check: Alex owns it, Dev is an Admin and Cam an Editor. */
async function business(
  database: Postgres,
  { alex, dev, cam }: Record<"alex" | "dev" | "cam", Person>,
  name: string,
) {
  database.sql(`WITH w AS (INSERT INTO workspaces (name, created_by, creation_id, first_setup)
      SELECT '${name}', id, gen_random_uuid(), false FROM accounts WHERE username = 'alex'
      RETURNING id)
    INSERT INTO memberships (workspace_id, account_id, role)
    SELECT w.id, a.id, t.role FROM w, accounts a
    JOIN (VALUES ('alex','owner'), ('dev','admin'), ('cam','editor')) t(person, role)
      ON t.person = a.username`);
  const [owner, admin, editor] = await Promise.all(
    [alex, dev, cam].map(async (person) => holder(await person.enter(name))),
  );
  const { workspace } = owner!;
  return {
    ...{ owner: owner!, admin: admin!, editor: editor!, id: workspace.workspace_id },
    dev: admin!.workspace,
    cam: editor!.workspace,
  };
}
type Business = Awaited<ReturnType<typeof business>>;

const holds = (on: string) => `CREATE FUNCTION hold() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN PERFORM pg_sleep(0.4); RETURN NULL; END $$;
  CREATE TRIGGER hold AFTER ${on} FOR EACH ROW EXECUTE FUNCTION hold()`;
async function held(database: Postgres) {
  for (let i = 0; ; i++) {
    if (database.sql("SELECT 1 FROM pg_stat_activity WHERE wait_event = 'PgSleep' LIMIT 1")) return;
    assert(i < 100, "The first change never reached the database");
    await delay(20);
  }
}

/** Who may do what, what a repeated request does, and who wins when two come at once. */
export async function checkOwnership(database: Postgres) {
  const { running, instance_id } = await seedTeam(database, "ownership");
  const { url } = running;
  const person = (username: string) => signIn(url, instance_id, username);
  const people = { alex: await person("alex"), dev: await person("dev"), cam: await person("cam") };
  const { alex, cam } = people;
  const [guest, operator] = [await person("guest"), await person("operator")];
  const holdsLink = invitee(url, instance_id);
  let made = 0;
  const start = () => business(database, people, `Shop ${String(++made)}`);
  const roles = ({ id }: Business) => rolesIn(database, id);
  const begun = "alex:owner cam:editor dev:admin";

  // Nobody but the Owner hands over or deletes, and the Owner cannot leave.
  const north = await start();
  for (const place of [north.admin, north.editor]) {
    for (const target of [north.dev, north.cam, north.owner.workspace])
      await expect(await place.transfer(target), 403, forbidden);
    await expect(await place.erase(), 403, forbidden);
  }
  await expect(await north.owner.leave(), 409, stays);
  // Nor does an instance administrator without a membership, or anyone who names it.
  for (const outsider of [operator, guest])
    for (const membership_id of [north.owner.context.membership_id, operation()]) {
      const workspace = { ...north.owner.context, actor: outsider.actor, membership_id };
      const body = { workspace, operation_id: operation() };
      for (const [name, more] of [
        ["transfer", { membership_id: north.dev.membership_id, from: "admin" }],
        ["leave", {}],
        ["delete", {}],
      ] as const) {
        const at = `workspaces/${north.id}/${name}`;
        await expect(await post(url, at, { ...body, ...more }, outsider.cookie), 403, forbidden);
        await expect(await post(url, at, { ...body, ...more }), 401, refused("unauthorized"));
        // A workspace that never existed is refused in the same way.
        const nowhere = operation();
        await expect(
          await post(
            url,
            `workspaces/${nowhere}/${name}`,
            { ...body, ...more, workspace: { ...workspace, workspace_id: nowhere } },
            outsider.cookie,
          ),
          ...([403, forbidden] as const),
        );
      }
    }
  // A request for another place, from another site or without a usable ID does nothing.
  const south = await alex.enter("South");
  for (const name of ["leave", "delete", "transfer"]) {
    const more = name === "transfer" ? { membership_id: "x", from: "admin" } : {};
    const { context } = north.owner;
    const body = { workspace: context, operation_id: operation(), ...more };
    await expect(await north.owner.send(name, { ...body, workspace: south.context }), 400);
    await expect(await north.owner.send(name, { ...body, operation_id: "?" }), 400);
    const at = `workspaces/${north.id}/${name}`;
    await expect(await post(url, at, body, alex.cookie, "https://wrong.example"), 400);
  }
  // Nobody becomes the Owner who is not a member now, or not the one that was shown.
  const beaSouth = database.sql(`SELECT m.id FROM memberships m JOIN accounts a
    ON a.id = m.account_id WHERE a.username = 'bea'`);
  for (const [membership_id, role] of [
    [beaSouth, "viewer"],
    [operation(), "admin"],
    [north.dev.membership_id, "editor"],
    [north.owner.context.membership_id, "owner"],
  ] as const)
    await expect(await north.owner.transfer({ membership_id, role }), 409, changed);
  assert.equal(roles(north), begun);
  // The database holds the rule by itself, also against whoever writes to it directly. Its
  // own log then names the workspace, so this is one that nothing looks for there.
  const bare = await start();
  for (const statement of [
    `UPDATE memberships SET role = 'admin' WHERE workspace_id = '${bare.id}'`,
    `UPDATE memberships SET role = 'owner' WHERE workspace_id = '${bare.id}'`,
    `DELETE FROM memberships WHERE workspace_id = '${bare.id}' AND role = 'owner'`,
  ])
    assert.throws(() => database.sql(statement), /failed/);
  assert.equal(roles(bare), begun);

  // One transfer changes both roles. Its repetition finds it done, whoever asks again.
  const links = inviter(north.owner);
  const [forAdmin, forEditor] = [await links.link("admin"), await links.link("editor")];
  const id = operation();
  await (await north.owner.transfer(north.dev, id)).body?.cancel();
  for (let i = 0; i < 2; i++) await expect(await north.owner.transfer(north.dev, id), 204, null);
  assert.equal(roles(north), "alex:admin cam:editor dev:owner");
  assert.equal(((await (await north.owner.open()).json()) as Member).role, "admin");
  await expect(await north.owner.transfer(north.cam, id), 409, refused("operation_reused"));
  await expect(await north.owner.transfer(north.cam), 403, forbidden);
  await expect(await north.owner.erase(), 403, forbidden);
  await expect(await north.owner.leave(id), 409, refused("operation_reused"));
  // Someone else's operation says nothing to them, and theirs has nothing to do with it.
  await expect(await north.editor.transfer(north.dev, id), 403, forbidden);
  // What only an Owner can offer waits for the new one. The rest goes on.
  assert.equal((await holdsLink.preview(forAdmin.secret)).status, 410);
  assert.equal((await holdsLink.preview(forEditor.secret)).status, 200);
  await expect(await inviter(north.admin).replace(forAdmin.invitation), 200);

  // Now the former Owner may leave, with their rail, and only that workspace.
  const place = north.owner;
  await expect(await add(north.admin, crm), 200);
  await expect(
    await place.send("layout", {
      ...{ workspace: place.context, operation_id: operation(), version: 0 },
      layout: { entries: [], changed: {} },
    }),
    200,
  );
  assert.equal(database.sql("SELECT count(*) FROM layouts"), "1");
  const left = operation();
  await expect(await place.leave(left), 204, null);
  assert.equal(database.sql("SELECT count(*) FROM layouts"), "0");
  assert.equal(roles(north), "cam:editor dev:owner");
  await expect(await place.open(), 403, forbidden);
  assert.equal((await holdsLink.preview(forEditor.secret)).status, 410);
  assert((await alex.directory()).workspaces.some((w) => w.name === "South"));
  // Repeating it is no error, and does not end a stay that began later.
  await expect(await place.leave(left), 204, null);
  const back = await inviter(north.admin).link("viewer");
  await expect(await holdsLink.accept(back.secret, alex), 200);
  await expect(await place.leave(left), 204, null);
  await expect(await place.leave(), 403, forbidden);
  assert.equal(roles(north), "alex:viewer cam:editor dev:owner");

  // Deleting takes everything that belongs to it and nothing else.
  await expect(await holdsLink.accept((await inviter(north.admin).link()).secret, guest), 200);
  await expect(await inviter(north.admin).invite("editor"), 200);
  const others = () =>
    database.sql(`SELECT (SELECT count(*) FROM accounts), (SELECT count(*) FROM sessions),
      (SELECT string_agg(w.id::text || w.sync_position, ' ' ORDER BY w.id) FROM workspaces w
        WHERE w.id <> '${north.id}'),
      (SELECT string_agg(m.id::text || m.role, ' ' ORDER BY m.id) FROM memberships m
        WHERE m.workspace_id <> '${north.id}')`);
  const before = others();
  const erased = operation();
  await expect(await north.admin.erase(erased), 204, null);
  assert.equal(everything(database, north.id), "0|0|0|0|0|0|0");
  assert.equal(others(), before);
  await expect(await north.admin.erase(erased), 204, null);
  await expect(await north.admin.erase(), 403, forbidden);
  // Someone who left before it was deleted hears the same as before.
  await expect(await place.leave(left), 204, null);
  // A link to it fails like one to a workspace that never existed.
  const nowhere = {
    ...north.editor.context,
    workspace_id: operation(),
    membership_id: operation(),
  };
  for (const name of ["open", "members", "invitations"]) {
    const gone = await north.editor.send(name, north.editor.context);
    const never = await post(
      url,
      `workspaces/${nowhere.workspace_id}/${name}`,
      nowhere,
      cam.cookie,
    );
    assert.equal(await gone.text(), await never.text());
    assert.equal(gone.status, never.status);
  }
  await expect(await holdsLink.preview(back.secret), 404, refused("invitation_unknown"));

  /** Let `first` change something and keep its locks while `second` waits for them. */
  async function inOrder(
    on: string,
    first: () => Promise<Response>,
    second: () => Promise<Response>,
  ) {
    database.sql(holds(on));
    try {
      const started = first();
      await held(database);
      const waiting = second();
      await waitForLock(database, 1);
      return [(await started).status, (await waiting).status];
    } finally {
      database.sql("DROP FUNCTION hold CASCADE");
    }
  }
  const updating = "UPDATE ON memberships";
  const removing = "DELETE ON memberships";
  const handed = "alex:admin cam:editor dev:owner";
  const asked = (member: Business["dev"]): Member => member as unknown as Member;
  type Act = (b: Business) => Promise<Response>;
  const toDev: Act = (b) => b.owner.transfer(b.dev);
  const toCam: Act = (b) => b.owner.transfer(b.cam);
  const devLeaves: Act = (b) => b.admin.leave();
  const alexLeaves: Act = (b) => b.owner.leave();
  const alexDeletes: Act = (b) => b.owner.erase();
  const devDeletes: Act = (b) => b.admin.erase();
  const alexRemovesDev: Act = (b) => b.owner.remove(asked(b.dev));
  const devRemovesCam: Act = (b) => b.admin.remove(asked(b.cam));
  const alexDemotesDev: Act = (b) => b.owner.change(asked(b.dev), "viewer");
  /** What came first, what waited for it, both answers and who is there afterwards. */
  const races: [string, Act, Act, [number, number], string][] = [
    [updating, toDev, toCam, [204, 403], handed],
    [updating, toCam, toDev, [204, 403], "alex:admin cam:owner dev:admin"],
    [updating, toDev, devLeaves, [204, 409], handed],
    [removing, devLeaves, toDev, [204, 409], "alex:owner cam:editor"],
    [updating, toDev, alexRemovesDev, [204, 403], handed],
    [removing, alexRemovesDev, toDev, [204, 409], "alex:owner cam:editor"],
    [updating, toDev, alexDemotesDev, [204, 403], handed],
    [updating, alexDemotesDev, toDev, [204, 409], "alex:owner cam:editor dev:viewer"],
    // An Admin saw Cam as an Editor. By now Cam is the Owner.
    [updating, toCam, devRemovesCam, [204, 403], "alex:admin cam:owner dev:admin"],
    [removing, devRemovesCam, toCam, [204, 409], "alex:owner dev:admin"],
    // The Owner leaves right behind the transfer, or a moment too early.
    [updating, toDev, alexLeaves, [204, 204], "cam:editor dev:owner"],
    [updating, toDev, alexDeletes, [204, 403], handed],
    [removing, alexDeletes, toDev, [204, 403], ""],
    // The new Owner may delete it at once.
    [updating, toDev, devDeletes, [204, 204], ""],
    [removing, devLeaves, alexRemovesDev, [204, 409], "alex:owner cam:editor"],
    [removing, alexRemovesDev, devLeaves, [204, 403], "alex:owner cam:editor"],
    [removing, devLeaves, alexDeletes, [204, 204], ""],
    [removing, alexDeletes, devLeaves, [204, 403], ""],
    [removing, alexDeletes, alexDeletes, [204, 403], ""],
    [removing, alexDeletes, (b) => add(b.admin, crm), [204, 403], ""],
    [removing, alexDeletes, (b) => inviter(b.admin).invite("editor"), [204, 403], ""],
    [removing, devLeaves, (b) => add(b.admin, crm), [204, 403], "alex:owner cam:editor"],
  ];
  for (const [index, [on, first, second, answers, after]] of races.entries()) {
    const at = await start();
    const result = await inOrder(
      on,
      () => first(at),
      () => second(at),
    );
    assert.deepEqual(result, answers, `Race ${String(index)}`);
    assert.equal(roles(at), after, `Race ${String(index)}`);
  }
  // Whoever signed out while their request waited for its turn is not here any more.
  const waited = await start();
  const spare = await person("dev");
  const elsewhere = holder(await spare.enter(waited.owner.workspace.name));
  const signedOut = await inOrder(
    updating,
    () => waited.owner.transfer(waited.cam),
    async () => {
      const leaving = elsewhere.leave();
      await waitForLock(database, 1);
      database.sql(`DELETE FROM sessions WHERE id = (SELECT s.id FROM sessions s
        JOIN accounts a ON a.id = s.account_id WHERE a.username = 'dev'
        ORDER BY s.created_at DESC LIMIT 1)`);
      return leaving;
    },
  );
  assert.deepEqual(signedOut, [204, 401]);
  assert.equal(roles(waited), "alex:admin cam:owner dev:admin");
  // While a transfer is on its way everybody still reads one Owner, and then the other.
  const watched = await start();
  database.sql(holds(updating));
  const slow = watched.owner.transfer(watched.dev);
  await held(database);
  assert.equal(roles(watched), begun);
  await expect(await slow, 204);
  database.sql("DROP FUNCTION hold CASCADE");
  assert.equal(roles(watched), handed);
  // The same request twice at once is done once, and nobody hears of an error.
  for (const act of ["transfer", "leave", "erase"] as const) {
    const at = await start();
    const same = operation();
    const send = () =>
      act === "transfer"
        ? at.owner.transfer(at.dev, same)
        : (act === "leave" ? at.admin : at.owner)[act](same);
    assert.deepEqual(
      await inOrder(act === "transfer" ? updating : removing, send, send),
      [204, 204],
    );
  }
  // Someone accepts an invitation while the workspace goes.
  const going = await start();
  const { secret } = await inviter(going.owner).link();
  assert.deepEqual(
    await inOrder(
      removing,
      () => going.owner.erase(),
      () => holdsLink.accept(secret, guest),
    ),
    [204, 404],
  );
  // Everything at once, in whatever order it comes.
  for (let round = 0; round < 8; round++) {
    const at = await start();
    const acts = [
      toDev,
      toCam,
      devLeaves,
      alexRemovesDev,
      devRemovesCam,
      alexDemotesDev,
      alexLeaves,
    ];
    if (round % 2) acts.push(alexDeletes, devDeletes);
    const answers = await Promise.all(
      acts.toSorted(() => Math.random() - 0.5).map((act) => act(at)),
    );
    assert(answers.every(({ status }) => [204, 403, 409].includes(status)));
    const owners = Number(
      database.sql(`SELECT count(*) FROM memberships
        WHERE workspace_id = '${at.id}' AND role = 'owner'`),
    );
    assert.equal(owners, roles(at) ? 1 : 0);
    assert(roles(at) || everything(database, at.id) === "0|0|0|0|0|0|0");
  }

  // An instance without any workspace begins again like a new one, for its administrator.
  database.sql("DELETE FROM workspaces");
  const again = (first_setup: boolean) =>
    post(
      url,
      "workspaces/create",
      { actor: alex.actor, name: "Again", creation_id: operation(), first_setup },
      alex.cookie,
    );
  // A page that was open since before does not know that there is none left.
  await expect(await again(false), 200);
  await expect(await again(true), 409, changed);
  await running.stop();
  const logs = running.logs() + readFileSync(path.join(database.socket, "data/server.log"), "utf8");
  const secrets = { workspacePassword, workspace: north.id, id, name: "Shop 1" };
  for (const [what, value] of Object.entries({ ...secrets, member: north.dev.membership_id }))
    assert(!logs.includes(value), `Private data in diagnostics: ${what}`);
}

/** The instance stops halfway, and a copy from before comes back. */
export async function checkInterruptedOwnership(database: Postgres) {
  const { running, instance_id } = await seedTeam(database, "ownership-stops");
  let server = running;
  const { port } = running;
  const person = (username: string) => signIn(server.url, instance_id, username);
  const people = { alex: await person("alex"), dev: await person("dev"), cam: await person("cam") };
  for (const [name, on, act, after] of [
    ["One", "UPDATE", (b, id) => b.owner.transfer(b.dev, id), "alex:admin cam:editor dev:owner"],
    ["Two", "DELETE", (b, id) => b.admin.leave(id), "alex:owner cam:editor"],
    ["Three", "DELETE", (b, id) => b.owner.erase(id), ""],
  ] as [string, string, (b: Business, id: string) => Promise<Response>, string][]) {
    const at = await business(database, people, name);
    const id = operation();
    const before = rolesIn(database, at.id);
    // It stops before anything was saved, and nothing is half done.
    database.sql(holds(`${on} ON memberships`));
    const cut = act(at, id).catch(() => undefined);
    await held(database);
    server.kill();
    assert.equal(await cut, undefined);
    // PostgreSQL may still finish what it was told, as after any lost reply.
    await delay(1500);
    database.sql("DROP FUNCTION hold CASCADE");
    assert([before, after].includes(rolesIn(database, at.id)), "Half of it was saved");
    server = await launch(database, port);
    for (let i = 0; i < 2; i++) await expect(await act(at, id), 204);
    assert.equal(rolesIn(database, at.id), after);
  }

  // A copy knows neither a transfer nor a deletion that came after it.
  const [kept, gone] = [
    await business(database, people, "Kept"),
    await business(database, people, "Gone"),
  ];
  await server.stop();
  database.backUp();
  server = await launch(database, port);
  await expect(await kept.owner.transfer(kept.dev), 204);
  await expect(await kept.owner.leave(), 204);
  const id = operation();
  await expect(await gone.owner.erase(id), 204);
  await server.stop();
  database.restore();
  const guide = readFileSync("docs/restore.md", "utf8");
  const [clean, , look, transfer] = Array.from(
    guide.matchAll(/```sql\n([^`]+)```/g),
    (match) => match[1]!,
  );
  database.sql(clean!);
  const listed = database.sql(look!).split("\n");
  for (const { id, owner } of [kept, gone])
    assert.deepEqual(
      listed.filter((row) => row.includes(id)).map((row) => row.split("|").slice(-2).join(":")),
      ["alex:owner", "cam:editor", "dev:admin"],
      `Not everyone in ${owner.workspace.name} is listed`,
    );
  server = await launch(database, port);
  // Whatever someone repeats from before the restore, they have to sign in for it again.
  await expect(await gone.owner.erase(id), 401);
  assert.equal(rolesIn(database, kept.id), "alex:owner cam:editor dev:admin");
  database.sql(transfer!.replaceAll("WORKSPACE_ID", kept.id).replace("NEW_OWNER", "dev"));
  assert.equal(rolesIn(database, kept.id), "alex:admin cam:editor dev:owner");
  await server.stop();
}

/** Who hears that someone left or that a workspace is gone, and how fast. */
export async function checkLiveEndings(database: Postgres) {
  const { running, instance_id } = await seedTeam(database, "endings");
  const person = (username: string) => signIn(running.url, instance_id, username);
  const people = { alex: await person("alex"), dev: await person("dev"), cam: await person("cam") };
  const { alex, dev, cam } = people;
  const bea = await person("bea");
  const shop = await business(database, people, "Shop");
  /** Follow a workspace like an open page, from what it was told last. */
  async function watch(place: Place) {
    const ask = async (wait: boolean, people?: string) =>
      place.send("blocks/changes", { workspace: place.context, after: 0, wait, people });
    let known = JSON.parse(await expect(await ask(false), 200)) as { people: string };
    return {
      place,
      /** Resolves with the status of the next answer. The page then knows what it said. */
      next: async () => {
        const answer = await ask(true, known.people);
        if (answer.ok) known = (await answer.json()) as typeof known;
        return answer.status;
      },
    };
  }
  type Watch = Awaited<ReturnType<typeof watch>>;
  /** `hearing` are answered at once with these statuses, and `quiet` not at all. */
  async function told(
    what: string,
    act: () => Promise<Response>,
    hearing: [Watch, number][],
    quiet: Watch[],
  ) {
    const answers = hearing.map(([page]) => page.next());
    const silent = quiet.map((page) => page.next());
    await delay(150);
    const acted = act();
    await promptly(Promise.all(answers), what);
    assert.deepEqual(
      await Promise.all(answers),
      hearing.map(([, status]) => status),
    );
    await expect(await acted, 204);
    await stillWaiting(Promise.race(silent), 400);
    await Promise.all(silent);
  }
  const enter = async (who: Person, name: string) => watch(await who.enter(name));
  const [owner, admin, editor] = [
    await watch(shop.owner),
    await watch(shop.admin),
    await watch(shop.editor),
  ];
  const [camSouth, beaSouth] = [await enter(cam, "South"), await enter(bea, "South")];
  const devNorth = await enter(dev, "North");
  await told(
    "A transfer",
    () => shop.owner.transfer(shop.dev),
    // The former and the new Owner hear of it wherever they are.
    [
      [owner, 200],
      [admin, 200],
      [devNorth, 200],
    ],
    [editor, camSouth, beaSouth],
  );
  await told(
    "Someone who leaves",
    () => shop.editor.leave(),
    // Their pages in other workspaces list this one no more.
    [
      [owner, 200],
      [admin, 200],
      [editor, 403],
      [camSouth, 200],
    ],
    [devNorth, beaSouth],
  );
  const alexSouth = await enter(alex, "South");
  const camNorth = await enter(cam, "North");
  await told(
    "A deletion",
    () => shop.admin.erase(),
    [
      [owner, 403],
      [admin, 403],
      [alexSouth, 200],
      [devNorth, 200],
    ],
    [camNorth, beaSouth],
  );
  await running.stop();
}

/** What the pages here do with the questions about ownership. */
async function pagesOf(database: Postgres, browser: Browser, code: string) {
  const place = await visitors(database, browser, code);
  const { running, instance_id, origin } = place;
  const address = (id: string) => `${origin}/instances/${instance_id}/workspaces/${id}`;
  const person = async (username: string) => signIn(running.url, instance_id, username);
  async function open(username: string, id: string, ...as: Parameters<typeof place.open>) {
    const visitor = await place.open(...as);
    const { page } = visitor;
    await page.goto(address(id));
    await visitor.button("Sign in").tap();
    await visitor.signIn(username);
    await page.getByRole("button", { name: /Switch workspace/ }).waitFor();
    const question = page.getByRole("alertdialog");
    const focused = (part: ReturnType<Page["getByRole"]>) =>
      part.and(page.locator(":focus")).waitFor();
    return {
      ...{ ...visitor, question, focused },
      answer: (name: string) => question.getByRole("button", { name, exact: true }),
      heading: (name: string | RegExp) => page.getByRole("heading", { name, exact: true }),
      asks: (title: string) => page.getByRole("alertdialog", { name: title }).waitFor(),
      settings: async () => {
        if (as[0] < 640) await visitor.button("Open navigation").tap();
        await visitor.button("Settings").tap();
        await visitor.button("Workspace").tap();
        await page.getByRole("heading", { name: /^(Ownership|Your membership)$/ }).waitFor();
      },
      /** Keys come as from a person, who sees what the last one did. */
      type: async (...keys: string[]) => {
        for (const key of keys) {
          await delay(100);
          await page.keyboard.press(key);
        }
      },
    };
  }
  return { ...{ running, instance_id, address, person, open } };
}
/** The request arrives and is done, and nobody hears of it. */
const unheard = async (route: Route) => {
  assert.equal((await route.fetch()).status(), 204);
  await route.abort();
};
/** Which requests a page sent, by their own ID. */
function sentBy(page: Page, operation: string) {
  const ids: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/" + operation))
      ids.push((request.postDataJSON() as { operation_id: string }).operation_id);
  });
  return ids;
}

/** The Owner hands over, with both sides on screen, while the team changes around them. */
export async function browserTransfer(database: Postgres, browser: Browser) {
  const { running, person, open } = await pagesOf(database, browser, "transfer-browser");
  const api = {
    alex: await (await person("alex")).enter("North"),
    dev: await (await person("dev")).enter("North"),
  };
  const id = api.alex.context.workspace_id;
  const roles = () => rolesIn(database, id);
  const members = async () =>
    Object.fromEntries(
      (JSON.parse(await expect(await api.alex.list(), 200)) as Member[]).map((m) => [
        m.username,
        m,
      ]),
    );
  await expect(await inviter(api.alex).invite("admin"), 200);
  await expect(await inviter(api.dev).invite("editor"), 200);
  const [alex, dev] = [await open("alex", id, 1200, 800), await open("dev", id, 430, 850, "dark")];
  await Promise.all([alex.settings(), dev.settings()]);

  // An Admin can only leave. The Owner is told what comes first.
  assert.equal(await dev.button(/^(Transfer|Delete)…$/).count(), 0);
  assert.equal(await alex.button("Leave…").count(), 0);
  await alex.says("Transfer ownership first, then leave.");
  await alex.heading("Ownership").scrollIntoViewIfNeeded();
  await alex.look("ownership-owner");
  await dev.heading("Your membership").scrollIntoViewIfNeeded();
  await dev.look("ownership-admin-430-dark");

  // With the keyboard. Nobody is chosen in advance.
  const choice = alex.page.getByRole("combobox", { name: /^New Owner/ });
  await alex.button("Transfer…").focus();
  await alex.type("Enter");
  await alex.asks("Transfer ownership of North?");
  await alex.focused(choice);
  await alex.look("transfer-question");
  await alex.answer("Transfer ownership").press("Enter");
  await alex.says("Choose who becomes the Owner.");
  await alex.focused(choice);
  await alex.says(
    /Your open invitation for an Admin stops working until the new Owner replaces it/,
  );
  await alex.type("Enter");
  await alex.page.getByRole("option").first().waitFor();
  assert.deepEqual(await alex.page.getByRole("option").allInnerTexts(), [
    "dev Admin",
    "cam Editor",
  ]);
  await alex.look("transfer-choice");
  await alex.type("ArrowDown", "Enter");
  await alex.question.getByText("cam", { exact: true }).last().waitFor();
  const outcome = async (visitor: typeof alex) =>
    (await visitor.question.locator("dl > div").allInnerTexts()).map((row) =>
      row.replace(/\s+/g, " "),
    );
  assert.deepEqual(await outcome(alex), ["cam Editor to Owner", "You Owner to Admin"]);

  // Whoever was chosen can leave, or get another role, before this is answered.
  const { cam, dev: asAdmin } = await members();
  await expect(await api.dev.remove(cam!), 204);
  await alex.says("cam is no longer a member. Choose someone else.");
  await alex.look("transfer-gone");
  await choice.tap();
  await alex.page.getByRole("option", { name: "dev" }).tap();
  await alex.question.getByText("Admin to Owner").waitFor();
  await expect(await api.alex.change(asAdmin!, "editor"), 204);
  await alex.question.getByText("Editor to Owner").waitFor();
  await dev.says("Only the Owner and Admins can see and manage members.");
  await alex.look("transfer-chosen");
  await alex.page.emulateMedia({ colorScheme: "dark" });
  await alex.look("transfer-chosen-dark");
  await alex.page.emulateMedia({ colorScheme: "light" });

  // Nothing arrives. Then it is done and the answer is lost, and the list tells.
  const sent = sentBy(alex.page, "transfer");
  await alex.page.route("**/transfer", (route) => route.abort(), { times: 1 });
  await alex.answer("Transfer ownership").tap();
  await alex.says("Could not confirm the transfer. Try again. It won’t be done twice.");
  assert.equal(roles(), "alex:owner dev:editor");
  await alex.look("transfer-unconfirmed");
  await alex.page.route("**/transfer", unheard, { times: 1 });
  await alex.answer("Transfer ownership").press("Enter");
  await alex.says("dev is now the Owner, and you are an Admin.");
  assert.equal(roles(), "alex:admin dev:owner");
  assert.equal(new Set(sent).size, 1, "It was asked as two requests");
  await alex.question.waitFor({ state: "hidden" });
  await alex.focused(alex.heading("Your membership"));
  await alex.says(/Doesn’t work, because alex can’t invite this role now/);
  await alex.look("transferred");

  // Dev did nothing, and sees what an Owner can do.
  await dev.heading("Ownership").waitFor();
  await dev.button("Transfer…").waitFor();
  await dev.heading("Ownership").scrollIntoViewIfNeeded();
  await dev.look("ownership-new-owner-430-dark");

  // Ownership goes away under an open question, and the message about it with it.
  await dev.button("Delete…").tap();
  await dev.asks("Delete North?");
  const now = await members();
  await expect(await holder(api.dev).transfer(now.alex!), 204);
  await dev.asks("You are no longer the Owner");
  // The lists behind the question follow, each with fewer controls to measure.
  for (const name of [/^Remove alex$/, /^Revoke Admin invitation/])
    await dev.page
      .getByRole("button", { name, includeHidden: true })
      .waitFor({ state: "detached" });
  await dev.look("ownership-over-430-dark");
  await dev.answer("Close").press("Enter");
  await dev.question.waitFor({ state: "hidden" });
  await dev.focused(dev.heading("Your membership"));
  await alex.heading("Ownership").waitFor();
  assert.equal(await alex.page.getByText("dev is now the Owner").count(), 0);

  // The other way round, for someone who was about to leave.
  await dev.button("Leave…").tap();
  await dev.asks("Leave North?");
  await expect(await holder(api.alex).transfer((await members()).dev!), 204);
  await dev.asks("You are the Owner now");
  await dev.type("Escape");
  await dev.focused(dev.heading("Ownership"));
  await expect(await holder(api.alex).leave(), 204);
  await alex.titled("Your access to this workspace ended");
  await dev.says("Nobody else is a member yet. Invite someone first.");
  assert.equal(await dev.button("Transfer…").count(), 0);
  assert.equal(roles(), "dev:owner");
  await running.stop();
}

/** People leave, and an Owner deletes, with other windows open everywhere. */
export async function browserDeparture(database: Postgres, browser: Browser) {
  const { running, address, person, open } = await pagesOf(database, browser, "leaving-browser");
  const alexApi = await person("alex");
  const north = holder(await alexApi.enter("North"));
  const south = holder(await alexApi.enter("South"));
  const [northId, southId] = [north.context.workspace_id, south.context.workspace_id];
  for (const place of [north, south]) await expect(await add(place, crm), 200);
  const origin = new URL(address(northId)).origin;

  // Cam leaves North in one window, has it in a second one, and opens South in a third.
  const cam = await open("cam", northId, 320, 640);
  const window = async (id: string) => {
    const page = await cam.context.newPage();
    page.setDefaultTimeout(7000);
    await page.goto(address(id));
    return page;
  };
  const device = await deviceOf(cam.context, origin);
  const kept = async () =>
    (await device.found()).filter(({ list }) => list).map(({ key }) => key[2]);
  const until = async (what: string, check: () => Promise<boolean>) => {
    for (let i = 0; !(await check()); i++) {
      assert(i < 80, what);
      await delay(50);
    }
  };
  const second = await window(northId);
  await second.getByRole("heading", { name: "North", exact: true }).waitFor();
  await until("North was never kept", async () => (await kept()).includes(northId));
  await cam.settings();
  await cam.button("Leave…").tap();
  await cam.asks("Leave North?");
  await cam.focused(cam.answer("Cancel"));
  await cam.look("leave-question-320");
  await cam.answer("Cancel").press("Enter");
  await cam.question.waitFor({ state: "hidden" });
  await cam.focused(cam.button("Leave…"));
  // The instance is done long before Cam hears of it, and then the answer is lost.
  const left = sentBy(cam.page, "leave");
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await cam.page.route(
    "**/leave",
    async (route) => {
      assert.equal((await route.fetch()).status(), 204);
      await held;
      await route.abort();
    },
    { times: 1 },
  );
  await cam.button("Leave…").press("Enter");
  await cam.answer("Leave").tap();
  await cam.titled("Leaving North…");
  await cam.look("leaving-320");
  const third = await window(southId);
  await third.getByRole("heading", { name: "South", exact: true }).waitFor();
  await second.getByText("Your access to this workspace ended").waitFor();
  release();
  await cam.titled("You left North");
  assert.equal(left.length, 2);
  assert.equal(left[0], left[1]);
  await cam.focused(cam.heading("You left North"));
  await cam.look("left-320");
  await until("South was never kept", async () => (await kept()).includes(southId));
  assert(!(await kept()).includes(northId), "This device still has North");
  assert.equal(await third.getByRole("heading", { name: "South", exact: true }).count(), 1);
  await second.goto(address(northId));
  await second.getByText("Workspace unavailable").waitFor();
  await cam.button(/^Open South/).tap();
  await cam.heading("South").waitFor();
  assert.equal(rolesIn(database, northId), "alex:owner dev:admin");

  // They leave South too, and both answers are lost. The page says what it does not know, and
  // asks for the same thing until it does.
  await cam.settings();
  await cam.button("Leave…").tap();
  await cam.page.route("**/leave", unheard);
  await cam.answer("Leave").tap();
  await cam.titled("Could not confirm that you left South");
  await cam.focused(cam.heading("Could not confirm that you left South"));
  await cam.look("leave-unconfirmed-320");
  await cam.page.emulateMedia({ colorScheme: "dark" });
  await cam.page.setViewportSize({ width: 430, height: 850 });
  await cam.look("leave-unconfirmed-430-dark");
  await cam.page.emulateMedia({ colorScheme: "light" });
  await cam.page.setViewportSize({ width: 320, height: 640 });
  await cam.page.unroute("**/leave");
  await cam.button("Ask again").tap();
  await cam.titled("You left South");
  await cam.focused(cam.heading("You left South"));
  assert(left.length > 4, "It was never asked again");
  assert.equal(new Set(left.slice(2)).size, 1, "It was asked as two requests");
  assert(!(await kept()).includes(southId), "This device still has South");

  // Dev has an edit on its way and another in the form when Alex deletes North.
  const dev = await open("dev", northId, 430, 850);
  const devDevice = await deviceOf(dev.context, origin);
  const alex = await open("alex", northId, 1200, 800);
  const other = await alex.context.newPage();
  other.setDefaultTimeout(7000);
  await other.goto(address(northId));
  await other.getByRole("heading", { name: "North", exact: true }).waitFor();
  await dev.settings();
  assert.equal(await dev.button("Delete…").count(), 0);
  await dev.type("Escape");
  await dev.page.getByRole("dialog").waitFor({ state: "hidden" });
  let arrive = () => {};
  const underWay = new Promise<void>((resolve) => (arrive = resolve));
  await dev.page.route("**/blocks/edit", async (route) => {
    await underWay;
    await route.continue();
  });
  await dev.button("Open navigation").tap();
  await dev.button(/^CRM, opens/).tap();
  await dev.heading("CRM").waitFor();
  for (const [name, sends] of [
    ["Sent", true],
    ["Typed", false],
  ] as const) {
    await dev.button("Edit").tap();
    await dev.page.getByLabel("Name", { exact: true }).fill(name);
    if (!sends) break;
    await dev.button("Save").tap();
    // Closing the form does not stop it.
    await dev.type("Escape");
    await dev.page.getByRole("dialog").waitFor({ state: "hidden" });
  }

  // It cannot happen by accident.
  await alex.settings();
  await alex.button("Delete…").focus();
  await alex.type("Enter");
  await alex.asks("Delete North?");
  const field = alex.question.getByLabel("Type “North” to confirm");
  await alex.focused(field);
  await alex.look("delete-question");
  await alex.type("Enter");
  await alex.says("This isn’t the name of the workspace.");
  await field.fill("South");
  await alex.type("Enter");
  await alex.says("This isn’t the name of the workspace.");
  await alex.focused(field);
  await alex.look("delete-wrong-name");
  await alex.type("Escape");
  await alex.question.waitFor({ state: "hidden" });
  await alex.focused(alex.button("Delete…"));
  assert(everything(database, northId).startsWith("1|2|1|"));

  // Nothing arrives, twice. Then it does, and everybody hears of it.
  const erased = sentBy(alex.page, "delete");
  await alex.button("Delete…").tap();
  assert.equal(await field.inputValue(), "", "The name was still there");
  await field.fill(" north ");
  await alex.page.route("**/delete", (route) => route.abort(), { times: 2 });
  await alex.type("Enter");
  await alex.says("Could not confirm that it was deleted. Try again. Trying twice does no harm.");
  await alex.look("delete-unconfirmed");
  await alex.page.setViewportSize({ width: 430, height: 850 });
  await alex.look("delete-question-430");
  await alex.page.emulateMedia({ colorScheme: "dark" });
  await alex.page.setViewportSize({ width: 320, height: 640 });
  await alex.look("delete-question-320-dark");
  await alex.page.setViewportSize({ width: 1200, height: 800 });
  await alex.look("delete-question-dark");
  await alex.page.emulateMedia({ colorScheme: "light" });
  const ends = [other, dev.page].map((page) =>
    page.getByText("Your access to this workspace ended").waitFor(),
  );
  await alex.answer("Delete workspace").tap();
  await alex.titled("North was deleted");
  await promptly(Promise.all(ends), "The other pages");
  assert.equal(erased.length, 3);
  assert.equal(new Set(erased).size, 1);
  assert.equal(everything(database, northId), "0|0|0|0|0|0|0");
  await alex.focused(alex.heading("North was deleted"));
  await alex.look("deleted");
  arrive();
  await delay(500);
  assert.equal(await dev.page.getByRole("dialog").count(), 0);
  assert.doesNotMatch(await dev.page.innerText("body"), /North|CRM|Sent|Typed|not confirm|saved/);
  await dev.says(/Ask the Owner or an Admin/);
  await dev.look("access-ended-without-any-430");
  assert.equal((await devDevice.found()).length, 0, "The device still has North");
  await other.goto(address(northId));
  await other.getByText("Workspace unavailable").waitFor();
  // Dev has no other workspace, and a way to one.
  await dev.button("Join a workspace").waitFor();
  assert.equal(await dev.button("New workspace").count(), 0);

  // The last one goes too. Whoever runs the instance can start again.
  await alex.button(/^Open South/).tap();
  await alex.heading("South").waitFor();
  await alex.settings();
  await alex.button("Delete…").tap();
  await alex.question.getByLabel("Type “South” to confirm").fill("South");
  await alex.page.route("**/delete", unheard);
  await alex.answer("Delete workspace").tap();
  await alex.titled("Could not confirm that South was deleted");
  await alex.look("delete-unconfirmed-after");
  await alex.page.unroute("**/delete");
  await alex.button("Ask again").tap();
  await alex.titled("South was deleted");
  await alex.look("deleted-last");
  await alex.button("New workspace").tap();
  await alex.button("Cancel").tap();
  await alex.titled("South was deleted");
  await alex.button("New workspace").tap();
  await alex.page.getByLabel("Workspace name").fill("Harbor");
  await alex.button("Create workspace").tap();
  await alex.heading("Harbor").waitFor();
  await expect(await holder(await alexApi.enter("Harbor")).erase(), 204);
  await alex.titled("Your access to this workspace ended");
  await alex.page.goto(origin);
  await alex.page.getByLabel("Workspace name").fill("Haven");
  await alex.button("Create workspace").tap();
  await alex.heading("Haven").waitFor();
  assert.equal(database.sql("SELECT string_agg(name, ' ') FROM workspaces"), "Haven");
  await running.stop();
}

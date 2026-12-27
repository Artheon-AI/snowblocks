import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import { edit, remove } from "./block-edits.mts";
import { add, added, sales, hold, unarranged as none, type Block, type Place } from "./blocks.mts";
import { ask, batch, promptly, stillWaiting, tap, unmarked } from "./live.mts";
import { expect, seedTeam, signIn, waitForLock, type Point } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

type Folder = { folder_id: string; name: string; paint: string | null; blocks: string[] };
type Entry = { block: string } | { folder: Folder };
export type Layout = {
  version: number;
  entries: Entry[];
  off: string[];
  changed: Record<string, string>;
};
type Listed = { position: number; blocks: Block[]; layout: Layout };
type Arranged = { position: number; mark: string; operation_id: string; layout: Layout };

const list = async (place: Place) =>
  JSON.parse(await expect(await place.send("blocks", { workspace: place.context }), 200)) as Listed;
const arrange = (
  place: Place,
  version: number,
  entries: unknown[],
  {
    changed = {},
    off = [],
    operation_id = crypto.randomUUID() as string,
    ...more
  }: {
    changed?: Record<string, string>;
    off?: string[];
    operation_id?: string;
    seen?: Point[];
  } = {},
) =>
  place.send("layout", {
    workspace: place.context,
    operation_id,
    version,
    layout: { entries, off, changed },
    ...more,
  });
const saved = async (response: Response) => JSON.parse(await expect(response, 200)) as Arranged;
const folder = (name: string, ...blocks: string[]) => ({
  folder: { folder_id: crypto.randomUUID() as string, name, paint: null, blocks },
});

/** One member's layout: who may save it, who hears of it, and what a late one does. */
export async function checkLayout(database: Postgres) {
  const { running, instance_id } = await seedTeam(database, "layout");
  const { url } = running;
  const person = (username: string) => signIn(url, instance_id, username);
  const alex = await person("alex");
  const cam = await person("cam");
  const north = await alex.enter("North");
  const devNorth = await (await person("dev")).enter("North");
  const camNorth = await cam.enter("North");
  const beaSouth = await (await person("bea")).enter("South");
  // The same person on another device.
  const camPhone = await (await person("cam")).enter("North");
  const create = async (name: string) => (await added(await add(north, { ...sales, name }))).block;
  const [a, b, c] = [await create("A"), await create("B"), await create("C")];
  assert.deepEqual((await list(camNorth)).layout, none);

  // Cam saves one. Cam's other device is told at once. Alex waits on, and learns
  // later that a position passed and nothing more.
  const private_ = folder("Kept private", b.block_id, a.block_id);
  const entries = [{ block: c.block_id }, private_];
  const operation_id = crypto.randomUUID();
  const changed = { [b.block_id]: operation_id };
  const { position } = await list(north);
  const others = tap(url, alex, north, position);
  const own = batch(ask(camPhone, position));
  await delay(200);
  const first = await saved(await arrange(camNorth, 0, entries, { changed, operation_id }));
  const layout = { version: position + 1, entries, off: [], changed };
  assert.deepEqual(first, { position: position + 1, mark: first.mark, operation_id, layout });
  await promptly(own, "A layout from another device");
  assert.deepEqual(await own, {
    ...{ after: position, position: position + 1, role: "editor" },
    changes: [first],
  });
  assert.deepEqual((await list(camPhone)).layout, layout);
  await stillWaiting(others.ended, 700);
  const shared = await added(await edit(north, a, { name: "A2" }));
  await promptly(others.ended, "A shared change after a private one");
  const reply = others.bytes();
  assert.deepEqual(unmarked(reply.split("\r\n\r\n")[1]!), {
    ...{ after: position, position: position + 2, role: "owner", changes: [shared] },
  });
  for (const place of [north, devNorth]) {
    const seen = JSON.stringify([
      await (await place.send("blocks", { workspace: place.context })).json(),
      await batch(ask(place, 0, false)),
      reply,
    ]);
    for (const secret of [
      "Kept private",
      operation_id,
      private_.folder.folder_id,
      cam.actor.account_id,
      camNorth.context.membership_id,
    ])
      assert(!seen.includes(secret), "Someone else was told about a layout");
    assert.deepEqual((await list(place)).layout, none);
  }
  // Nothing about it is kept outside the layout itself.
  assert.equal(database.sql("SELECT count(*) FROM changes WHERE changes::text ~ 'Kept'"), "0");

  // A Viewer takes a block off. Their other device hears of it, and it stays off after someone
  // edits it. Nobody else is told more than that a position passed.
  const asBea = await person("bea");
  database.sql(`INSERT INTO memberships (workspace_id, account_id, role)
    VALUES ('${north.context.workspace_id}', '${asBea.actor.account_id}', 'viewer')`);
  const [beaNorth, beaPhone] = [await asBea.enter("North"), await asBea.enter("North")];
  const { position: quiet } = await list(north);
  const takes = crypto.randomUUID();
  const taken = await saved(
    await arrange(beaNorth, 0, [{ block: a.block_id }], {
      ...{ off: [c.block_id], changed: { [c.block_id]: takes }, operation_id: takes },
    }),
  );
  assert.deepEqual((await batch(ask(beaPhone, quiet, false))).changes, [taken]);
  const silent = await batch(ask(north, quiet, false));
  assert.deepEqual(silent, { ...silent, position: quiet + 1, changes: [] });
  assert.deepEqual((await list(north)).layout, none);
  const { block: edited } = await added(await edit(north, c, { name: "C2" }));
  const after = await list(beaPhone);
  assert.deepEqual(after.layout.off, [c.block_id]);
  assert(after.blocks.some((block) => block.name === "C2"));
  await added(await edit(north, edited, { name: "C" }));
  database.sql(`DELETE FROM memberships WHERE id = '${beaNorth.context.membership_id}'`);

  // Whoever missed both hears of both, in order and without a gap.
  assert.deepEqual(
    (await batch(ask(camPhone, position, false))).changes.map((change) => change.position),
    // The last two are what happened to C.
    [position + 1, position + 2, position + 4, position + 5],
  );

  // Every role arranges their own. Nobody reaches another member's.
  await saved(await arrange(beaSouth, 0, []));
  await saved(await arrange(devNorth, 0, [{ block: b.block_id }]));
  const forbidden = { error: "forbidden" };
  const disguised = {
    ...devNorth,
    context: { ...devNorth.context, ...{ membership_id: camNorth.context.membership_id } },
  };
  await expect(await arrange(disguised, first.position, []), 403, forbidden);
  await expect(await arrange(disguised, first.position, ["nonsense"]), 400);
  await expect(
    await arrange(
      { ...beaSouth, context: { ...north.context, actor: beaSouth.context.actor } },
      0,
      [],
    ),
    400,
  );
  assert.deepEqual((await list(camNorth)).layout, layout);

  // A retry changes nothing twice, and a late one brings nothing back.
  const changedSince = { error: "layout_changed" };
  const reused = { error: "operation_reused" };
  const again = () => arrange(camNorth, 0, entries, { changed, operation_id });
  assert.deepEqual(await saved(await again()), first);
  await expect(await arrange(camPhone, 0, [{ block: a.block_id }]), 409, changedSince);
  await expect(await arrange(camNorth, 0, [], { operation_id }), 409, reused);
  await expect(await arrange(devNorth, 0, entries, { changed, operation_id }), 409, reused);
  const phone = await saved(await arrange(camPhone, first.position, [{ block: a.block_id }]));
  // It tells of the newest layout, with the point in the history that this one belongs to.
  const repeated = await saved(await again());
  assert.deepEqual(repeated, { ...phone, operation_id });
  assert.deepEqual((await list(camNorth)).layout, phone.layout);
  // So whoever knows no more than that answer can go on from it.
  const seen = [{ position: repeated.position, mark: repeated.mark }];
  const newer = await saved(
    await arrange(camNorth, repeated.layout.version, [{ block: c.block_id }], { seen }),
  );

  // Two devices save at the same moment. One of them is told to look again.
  const together = await Promise.all(
    [camNorth, camPhone].map((place) => arrange(place, newer.position, [{ block: b.block_id }])),
  );
  assert.deepEqual(together.map((r) => String(r.status)).toSorted(), ["200", "409"]);

  // Blocks come and go without touching a layout, and a layout that names one that
  // is gone is still the member's.
  const { layout: before } = await list(camNorth);
  await expect(await remove(north, b), 200);
  const d = await create("D");
  assert.deepEqual((await list(camNorth)).layout, before);
  const stale = await saved(await arrange(camNorth, before.version, [folder("Old", b.block_id)]));
  const now = await list(camNorth);
  assert(!now.blocks.some((block) => block.block_id === b.block_id));
  assert(now.blocks.some((block) => block.block_id === d.block_id));

  // Everything once, no empty folders, within the limits.
  const invalid = { error: "invalid_request" };
  const at = stale.position;
  const many = (count: number) =>
    Array.from({ length: count }, () => crypto.randomUUID() as string);
  const one = { block: a.block_id };
  const named = folder("F", a.block_id);
  for (const wrong of [
    [one, one],
    [one, named],
    [folder("Empty")],
    [named, { folder: { ...named.folder, blocks: [c.block_id] } }],
    [{ folder: { ...named.folder, folder_id: a.block_id } }],
    [{ block: "a" }],
    [{ block: a.block_id.toUpperCase() }],
    [{ block: a.block_id, folder: named.folder }],
    [{ folder: { ...named.folder, paint: "url(x)" } }],
    [{ folder: { ...named.folder, open: true } }],
    [{ folder: { ...named.folder, blocks: [named] } }],
    many(101).map((id) => folder("F", id)),
    many(1001).map((block) => ({ block })),
  ])
    await expect(await arrange(camNorth, at, wrong), 400, invalid);
  for (const off of [[a.block_id], [c.block_id, c.block_id], ["c"], many(1000)])
    await expect(await arrange(camNorth, at, [one], { off }), 400, invalid);
  // A client that knows nothing of what is off the rail cannot empty it unnoticed.
  const older = { entries: [], changed: {} };
  await expect(
    await camNorth.send("layout", {
      ...{ workspace: camNorth.context, operation_id: crypto.randomUUID(), version: at },
      layout: older,
    }),
    ...([400, invalid] as const),
  );
  const { folder_id } = named.folder;
  for (const wrong of [
    { [b.block_id]: "x" },
    { [a.block_id]: "not an operation" },
    { reset: "not an operation" },
    { resets: "x" },
    { look: "x" },
    { "look:": "x" },
    { [`look:${a.block_id}`]: "x" },
    { [`look:${crypto.randomUUID() as string}`]: "x" },
    { [`look:look:${folder_id}`]: "x" },
  ])
    await expect(await arrange(camNorth, at, [named], { changed: wrong }), 400, invalid);
  await expect(await arrange(camNorth, at, [one], { operation_id: "no id" }), 400, invalid);
  for (const name of ["", "  ", "x".repeat(101), "two\nlines"])
    await expect(await arrange(camNorth, at, [folder(name, a.block_id)]), 422, {
      error: "invalid_name",
    });
  assert.equal((await list(camNorth)).layout.version, at, "A refused layout was saved");
  // The largest one there can be fits in a request.
  const largest = [
    ...many(100).map((id) => folder("界".repeat(100), id)),
    ...many(900).map((block) => ({ block })),
  ];
  const all = largest.flatMap((e) =>
    "folder" in e ? [e.folder.folder_id, ...e.folder.blocks] : [e.block],
  );
  const looks = largest.flatMap((e) => ("folder" in e ? [`look:${e.folder.folder_id}`] : []));
  const everything = Object.fromEntries(
    ["reset", ...looks, ...all].map((id) => [id, crypto.randomUUID() as string]),
  );
  await saved(await arrange(camNorth, at, largest, { changed: everything }));
  const trimmed = await saved(await arrange(camNorth, at + 1, [folder("  Sales ", a.block_id)]));
  const [kept] = trimmed.layout.entries;
  assert(kept && "folder" in kept && kept.folder.name === "Sales");

  // Cam's access ends while a layout waits for its turn.
  database.sql(hold("NEW.block->>'name' = 'Held'"));
  const slow = add(north, { ...sales, name: "Held" });
  await delay(200);
  const waiting = arrange(camNorth, trimmed.position, [one]);
  await waitForLock(database, 1);
  const inNorth = `account_id='${cam.actor.account_id}' AND workspace_id='${north.context.workspace_id}'`;
  database.sql(`DELETE FROM memberships WHERE ${inNorth}`);
  await expect(await slow, 200);
  await expect(await waiting, 403, forbidden);
  database.sql("DROP TRIGGER hold ON changes");
  assert.equal(database.sql("SELECT count(*) FROM layouts WHERE entries::text ~ 'Sales'"), "0");
  // Who comes back starts afresh, and nothing from before applies.
  database.sql(`INSERT INTO memberships (workspace_id, account_id, role)
    VALUES ('${north.context.workspace_id}', '${cam.actor.account_id}', 'viewer')`);
  const back = await cam.enter("North");
  const start = await list(back);
  assert.deepEqual(start.layout, none);
  await expect(await arrange(camNorth, trimmed.position, []), 403, forbidden);
  const earlier = await batch(ask(back, 0, false));
  assert.equal(earlier.position, start.position);
  assert(!earlier.changes.some((change) => "layout" in change), "An earlier stay was told");
  await saved(await arrange(back, 0, [{ block: c.block_id }]));

  // However often Cam arranges their rail, Alex goes on from where they are. That takes
  // no longer than a new list, or else that is the answer.
  const far = (await list(north)).position;
  const arrangeOften = (times: number) =>
    database.sql(`WITH w AS (UPDATE workspaces SET sync_position = sync_position + ${String(times)}
        WHERE id = '${north.context.workspace_id}' RETURNING id, sync_position)
      INSERT INTO changes (workspace_id, position, operation_id, account_id, request, arranged)
      SELECT w.id, w.sync_position - n, gen_random_uuid(), '${cam.actor.account_id}', '""',
        '${back.context.membership_id}' FROM w, generate_series(0, ${String(times - 1)}) n`);
  arrangeOften(9_998);
  const { position: end } = await list(north);
  const told = await batch(ask(north, far, false));
  assert.deepEqual(told, { ...told, position: end, changes: [] });
  const { block: e } = await added(await add(north, { ...sales, name: "E" }));
  const [news] = (await batch(ask(north, far, false))).changes;
  assert(news && "block" in news && news.block.block_id === e.block_id);
  await expect(await ask(back, far, false), 409, { error: "history_unavailable" });
  arrangeOften(2);
  await expect(await ask(north, far, false), 409, { error: "history_unavailable" });
  assert.equal((await batch(ask(north, end, false))).changes.length, 1);
  await running.stop();
}

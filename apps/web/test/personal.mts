// Blocks that a member adds only for themselves: they work like any other, in every role, and
// nobody else can learn that there is one.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import { edit, remove } from "./block-edits.mts";
import { add, added, crm, type Block, type Place } from "./blocks.mts";
import { ask, batch, promptly, stillWaiting, tap, unmarked } from "./live.mts";
import { expect, seedTeam, signIn } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

type Listed = { position: number; mark: string; blocks: Block[] };
const list = async (place: Place) =>
  JSON.parse(await expect(await place.send("blocks", { workspace: place.context }), 200)) as Listed;
const mine = { ...crm, app: "gmail", glyph: "logo", personal: true };
const unknown = { error: "block_unavailable" };
const forbidden = { error: "forbidden" };

/** What a copy of the history could be searched for: the words, and what they come to. */
const traces = (words: string[]) =>
  words.flatMap((word) => [
    word,
    ...["md5", "sha1", "sha256"].map((how) => createHash(how).update(word).digest("hex")),
  ]);

export async function checkPersonalBlocks(database: Postgres) {
  const { running, instance_id } = await seedTeam(database, "personal");
  const { url } = running;
  const person = (username: string) => signIn(url, instance_id, username);
  const [alex, cam, bea] = [await person("alex"), await person("cam"), await person("bea")];
  const north = await alex.enter("North");
  const devNorth = await (await person("dev")).enter("North");
  const camNorth = await cam.enter("North");
  // The same person on another device.
  const camPhone = await (await person("cam")).enter("North");
  const wiki = (await added(await add(north, { ...crm, name: "Wiki" }))).block;
  const join = (username: string, role: string) =>
    database.sql(`INSERT INTO memberships (workspace_id, account_id, role)
      SELECT '${north.context.workspace_id}', id, '${role}' FROM accounts WHERE username = '${username}'`);

  // Cam, an Editor, adds one. Cam's other device is told at once. Alex, the Owner, waits on.
  const { position } = await list(north);
  const others = tap(url, alex, north, position);
  const own = batch(ask(camPhone, position));
  await delay(200);
  const secret = { ...mine, name: "Kept to Cam", destination: "https://kept.example/cam" };
  const operation = crypto.randomUUID();
  // The reply is lost after the commit. The same operation finds its own result.
  await (await add(camNorth, secret, operation)).body?.cancel();
  await promptly(own, "A block from another device");
  const first = await added(await add(camNorth, secret, operation));
  const { block_id, version } = first.block;
  assert.deepEqual(first.block, { block_id, version, ...secret });
  assert.deepEqual((await own).changes, [first]);
  assert.deepEqual((await list(camPhone)).blocks, [wiki, first.block]);
  await stillWaiting(others.ended, 700);
  // The next change that is theirs too tells them that a position passed, and nothing more.
  const shared = await added(await add(north, { ...mine, name: "Mail", personal: false }));
  await promptly(others.ended, "A shared change after a private one");
  const reply = others.bytes();
  assert.deepEqual(unmarked(reply.split("\r\n\r\n")[1]!), {
    ...{ after: position, position: position + 2, role: "owner", changes: [shared] },
  });

  // They change it, and one operation is still one change.
  const renamed = await added(
    await edit(camPhone, first.block, {
      name: "Kept and renamed",
      destination: "https://renamed.example/",
    }),
  );
  assert.equal(renamed.block.block_id, block_id);
  const again = await added(await add(camNorth, secret, operation));
  assert.deepEqual(again, { ...renamed, operation_id: operation }, "Not the newest state");
  assert.equal((await list(camNorth)).blocks.length, 3);
  // The history has no older version to compare with, so another edit from there is refused.
  await expect(await edit(camNorth, first.block, { name: "Kept too late" }), 409, {
    error: "block_changed",
  });
  // Whoever missed both changes hears twice of how it is now.
  const missed = await batch(ask(camNorth, position, false));
  assert.deepEqual(
    missed.changes.map((change) => [change.position, "block" in change && change.block]),
    [
      [position + 1, renamed.block],
      [position + 2, shared.block],
      [position + 3, renamed.block],
    ],
  );

  // Another person's request about it says what one about nothing says, to the letter.
  const nothing = { ...renamed.block, block_id: crypto.randomUUID() };
  const answer = async (response: Response) => {
    const { date: _, "x-request-id": __, ...headers } = Object.fromEntries(response.headers);
    return [response.status, headers, await response.text()];
  };
  join("bea", "viewer");
  const beaNorth = await bea.enter("North");
  for (const place of [north, devNorth, beaNorth])
    for (const asked of [
      (block: Block) => edit(place, block, { name: "Taken" }),
      (block: Block) => edit(place, block, { name: "" }),
      (block: Block) => edit(place, { ...block, version: 0 }, { name: "Taken" }),
      (block: Block) => remove(place, block),
    ])
      assert.deepEqual(
        await answer(await asked(renamed.block)),
        await answer(await asked(nothing)),
      );
  // A Viewer may ask about no block but their own.
  for (const place of [north, devNorth]) {
    await expect(await edit(place, renamed.block, { name: "Taken" }), 404, unknown);
    await expect(await remove(place, renamed.block), 404, unknown);
  }
  // An Editor and a Viewer still cannot touch what everyone has.
  for (const place of [camNorth, beaNorth]) {
    await expect(await edit(place, wiki, { name: "Taken" }), 403, forbidden);
    await expect(await edit(place, wiki, { name: "" }), 403, forbidden);
    await expect(await remove(place, wiki), 403, forbidden);
    await expect(await add(place, { ...secret, personal: false }), 403, forbidden);
  }

  // What they may not do for everyone they are told only about their own.
  await expect(await edit(camNorth, renamed.block, { name: "" }), 422, { error: "invalid_name" });
  await expect(await add(camNorth, { ...secret, name: "" }), 422, { error: "invalid_name" });
  await expect(await add(camNorth, { ...secret, app: "unheard-of" }), 422);

  // One operation means one thing for as long as the block shows what it did, and is nobody else's.
  const reused = { error: "operation_reused" };
  const short = crypto.randomUUID();
  const brief = await added(await add(camNorth, { ...secret, name: "Kept briefly" }, short));
  await expect(await add(camNorth, { ...secret, name: "Kept otherwise" }, short), 409, reused);
  await expect(
    await add(camNorth, { ...secret, name: "Kept briefly", personal: false }, short),
    403,
  );
  await expect(await add(north, { ...secret, name: "Kept briefly" }, short), 409, reused);
  const removal = crypto.randomUUID();
  const gone = JSON.parse(
    await expect(await remove(camNorth, brief.block, removal), 200),
  ) as object;
  assert.partialDeepStrictEqual(gone, { removed: brief.block.block_id });
  assert.deepEqual(
    JSON.parse(await expect(await remove(camNorth, brief.block, removal), 200)),
    gone,
  );
  // What was removed since does not come back.
  assert.partialDeepStrictEqual(
    JSON.parse(await expect(await add(camNorth, { ...secret, name: "Kept briefly" }, short), 200)),
    { removed: brief.block.block_id },
  );
  await expect(await edit(camNorth, brief.block, { name: "Kept late" }), 404, unknown);

  // A Viewer has their own too, also the same app as everyone, and so does the Owner.
  const viewers = await added(await add(beaNorth, { ...mine, name: "Kept to Bea" }));
  const owners = await added(await add(north, { ...mine, name: "Kept to Alex" }));
  const names = async (place: Place) => (await list(place)).blocks.map(({ name }) => name);
  assert.deepEqual(await names(camNorth), ["Wiki", "Kept and renamed", "Mail"]);
  assert.deepEqual(await names(beaNorth), ["Wiki", "Mail", "Kept to Bea"]);
  assert.deepEqual(await names(north), ["Wiki", "Mail", "Kept to Alex"]);
  assert.deepEqual(await names(devNorth), ["Wiki", "Mail"]);

  // Nobody was told of another one's, in any answer.
  const words = [
    "Kept to Cam",
    "Kept and renamed",
    "Kept briefly",
    "kept.example",
    "renamed.example",
  ];
  const ids = [block_id, brief.block.block_id, operation, short, removal];
  for (const place of [north, devNorth, beaNorth]) {
    const told = JSON.stringify([
      await (await place.send("blocks", { workspace: place.context })).json(),
      await batch(ask(place, 0, false)),
      reply,
    ]);
    for (const word of [...words, ...ids, camNorth.context.membership_id, cam.actor.account_id])
      assert(!told.includes(word), `Someone else was told: ${word}`);
  }
  for (const word of ["Kept to Bea", viewers.block.block_id])
    assert(!JSON.stringify([await list(north), await list(camNorth), reply]).includes(word));
  // Everyone else counts the positions, and none is missing.
  const all = await batch(ask(devNorth, 0, false));
  assert.equal(all.position, owners.position);
  assert.deepEqual(
    all.changes.map((change) => change.position),
    [wiki.version, shared.position],
  );

  // The history is never deleted. It holds nothing that says what any of them was: no word, no
  // digest of one, and the same for two that are quite different. Its indexes hold no more than it.
  const history = database.sql("SELECT c::text FROM changes c ORDER BY position");
  for (const trace of traces([
    ...["Kept to Cam", "Kept and renamed", "Kept briefly", "Kept otherwise", "Kept to Bea"],
    ...["https://kept.example/cam", "https://renamed.example/", "Kept to Alex"],
  ]))
    assert(!history.includes(trace), `The history holds ${trace}`);
  for (const part of ["Kept", "kept.example", "renamed.example"])
    assert(!history.includes(part), `The history holds ${part}`);
  assert.equal(
    database.sql(`SELECT count(DISTINCT request) FROM changes
      WHERE personal = '${camNorth.context.membership_id}' AND request ? 'add'`),
    "1",
    "A request in the history depends on what was asked for",
  );
  assert.equal(
    database.sql(`SELECT count(*) FROM changes WHERE personal IS NOT NULL
      AND (block IS NOT NULL OR request::text ~* 'gmail|logo|teal|blue')`),
    "0",
  );

  // Two devices edit it at the same moment. One of them is told to look again.
  const now = (await list(camNorth)).blocks.find((block) => block.block_id === block_id)!;
  const together = await Promise.all([
    edit(camNorth, now, { name: "Kept one" }),
    edit(camPhone, now, { name: "Kept two" }),
  ]);
  assert.deepEqual(together.map(({ status }) => status).toSorted(), [200, 409]);

  // Someone who loses the Admin role keeps theirs, and can still change it.
  const asDev = await added(await add(devNorth, { ...secret, name: "Kept to Dev" }));
  database.sql(
    `UPDATE memberships SET role = 'viewer' WHERE id = '${devNorth.context.membership_id}'`,
  );
  const kept = await added(await edit(devNorth, asDev.block, { name: "Kept by Dev" }));
  assert.deepEqual(await names(devNorth), ["Wiki", "Mail", "Kept by Dev"]);
  await expect(await remove(devNorth, kept.block), 200);

  // Whoever is removed loses theirs for good, and then it is nowhere at all. So does whoever leaves.
  const members = JSON.parse(await expect(await north.list(), 200)) as Parameters<
    typeof north.remove
  >[0][];
  await expect(await north.remove(members.find(({ username }) => username === "cam")!), 204);
  const leaving = { workspace: beaNorth.context, operation_id: crypto.randomUUID() };
  await expect(await beaNorth.send("leave", leaving), 204);
  for (const username of ["cam", "bea"]) {
    join(username, "editor");
    const place = await (username === "cam" ? cam : bea).enter("North");
    assert.deepEqual(await names(place), ["Wiki", "Mail"]);
    // The operation from before is nothing to a new membership.
    if (username === "cam") await expect(await add(place, secret, operation), 409, reused);
  }
  assert.deepEqual(await names(north), ["Wiki", "Mail", "Kept to Alex"]);
  assert.doesNotMatch(
    database.dump(),
    /Kept (to|by) (Cam|Bea|Dev)|Kept (one|two|and)|renamed\.example/,
  );
  await running.stop();
}

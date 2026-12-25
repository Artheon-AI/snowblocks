// Blocks that a member adds only for themselves: they work like any other, in every role, and
// nobody else can learn that there is one.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import { edit, remove, share } from "./block-edits.mts";
import type { Browser } from "playwright";

import { add, added, crm, cutOff, visit, type Block, type Place, type Visitor } from "./blocks.mts";
import { ask, batch, promptly, stillWaiting, tap, unmarked } from "./live.mts";
import { expect, seedTeam, signIn } from "./team.mts";
import { nextRequest, webOrigin } from "./support.mts";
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

  // Dev, an Admin, adds one between them, changes all of it and gives it to everyone. Whoever
  // looks on learns what it is from then on, and nothing of what it was.
  const before = await list(north);
  const onlookers = [
    tap(url, alex, north, before.position),
    tap(url, cam, camNorth, before.position),
  ];
  const [adding, renaming, sharing] = Array.from({ length: 3 }, () => crypto.randomUUID()) as [
    string,
    string,
    string,
  ];
  const draft = { ...secret, name: "Kept as a draft", destination: "https://draft.example/dev" };
  const drafted = await added(await add(devNorth, draft, adding));
  const team = { name: "Team mail", destination: "https://team.example/", paint: "red" };
  const ready = await added(await edit(devNorth, drafted.block, team, renaming));
  const { block: latest } = await added(await add(north, { ...crm, name: "Later" }));
  // Only as they saw it, only their own, and only as long as it is.
  const stale = { error: "block_changed" };
  await expect(await share(devNorth, drafted.block), 409, stale);
  for (const place of [north, camNorth, beaNorth])
    assert.deepEqual(
      await answer(await share(place, ready.block)),
      await answer(await share(place, nothing)),
    );
  await expect(await share(north, ready.block), 404, unknown);
  await expect(await share(devNorth, wiki), 409, stale);
  // An Editor and a Viewer give nobody anything, also not their own.
  await expect(await share(camNorth, renamed.block), 403, forbidden);
  await expect(await share(beaNorth, viewers.block), 403, forbidden);
  await (await share(devNorth, ready.block, sharing)).body?.cancel();
  const given = await added(await share(devNorth, ready.block, sharing));
  assert.deepEqual(given.block, {
    ...ready.block,
    ...{ personal: false, version: given.position },
  });
  // Once is enough, and the same operation is nothing else.
  assert.deepEqual(await added(await share(devNorth, ready.block, sharing)), given);
  await expect(await share(devNorth, given.block, sharing), 409, reused);
  await expect(await share(devNorth, given.block), 409, stale);
  await expect(await remove(devNorth, ready.block, sharing), 409, reused);
  // What they did before finds it as it is now.
  const { block: asAdded } = await added(await add(devNorth, draft, adding));
  assert.deepEqual(asAdded, given.block);
  // Nothing makes it theirs again.
  await expect(await edit(devNorth, given.block, { personal: true }), 400);
  await expect(await add(devNorth, { ...draft, block_id: given.block.block_id }), 400);
  // It stands last for everyone, whenever it was added.
  assert.deepEqual((await list(north)).blocks.at(-1), given.block);
  assert.deepEqual(await names(camNorth), [
    ...["Wiki", "Kept and renamed", "Mail", "Later", "Team mail"],
  ]);
  assert.deepEqual(await names(devNorth), ["Wiki", "Mail", "Later", "Team mail"]);
  await promptly(Promise.all(onlookers.map(({ ended }) => ended)), "A block for everyone");
  // Another one with the role changes it like any other.
  const theirs = await added(await edit(north, given.block, { paint: "slate" }));
  assert.deepEqual(theirs.block, {
    ...{ ...given.block, paint: "slate", version: theirs.position },
  });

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
  // Of the one that everyone has now, they have heard nothing from before.
  const shape = (block: Block) => Object.keys(block).toSorted();
  for (const place of [north, camNorth, beaNorth]) {
    const { changes } = await batch(ask(place, 0, false));
    const told = JSON.stringify([
      ...[await list(place), changes, onlookers.map(({ bytes }) => bytes())],
    ]);
    for (const earlier of ["Kept as a draft", "draft.example", adding, renaming])
      assert(!told.includes(earlier), `Someone else was told what it was: ${earlier}`);
    assert(!told.includes(devNorth.context.membership_id), "They were told whose it was");
    const about = changes.filter((c) => "block" in c && c.block.block_id === given.block.block_id);
    assert.deepEqual(about, [given, theirs]);
    assert.deepEqual(shape(given.block), shape(latest));
  }
  // Everyone else counts the positions, and none is missing.
  const all = await batch(ask(devNorth, 0, false));
  assert.equal(all.position, theirs.position);
  assert(theirs.position > owners.position);
  assert.deepEqual(
    all.changes.map((change) => change.position),
    [
      ...[wiki.version, shared.position, drafted.position, ready.position],
      ...[latest.version, given.position, theirs.position],
    ],
  );

  // The history is never deleted. It holds nothing that says what any of them was: no word, no
  // digest of one, and the same for two that are quite different. Its indexes hold no more than it.
  const history = database.sql("SELECT c::text FROM changes c ORDER BY position");
  for (const trace of traces([
    ...["Kept to Cam", "Kept and renamed", "Kept briefly", "Kept otherwise", "Kept to Bea"],
    ...["https://kept.example/cam", "https://renamed.example/", "Kept to Alex"],
    ...["Kept as a draft", "https://draft.example/dev"],
  ]))
    assert(!history.includes(trace), `The history holds ${trace}`);
  for (const part of ["Kept", "kept.example", "renamed.example", "draft.example"])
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
  assert.deepEqual(
    together.map(({ status }) => status).toSorted((a, b) => a - b),
    [200, 409],
  );

  // Someone who loses the Admin role keeps theirs, and can still change it.
  const asDev = await added(await add(devNorth, { ...secret, name: "Kept to Dev" }));
  database.sql(
    `UPDATE memberships SET role = 'viewer' WHERE id = '${devNorth.context.membership_id}'`,
  );
  const kept = await added(await edit(devNorth, asDev.block, { name: "Kept by Dev" }));
  const everyones = ["Wiki", "Mail", "Later", "Team mail"];
  assert.deepEqual(await names(devNorth), [...everyones, "Kept by Dev"]);
  await expect(await share(devNorth, kept.block), 403, forbidden);
  await expect(await remove(devNorth, kept.block), 200);
  // What they gave everyone is no longer theirs in any way.
  await expect(await edit(devNorth, theirs.block, { name: "Taken" }), 403, forbidden);
  await expect(await remove(devNorth, theirs.block), 403, forbidden);
  await expect(await share(devNorth, ready.block, sharing), 403, forbidden);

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
    assert.deepEqual(await names(place), everyones);
    // The operation from before is nothing to a new membership.
    if (username === "cam") await expect(await add(place, secret, operation), 409, reused);
  }
  // Dev goes too, and what they gave everyone stays until someone with the role removes it.
  await expect(await north.remove(members.find(({ username }) => username === "dev")!), 204);
  assert.deepEqual(await names(north), ["Wiki", "Mail", "Kept to Alex", "Later", "Team mail"]);
  await expect(await remove(north, theirs.block), 200);
  assert.doesNotMatch(
    database.dump(),
    /Kept (to|by) (Cam|Bea|Dev)|Kept (one|two|and|as)|(renamed|draft)\.example/,
  );
  await running.stop();
}

/** An Editor and a Viewer use their own blocks, each on two devices, while the Owner looks on. */
export async function browserPersonal(database: Postgres, browser: Browser) {
  const { running, instance_id } = await seedTeam(database, "personal-browser");
  const alex = await signIn(running.url, instance_id, "alex");
  const north = await alex.enter("North");
  await added(await add(north, { ...crm, name: "Wiki" }));
  database.sql(`INSERT INTO memberships (workspace_id, account_id, role)
    SELECT '${north.context.workspace_id}', id, 'viewer' FROM accounts WHERE username = 'bea'`);
  const origin = await webOrigin("127.0.0.1", running.url);
  const address = `${origin}/instances/${instance_id}/workspaces/${north.context.workspace_id}`;
  const open = (username: string, phone = false) =>
    visit(
      ...([browser, address, "North", username] as const),
      phone ? { width: 430, height: 800 } : { width: 1200, height: 768 },
    );
  const tile = ({ button }: Visitor, name: string) =>
    button(`${name}, opens mail.example outside Snowblocks, personal`);
  const owner = await open("alex");

  await Promise.all(
    ["cam", "bea"].map(async (username) => {
      const [desk, phone] = await Promise.all([open(username), open(username, true)]);
      const name = (at: Visitor) => at.page.getByLabel("Name", { exact: true });
      const [first, desks, phones] = ["Letters", "Desk mail", "Phone mail"].map(
        (one) => `${one} of ${username}`,
      ) as [string, string, string];

      // They add one and the answer is lost. Trying again does not make another.
      await desk.button("Add a block").press("Enter");
      await name(desk).fill(first);
      await desk.page.getByLabel("Web address").fill("mail.example/" + username);
      await nextRequest(desk.page, "**/blocks/add").losesReply();
      await desk.button("Add block").press("Enter");
      await desk.says(`Could not confirm that ${first} was added.`);
      await desk.button("Try again").press("Enter");
      await desk.heading(first);
      await desk.page.locator("#sheet").getByText("Personal", { exact: true }).waitFor();
      // It is on their phone, once.
      await phone.menu();
      await tile(phone, first).tap();
      await phone.page.locator("#sheet").getByText("Personal", { exact: true }).waitFor();

      // Both devices give it another name. The later one is shown both, and decides.
      await phone.button("Edit").tap();
      await name(phone).fill(phones);
      await desk.button("Edit").press("Enter");
      await name(desk).fill(desks);
      await name(desk).press("Enter");
      await tile(desk, desks).waitFor();
      const conflict = phone.page.locator('[data-conflict="name"]');
      await conflict.getByText(desks).waitFor();
      assert.equal(await name(phone).inputValue(), phones);
      await phone.button("Keep my name").tap();
      await phone.button("Save").tap();
      await tile(desk, phones).waitFor();

      // Two devices that miss each other and change different things both keep what they changed.
      const back = await cutOff(desk.page);
      await phone.button("Edit").tap();
      await phone.page.getByRole("radio", { name: "Slate" }).press("Space");
      const coloured = phone.page.waitForResponse("**/blocks/edit");
      await phone.button("Save").tap();
      assert.equal((await coloured).status(), 200);
      await desk.button("Edit").press("Enter");
      await name(desk).fill(desks);
      await name(desk).press("Enter");
      await back();
      const place = await (await signIn(running.url, instance_id, username)).enter("North");
      const isSo = async () => (await list(place)).blocks.find((block) => block.personal);
      for (let waited = 0; (await isSo())?.name !== desks; waited += 50) {
        assert(waited < 8000, "The name was not saved");
        await delay(50);
      }
      assert.partialDeepStrictEqual(await isSo(), { name: desks, paint: "slate" });

      // Removed from its tile on one device, it is gone from the other.
      await tile(desk, desks).press("Shift+F10");
      await desk.page.getByRole("menuitem", { name: "Remove…" }).waitFor();
      assert.equal(await desk.page.getByRole("menuitem", { name: /rail|workspace/ }).count(), 1);
      await delay(100);
      await desk.page.getByRole("menuitem", { name: "Remove…" }).press("Enter");
      const sure = desk.page.getByRole("alertdialog", { name: `Remove ${desks}?` });
      await sure.getByRole("button", { name: "Remove" }).press("Enter");
      await phone.page.getByRole("heading", { name: "Block unavailable" }).waitFor();
      assert.equal(await tile(desk, desks).count(), 0);
      await Promise.all([desk, phone].map(({ context }) => context.close()));
    }),
  );

  // The Owner is asked who gets a new one, and has had no sign of the others.
  await owner.button("Add a block").press("Enter");
  await owner.page.getByText("Just me", { exact: true }).click();
  await owner.page.getByLabel("Name", { exact: true }).fill("Letters of alex");
  await owner.page.getByLabel("Web address").fill("mail.example/alex");
  await owner.button("Add block").press("Enter");
  await tile(owner, "Letters of alex").waitFor();
  assert.doesNotMatch(await owner.page.content(), / of (cam|bea)/);
  assert.deepEqual(
    (await list(north)).blocks.map((block) => [block.name, block.personal]),
    [
      ["Wiki", false],
      ["Letters of alex", true],
    ],
  );
  await owner.context.close();
  await running.stop();
}

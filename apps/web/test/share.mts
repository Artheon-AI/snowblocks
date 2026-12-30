// An Admin gives everyone blocks of theirs. On both of their devices nothing moves, and for
// everyone else it is a new block at the end.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import type { Browser } from "playwright";

import { readRail, watchRails } from "./arrange.mts";
import { edit, share } from "./block-edits.mts";
import { add, added, sales, visit, type Block, type Place, type Visitor } from "./blocks.mts";
import type { Layout } from "./layout.mts";
import { nextRequest, webOrigin } from "./support.mts";
import { expect, seedTeam, signIn } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

const list = async (place: Place) =>
  JSON.parse(await expect(await place.send("blocks", { workspace: place.context }), 200)) as {
    position: number;
    blocks: Block[];
    layout: Layout;
  };

export async function browserShare(database: Postgres, browser: Browser) {
  const { running, instance_id } = await seedTeam(database, "share-browser");
  const [alex, dev, cam] = await Promise.all(
    ["alex", "dev", "cam"].map(async (username) =>
      (await signIn(running.url, instance_id, username)).enter("North"),
    ),
  );
  const block = async (place: Place, name: string, personal = false) =>
    (await added(await add(place, { ...sales, name, personal }))).block;
  // Dev never arranged this rail, so no layout says that Mail is in the middle of it.
  await block(alex!, "Wiki");
  const mail = await block(dev!, "Draft", true);
  await added(await edit(dev!, mail, { name: "Mail" }));
  await block(alex!, "Docs");
  await block(dev!, "Notes", true);
  await block(dev!, "Diary", true);
  await block(cam!, "Letters", true);
  const origin = await webOrigin("127.0.0.1", running.url);
  const address = `${origin}/instances/${instance_id}/workspaces/${dev!.context.workspace_id}`;
  const open = async (username: string, phone = false) => {
    const size = phone ? { width: 430, height: 800 } : { width: 1200, height: 768 };
    const visitor = await visit(browser, address, "North", username, size);
    if (phone) await visitor.menu();
    return visitor;
  };
  const [desk, phone, others] = [await open("dev"), await open("dev", true), await open("cam")];
  /** Whoever `visitor` is, and on which device, the rail is this. */
  async function shows({ page }: Visitor, rail: string) {
    let last = "";
    for (let waited = 0; waited < 6000; waited += 25) {
      last = await page.evaluate(readRail);
      if (last === rail) return;
      await delay(25);
    }
    assert.equal(last, rail);
  }
  const both = (rail: string) => Promise.all([desk, phone].map((device) => shows(device, rail)));
  const tile = ({ button }: Visitor, name: string) =>
    button(new RegExp(`^${name}, (opens .+ outside Snowblocks|close folder|folder of)`));
  async function choose(visitor: Visitor, name: string, ...items: string[]) {
    await tile(visitor, name).focus();
    await tile(visitor, name).press("Shift+F10");
    for (const one of items) {
      await delay(100);
      await visitor.page.getByRole("menuitem", { name: one, exact: true }).last().press("Enter");
    }
  }
  /** What the menu of a tile offers to do with the block itself. */
  async function offers(visitor: Visitor, name: string) {
    await choose(visitor, name);
    const all = visitor.page.getByRole("group", { name: "Change" }).getByRole("menuitem");
    await all.first().waitFor();
    const said = await all.allInnerTexts();
    await visitor.page.keyboard.press("Escape");
    await all.first().waitFor({ state: "hidden" });
    return said;
  }
  const question = ({ page }: Visitor, name: string) =>
    page.getByRole("alertdialog", { name: `Share ${name} with everyone?` });
  const press = (visitor: Visitor, name: string, what: string) =>
    question(visitor, name).getByRole("button", { name: what, exact: true }).press("Enter");

  await both("Wiki Mail Docs Notes Diary");
  await shows(others, "Wiki Docs Letters");
  const rails = [await watchRails(desk.page), await watchRails(phone.page)];
  assert.deepEqual(await offers(desk, "Mail"), ["Edit…", "Share with everyone…", "Remove…"]);
  assert.deepEqual(await offers(desk, "Wiki"), [
    "Edit…",
    "Remove from my rail",
    "Remove from workspace…",
  ]);
  assert.deepEqual(await offers(others, "Letters"), ["Edit…", "Remove…"]);

  // From the middle of the rail. It asks first. Every answer on the way is lost once.
  await choose(desk, "Mail", "Share with everyone…");
  await question(desk, "Mail")
    .getByText(
      "It joins the end of every rail in North and belongs to the workspace from then on. You cannot make it personal again.",
    )
    .waitFor();
  const { position } = await list(dev!);
  const unconfirmed = question(desk, "Mail").getByText(
    "Could not confirm that Mail was shared. Try again.",
  );
  await nextRequest(desk.page, "**/layout").neverArrives();
  await press(desk, "Mail", "Share");
  await unconfirmed.waitFor();
  assert.equal((await list(dev!)).position, position, "It was shared without its place");
  await nextRequest(desk.page, "**/blocks/share").losesReply();
  await press(desk, "Mail", "Try again");
  // The feed tells it, or else the person asks again. Both end the question.
  await Promise.race([
    question(desk, "Mail").waitFor({ state: "detached" }),
    unconfirmed.waitFor().then(() => press(desk, "Mail", "Try again")),
  ]).catch(() => undefined);
  await question(desk, "Mail").waitFor({ state: "detached" });
  await shows(others, "Wiki Docs Letters Mail");
  // Its place, and the block. Nothing was done twice.
  assert.equal((await list(dev!)).position, position + 2);
  assert.equal(await desk.page.locator("[data-notices] section").count(), 0);
  assert.deepEqual(await offers(desk, "Mail"), [
    "Edit…",
    "Remove from my rail",
    "Remove from workspace…",
  ]);

  // From a folder, on the page of the block and on the other device.
  await both("Wiki Mail Docs Notes Diary");
  for (const read of rails)
    assert.deepEqual(await read(), ["Wiki Mail Docs Notes Diary"], "The rail moved on the way");
  await choose(desk, "Notes", "Move to", "Create a folder");
  await choose(desk, "Diary", "Move to", "Move to the top");
  await shows(desk, "Diary Wiki Mail Docs [New folder: Notes]");
  await phone.button("New folder, folder of 1 block").tap();
  await shows(phone, "Diary Wiki Mail Docs [New folder: Notes]");
  await tile(phone, "Notes").tap();
  await phone.page.locator("#sheet").getByText("Personal", { exact: true }).waitFor();
  await phone.button("Share with everyone").tap();
  await press(phone, "Notes", "Share");
  await question(phone, "Notes").waitFor({ state: "detached" });
  await phone.page
    .locator("#sheet")
    .getByText("Personal", { exact: true })
    .waitFor({ state: "detached" });
  assert.equal(await phone.button("Share with everyone").count(), 0);
  await phone.menu();
  await shows(others, "Wiki Docs Letters Mail Notes");
  await both("Diary Wiki Mail Docs [New folder: Notes]");
  assert.doesNotMatch(await others.page.content(), /Draft|Diary/);

  // It is one like any other now. Dev takes it off this rail, and it stays on the others.
  await choose(desk, "Mail", "Remove from my rail");
  await both("Diary Wiki Docs [New folder: Notes]");
  await shows(others, "Wiki Docs Letters Mail Notes");
  // A reset puts everyone's blocks back in the order they came to everyone, and Dev's own last.
  await choose(desk, "Docs", "Move to", "Move to the top");
  await both("Docs Diary Wiki [New folder: Notes]");
  await choose(desk, "Docs", "Reset your rail…");
  await desk.page
    .getByRole("alertdialog")
    .getByRole("button", { name: /^Reset/ })
    .press("Enter");
  await both("Wiki Docs Mail Notes Diary");
  await shows(others, "Wiki Docs Letters Mail Notes");

  // Someone who loses the role while they are asked keeps the block for themselves.
  await choose(desk, "Diary", "Share with everyone…");
  await question(desk, "Diary").waitFor();
  database.sql(`UPDATE memberships SET role = 'editor' WHERE id = '${dev!.context.membership_id}'`);
  await press(desk, "Diary", "Share");
  await desk.says("Only the Owner and Admins can share a block with everyone in North.");
  // The lost role can be known before the answer is, and until then nothing closes the question.
  await question(desk, "Diary").locator("button:enabled", { hasText: "Close" }).waitFor();
  await press(desk, "Diary", "Close");
  assert.deepEqual(await offers(desk, "Diary"), ["Edit…", "Remove…"]);
  await both("Wiki Docs Mail Notes Diary");
  await shows(others, "Wiki Docs Letters Mail Notes");
  assert.equal((await list(dev!)).blocks.find(({ name }) => name === "Diary")?.personal, true);

  // What someone types or is asked about a block of theirs is asked again if everyone gets it
  // meanwhile, here from another device.
  database.sql(`UPDATE memberships SET role = 'admin' WHERE id = '${dev!.context.membership_id}'`);
  const errands = await block(dev!, "Errands", true);
  await choose(desk, "Errands", "Edit…");
  const field = desk.page.getByLabel("Name", { exact: true });
  await field.fill("Private thoughts");
  await added(await share(dev!, errands));
  await desk.says("Everyone in North has this block now, and would see your changes.");
  assert.equal(await field.inputValue(), "Private thoughts");
  await desk.button("Save for everyone").waitFor();
  await desk.button("Cancel").press("Enter");
  const chores = await block(dev!, "Chores", true);
  await choose(desk, "Chores", "Remove…");
  await desk.page.getByRole("alertdialog", { name: "Remove Chores?" }).waitFor();
  await added(await share(dev!, chores));
  await desk.says("Everyone in North has this block now.");
  await desk.button("Remove for everyone").waitFor();
  await desk.button("Cancel").press("Enter");
  await shows(others, "Wiki Docs Letters Mail Notes Errands Chores");
  assert.doesNotMatch(await others.page.content(), /Private thoughts/);
  await Promise.all([desk, phone, others].map(({ context }) => context.close()));
  await running.stop();
}

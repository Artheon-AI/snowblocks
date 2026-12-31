// Three people at the page with all notes: one looks for old ones, one writes on a phone, and one
// only reads. What one does shows with the others, and nobody loses their place or their words.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import { webkit, type Browser, type Page } from "playwright";

import { visit } from "./blocks.mts";
import { renameContact, saveContacts } from "./contacts.mts";
import { webOrigin } from "./support.mts";
import { expect, seedTeam, signIn, type Member } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

const desktop = { width: 1280, height: 800 };
const phone = { width: 390, height: 844 };
/** More than a list gives at once. */
const NOTES = 260;

/** The page with all notes, as somebody sees it. */
function notesOf(page: Page) {
  const list = page.getByRole("list", { name: "Notes", exact: true });
  const search = page.getByRole("searchbox", { name: "Search notes" });
  const until = async (about: string, is: () => Promise<boolean>) => {
    for (const end = Date.now() + 10_000; !(await is()); await delay(50))
      assert(Date.now() < end, `It never came: ${about}`);
  };
  const title = () => page.getByRole("textbox", { name: "Title" }).inputValue();
  return {
    ...{ page, list, search, until, title },
    row: (name: string) => list.getByRole("button").filter({ hasText: name }),
    counts: (count: string) =>
      page.locator("#sheet [role=status]", { hasText: new RegExp(`^${count}$`) }).waitFor(),
    opens: (name: string) => until(`${name} is open`, async () => (await title()) === name),
    /** How far the list is scrolled. */
    top: () => list.evaluate((one) => one.closest("[data-scrolls]")!.scrollTop),
  };
}

export async function browserAllNotes(database: Postgres, chromium: Browser) {
  const { running, instance_id } = await seedTeam(database, "all-notes");
  const [north, camNorth] = await Promise.all(
    ["alex", "cam"].map(async (who) =>
      (await signIn(running.url, instance_id, who)).enter("North"),
    ),
  );
  assert(north && camNorth);
  const members = JSON.parse(await expect(await north.list(), 200)) as Member[];
  const reader = members.find(({ username }) => username === "dev")!;
  await expect(await north.change(reader, "viewer"), 204);

  const [ida, berg] = [crypto.randomUUID(), crypto.randomUUID()];
  const note = (add: object) => ({ kind: "note", id: crypto.randomUUID(), add });
  const old = note({
    title: "First visit",
    text: `${"Nothing much. ".repeat(20)}They keep the lighthouse for the winter.`,
    about: [{ kind: "contact", id: ida }],
  });
  await expect(
    await saveContacts(north, [
      { kind: "company", id: berg, add: { name: "Berg" } },
      { id: ida, add: { first_name: "Ida", companies: [{ id: berg }] } },
      old,
    ] as never),
    200,
  );
  const many = Array.from({ length: NOTES }, (_, at) => note({ title: `Note ${String(at)}` }));
  await expect(await saveContacts(north, many as never), 200);
  const cams = note({ title: "From cam", text: "They want the lighthouse too." });
  await expect(await saveContacts(camNorth, [cams] as never), 200);

  const origin = await webOrigin("127.0.0.1", running.url);
  const at = `${origin}/instances/${instance_id}/workspaces/${north.context.workspace_id}`;
  const address = (id: string) => `${at}?page=record-note-${id}`;
  const safari = await webkit.launch();
  try {
    const [forAlex, forDev, forCam] = await Promise.all([
      visit(chromium, at, "North", "alex", desktop),
      visit(chromium, at, "North", "dev", desktop),
      visit(safari, at, "North", "cam", phone),
    ]);
    const [alex, dev, cam] = [forAlex, forDev, forCam].map(({ page }) => notesOf(page)) as [
      ReturnType<typeof notesOf>,
      ReturnType<typeof notesOf>,
      ReturnType<typeof notesOf>,
    ];

    // The old one is found by a word in its middle, by its writer, and by the company of whom it is
    // about, under the name that the contact has today.
    await alex.page.goto(`${at}?page=crm-notes`);
    await alex.counts(String(NOTES + 2));
    await alex.opens("From cam");
    // One without a letter is nowhere after a reload, and nobody is told of it.
    await alex.page.getByRole("button", { name: "New note" }).click();
    await alex.opens("");
    await alex.page.reload();
    await alex.opens("From cam");
    await alex.counts(String(NOTES + 2));
    await alex.search.fill("lighthouse");
    await alex.counts(`2 of ${String(NOTES + 2)}`);
    await alex.row("First visit").getByText("…").waitFor();
    await alex.page.getByRole("button", { name: "By anyone" }).click();
    await alex.page.getByRole("menuitemradio", { name: "alex" }).click();
    await alex.counts(`1 of ${String(NOTES + 2)}`);
    await alex.opens("First visit");
    await expect(await renameContact(north, ida, "Frida"), 200);
    await alex.row("First visit").getByText("Frida").waitFor();
    await alex.search.fill("frida");
    await alex.counts(`1 of ${String(NOTES + 2)}`);
    // Its writer is found by name too, together with a word of the text.
    await alex.search.fill("winter alex");
    await alex.row("First visit").waitFor();
    await alex.search.fill("");
    await alex.page.getByRole("combobox", { name: "About anything" }).click();
    await alex.page.keyboard.type("berg");
    await alex.page.getByRole("option", { name: /Berg/ }).filter({ hasNotText: "Frida" }).click();
    await alex.counts(`1 of ${String(NOTES + 2)}`);

    // Back from its record everything is as it was. A reload keeps the note and shows all others.
    await alex.page.getByRole("link", { name: "Frida" }).first().click();
    await alex.page.getByRole("heading", { name: "Frida", exact: true }).waitFor();
    await alex.page.goBack();
    await alex.counts(`1 of ${String(NOTES + 2)}`);
    await alex.opens("First visit");
    assert.equal(alex.page.url(), address(old.id));
    await alex.page.reload();
    await alex.counts(String(NOTES + 2));
    await alex.opens("First visit");

    // Whoever only reads comes to the same note with its address, and has nothing to change it.
    await dev.page.goto(address(old.id));
    await dev.counts(String(NOTES + 2));
    await dev.page.getByText("They keep the lighthouse for the winter.").last().waitFor();
    assert.equal(await dev.page.getByRole("button", { name: "New note" }).count(), 0);
    assert.equal(await dev.page.locator("#sheet").getByRole("toolbar").count(), 0);

    // On a phone somebody goes far down, reads one, and is back at the same place.
    await cam.page.goto(`${at}?page=crm-notes`);
    await cam.row("Note ").first().waitFor();
    const box = cam.page.locator("[data-scrolls]");
    await box.evaluate((one) => one.scrollTo({ top: 3000 }));
    const seen = cam.list.locator("[data-spot]");
    await cam.until("rows far down", async () => (await cam.top()) === 3000);
    await delay(300);
    const some = await seen.evaluateAll(
      (all) =>
        all.find((one) => {
          const { top, bottom } = one.getBoundingClientRect();
          return top > 300 && bottom < 700 && one.textContent?.includes("Note ");
        })?.dataset["spot"],
    );
    const top = await cam.top();
    await cam.list.locator(`[data-spot="${some!}"]`).tap();
    await cam.page.getByRole("button", { name: "All notes" }).tap();
    await cam.until("the same place", async () => Math.abs((await cam.top()) - top) < 3);

    // They begin one. It comes in above, and whoever reads far down stays where they are.
    await dev.list.evaluate((one) => one.closest("[data-scrolls]")!.scrollTo({ top: 2000 }));
    await dev.until("scrolled", async () => (await dev.top()) === 2000);
    await cam.page.getByRole("button", { name: "New note" }).tap();
    await cam.page.getByRole("textbox", { name: "Title" }).fill("On the way");
    await dev.counts(String(NOTES + 3));
    await alex.row("On the way").waitFor();
    await alex.opens("First visit");
    assert.equal(dev.page.url(), address(old.id));

    // Alex writes without a connection, and meanwhile the note is erased.
    const text = alex.page.getByRole("textbox", { name: "Note", exact: true });
    await alex.page.context().setOffline(true);
    await text.locator("p").last().click();
    await alex.page.keyboard.press("End");
    await alex.page.keyboard.type(" Call before noon.");
    await alex.page.getByText("Not saved yet").first().waitFor();
    await expect(
      await saveContacts(camNorth, [{ kind: "note", id: old.id, trash: true }] as never),
      200,
    );
    await dev.page.getByText("This note is in the trash.").waitFor();
    const erase = { workspace: camNorth.context, operation_id: crypto.randomUUID() };
    await expect(
      await north.send("records/erase", { ...erase, workspace: north.context, ids: [old.id] }),
      200,
    );
    await dev.page.getByText("This note is not here any more, or it never was.").waitFor();
    await alex.page.context().setOffline(false);
    const left = alex.page.getByRole("group", { name: "What you wrote in an erased note" });
    await left.getByText("Call before noon.").waitFor({ timeout: 20_000 });
    await alex.page.reload();
    await left.getByText("Call before noon.").waitFor({ timeout: 20_000 });
    // It waits for them on the page also when they come back from elsewhere.
    await alex.page.goto(`${at}?page=crm-notes`);
    await left.getByText("Call before noon.").waitFor();
    await alex.counts(String(NOTES + 2));
    await left.getByRole("button", { name: "Discard" }).click();
    await left.waitFor({ state: "detached" });
    await Promise.all([alex, dev, cam].map(({ page }) => page.context().close()));
  } finally {
    await safari.close();
  }
  await running.stop();
}

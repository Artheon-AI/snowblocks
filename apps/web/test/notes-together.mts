// Two people write in one note, one of them in WebKit and there also as on a phone. Connections and
// answers get lost, and nobody loses a word.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import { webkit, type Browser } from "playwright";

import { connected } from "./agent-program.mts";
import { visit, type Place } from "./blocks.mts";
import { saveContacts } from "./contacts.mts";
import { nextRequest, webOrigin } from "./support.mts";
import { expect, seedTeam, signIn, type Member } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

/** So long both write at once. One is without a connection for the half of it. */
const SECONDS = Number(process.env.NOTES_SECONDS ?? 12);
const desktop = { width: 1280, height: 800 };
const phone = { width: 390, height: 844 };
const save = /\/records\/save$/;

/** Somebody at the notes of this contact. */
async function writer(browser: Browser, address: string, who: string, view: typeof desktop) {
  const [home] = address.split("?");
  const { page, context, button } = await visit(browser, home!, "North", who, view);
  await page.goto(address);
  const open = async () => {
    const notes = page.getByRole("tab", { name: /^Notes/ });
    const isOpen = async () => {
      const part = page.locator("#sheet").getByRole("tab", { selected: true });
      return (await part.innerText()).startsWith("Notes");
    };
    if (view !== phone) await notes.click();
    else if (!(await isOpen())) {
      // There is no room for them in the row. They leave it once their number is there, and the
      // button moves with that.
      await notes.waitFor({ state: "detached" });
      await button(/ more tabs$/).click();
      await page.getByRole("menuitem", { name: /^Notes/ }).click();
    }
    await text.waitFor();
  };
  const text = page.getByRole("textbox", { name: "Note", exact: true });
  await open();
  return {
    ...{ page, context, button, text, open },
    /** Its lines, as they stand there without what is asked below them. */
    lines: () =>
      text.evaluate((note) =>
        [...note.querySelectorAll(":scope > :is(p, h2, h3), :scope > * > li")].map((line) =>
          (line.textContent ?? "").trim(),
        ),
      ),
    /** Put the cursor at the end of the line that has these words. */
    async at(words: string) {
      await text.locator("p", { hasText: words }).last().click();
      await page.keyboard.press(process.platform === "darwin" ? "Meta+ArrowRight" : "End");
    },
    type: (words: string) => page.keyboard.type(words),
  };
}
type Writer = Awaited<ReturnType<typeof writer>>;

const until = async (about: string, is: () => Promise<boolean>, ms = 15_000) => {
  for (const end = Date.now() + ms; !(await is()); await delay(50))
    assert(Date.now() < end, `It never came: ${about}`);
};
const words = (text: string) => (text.match(/\b[ac]\d+\b/g) ?? []).toSorted();

const operation = (north: Place) => ({
  workspace: north.context,
  operation_id: crypto.randomUUID(),
});
async function change(north: Place, change: object) {
  await expect(await north.send("records/save", { ...operation(north), records: [change] }), 200);
}
/** A new contact with one note. */
async function noteAbout(north: Place, last_name: string, text: string) {
  const [contact, note] = [crypto.randomUUID(), crypto.randomUUID()];
  await expect(
    await saveContacts(north, [{ id: contact, add: { first_name: "Ines", last_name } }]),
    200,
  );
  const about = [{ kind: "contact", id: contact }];
  await change(north, { kind: "note", id: note, add: { title: "Call", text, about } });
  return { contact, note };
}

async function together(
  north: Place,
  address: (id: string) => string,
  all: [Browser, Browser],
  view: typeof desktop,
  name: string,
) {
  const start = "Alex begins\n\nThe middle\n\nCam begins";
  const { contact, note } = await noteAbout(north, name, start);
  const saved = async () => {
    const read = await expect(
      await north.send("records/read", { workspace: north.context, ids: [note] }),
      200,
    );
    return (JSON.parse(read) as { records: { text: string; title: string }[] }).records[0]!;
  };
  /** Both see what is saved, and nothing waits. */
  const same = async (...people: Writer[]) => {
    const lines = async (one: Writer) => (await one.lines()).filter(Boolean).join("\n");
    let last = "";
    await until(`${name}: the same for everybody`, async () => {
      const [is, ...others] = [
        (await saved()).text.split("\n").filter(Boolean).join("\n"),
        ...(await Promise.all(people.map(lines))),
      ];
      last = JSON.stringify([is, ...others]);
      const waits = await Promise.all(
        people.map(({ page }) =>
          page.evaluate(() => Object.keys(localStorage).join().includes("snowblocks:writing")),
        ),
      );
      return others.every((one) => one === is) && !waits.includes(true);
    }).catch((error: Error) => assert.fail(`${error.message}\n${last}`));
    return saved();
  };
  const [alex, cam] = await Promise.all([
    writer(all[0], address(contact), "alex", desktop),
    writer(all[1], address(contact), "cam", view),
  ]);

  // Both write at once, each on lines of their own.
  await alex.at("Alex begins");
  await cam.at("Cam begins");
  const typed: string[] = [];
  const end = Date.now() + SECONDS * 1000;
  const writes = async ({ type, page }: Writer, letter: string) => {
    for (let at = 0; Date.now() < end; at++) {
      const word = `${letter}${String(at)}`;
      typed.push(word);
      const isNext = at % 7 === 6;
      if (isNext) await page.keyboard.press("Enter");
      await type(isNext ? word : ` ${word}`);
      // Somebody rests now and then, and then it is saved.
      await delay(at % 9 === 8 ? 2_300 : 120);
    }
  };
  const goes = async () => {
    await delay(SECONDS * 250);
    await cam.context.setOffline(true);
    await delay(SECONDS * 250);
    await cam.page.getByText("Not saved yet").waitFor();
    await delay(SECONDS * 250);
    await cam.context.setOffline(false);
  };
  await Promise.all([writes(alex, "a"), writes(cam, "c"), goes()]);
  const minute = await same(alex, cam);
  assert.deepEqual(words(minute.text), typed.toSorted(), name);
  assert.equal(await cam.page.getByText("Not saved yet").count(), 0);

  // The same line, answered in each of the three ways, while the other one goes on.
  for (const [at, [choice, result]] of [
    ["Use saved", ["The middle one"]],
    ["Keep mine", ["The middle one mine"]],
    ["Keep both", ["The middle one mine theirs2", "The middle one mine mine2"]],
  ].entries() as unknown as [number, [string, string[]]][]) {
    const mine = [" nothing", " mine", " mine2"][at]!;
    const theirs = [" one", " theirs", " theirs2"][at]!;
    await cam.context.setOffline(true);
    await cam.at("The middle");
    await cam.type(mine);
    await alex.at("The middle");
    await alex.type(theirs);
    await until(`${name}: saved first`, async () => (await saved()).text.includes(theirs));
    await cam.context.setOffline(false);
    await cam.button(choice).waitFor({ timeout: 20_000 });
    // Nobody is held up: another line is saved while the question stands there.
    await cam.at("Cam begins");
    await cam.type(` q${String(at)}`);
    await until(`${name}: saved beside a question`, async () =>
      (await saved()).text.includes(` q${String(at)}`),
    );
    if (at === 1) {
      await cam.page.reload();
      await cam.open();
      await cam.button(choice).waitFor();
    }
    await cam.button(choice).click();
    await until(`${name}: ${choice}`, async () => {
      const lines = (await saved()).text
        .split("\n")
        .filter((line) => line.startsWith("The middle"));
      return JSON.stringify(lines) === JSON.stringify(result);
    });
    await same(alex, cam);
    assert.equal(await cam.button("Use saved").count(), 0);
  }

  // Nobody meets themselves after a lost answer.
  await nextRequest(cam.page, save).losesReply();
  await cam.at("Cam begins");
  await cam.type(" lost");
  await until(`${name}: arrived`, async () => (await saved()).text.includes(" lost"));
  await cam.type(" and found");
  const found = await same(alex, cam);
  assert.equal(found.text.match(/lost and found/g)?.length, 1);
  assert.equal(await cam.button("Use saved").count(), 0);

  // What others write comes in above, and the cursor stays in the middle of the word.
  await cam.at("Cam begins");
  await cam.type(" wo");
  return { alex, cam, saved, same, note, contact };
}

/** What cam wrote without a connection is still there to copy once the note or the access is gone. */
async function ends(north: Place, address: (id: string) => string, browser: Browser) {
  const erased = await noteAbout(north, "Erased", "Cam begins");
  const kept = await noteAbout(north, "Kept", "Cam begins");
  const cam = await writer(browser, address(erased.contact), "cam", phone);
  const writes = async () => {
    await cam.context.setOffline(true);
    await cam.at("Cam begins");
    await cam.type(" and goes on");
    await cam.page.getByText("Not saved yet").waitFor();
  };
  const isThere = async (region: string) => {
    const left = cam.page.getByRole("group", { name: region, exact: true });
    await left.getByText("Cam begins and goes on").waitFor({ timeout: 20_000 });
    await left.getByRole("button", { name: "Copy the text" }).waitFor();
    return left;
  };
  await writes();
  await change(north, { kind: "note", id: erased.note, trash: true });
  await expect(await north.send("records/erase", { ...operation(north), ids: [erased.note] }), 200);
  await cam.context.setOffline(false);
  const left = await isThere("What you wrote in an erased note");
  await left.getByRole("button", { name: "Discard" }).click();
  await left.waitFor({ state: "detached" });

  await cam.page.goto(address(kept.contact));
  await cam.open();
  await writes();
  const members = JSON.parse(await expect(await north.list(), 200)) as Member[];
  const member = members.find(({ username }) => username === "cam")!;
  await expect(await north.remove(member), 204);
  await cam.context.setOffline(false);
  await cam.page.getByText("Your access to this workspace ended").waitFor({ timeout: 20_000 });
  await isThere("What you wrote in a note");
  // It waits until they are done with it, also when the page is read again and a part of it is lost.
  await cam.page.route(/left-notes/, (route) => route.abort());
  await cam.page.reload();
  await cam.page.getByText("Could not load the notes that were not saved").waitFor();
  await cam.page.unroute(/left-notes/);
  await cam.button("Retry").click();
  const mine = await isThere("What you wrote in a note");
  await mine.getByRole("button", { name: "Discard" }).click();
  await mine.waitFor({ state: "detached" });
  const stays = () => Object.values(localStorage).join().includes("goes on");
  assert(!(await cam.page.evaluate(stays)), "Nothing stays once they are done with it");
  await cam.context.close();
}

export async function browserNotesTogether(database: Postgres, chromium: Browser) {
  const { running, instance_id } = await seedTeam(database, "notes-together");
  const { url } = running;
  const origin = await webOrigin("127.0.0.1", url);
  const signed = await signIn(url, instance_id, "alex");
  const north = await signed.enter("North");
  const at = `${origin}/instances/${instance_id}/workspaces/${north.context.workspace_id}`;
  const address = (id: string) => `${at}?page=record-contact-${id}`;
  const program = await connected(url, signed, "Helper");
  const agent = await program.connect();
  const safari = await webkit.launch();
  try {
    await Promise.all(
      (
        [
          ["Chromium", chromium, desktop],
          ["WebKit", safari, desktop],
          ["WebKit on a phone", safari, phone],
        ] as const
      ).map(async ([name, browser, view]) => {
        const { alex, cam, saved, same, note } = await together(
          north,
          address,
          [chromium, browser],
          view,
          name,
        );
        const { version } = JSON.parse(
          await expect(
            await north.send("records/read", { workspace: north.context, ids: [note] }),
            200,
          ),
        ).records[0] as { version: number };
        const { isError, structuredContent } = await agent.callTool({
          name: "record_edit",
          arguments: {
            workspace: "North",
            records: [
              { id: note, version, set: { text: `From the agent\n\n${(await saved()).text}` } },
            ],
          },
        });
        assert(!isError, JSON.stringify(structuredContent).slice(0, 500));
        await cam.text.getByText("From the agent").waitFor();
        await cam.type("rd");
        const all = await same(alex, cam);
        assert.match(all.text, / word$/m, name);
        assert.match(all.text, /^From the agent$/m, name);

        // Undo takes back only their own words, also after others wrote.
        await cam.page.keyboard.press(
          (await cam.page.evaluate(() => /Mac|iP/.test(navigator.platform)))
            ? "Meta+z"
            : "Control+z",
        );
        const undone = await same(alex, cam);
        assert.match(undone.text, /^From the agent$/m, name);
        assert.doesNotMatch(undone.text, / word$/m, name);

        // Whoever leaves in the middle of a word loses nothing.
        await cam.at("Cam begins");
        await cam.type(" half a sen");
        await cam.page.getByRole("tab", { name: "Overview" }).click();
        await until(`${name}: left`, async () => (await saved()).text.includes(" half a sen"));
        await cam.open();
        await same(alex, cam);

        // Letters that are still typed once the note is deleted are no keys of the page.
        await cam.at("Cam begins");
        await change(north, { kind: "note", id: note, trash: true });
        await cam.page.getByText("No notes yet").waitFor();
        await cam.type("nct");
        await cam.page.getByText("No notes yet").waitFor();
        assert.equal(await cam.page.getByRole("dialog").count(), 0, name);
        await Promise.all([alex, cam].map(({ context }) => context.close()));
      }),
    );
    await ends(north, address, safari);
  } finally {
    await safari.close();
  }
  await agent.close();
  await program.close();
  await running.stop();
}

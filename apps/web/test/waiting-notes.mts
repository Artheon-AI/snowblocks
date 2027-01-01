// What people write without a connection waits on their machine, in a real profile of a browser that
// is closed and opened again. Nobody loses a word, nothing is saved twice, and nobody else who uses
// the same machine sees any of it.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { chromium, webkit, type BrowserType, type Page, type Request } from "playwright";

import type { Place } from "./blocks.mts";
import { saveContacts } from "./contacts.mts";
import { webOrigin, workspacePassword } from "./support.mts";
import { expect, seedTeam, signIn, type Member } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

const save = /\/records\/save$/;
const until = async (about: string, is: () => Promise<boolean> | boolean, ms = 20_000) => {
  for (const end = Date.now() + ms; !(await is()); await delay(50))
    assert(Date.now() < end, `It never came: ${about}`);
};
const operation = (place: Place) => ({
  ...{ workspace: place.context, operation_id: crypto.randomUUID() },
});
async function change(place: Place, change: object) {
  await expect(await place.send("records/save", { ...operation(place), records: [change] }), 200);
}
type Note = { id: string; title?: string; text: string; version: number; about?: { id: string }[] };
/** What a colleague sees. */
function seenBy(place: Place) {
  const all = async () => {
    const answer = await place.send("records/list", { workspace: place.context, kind: "note" });
    return (JSON.parse(await expect(answer, 200)) as { records: Note[] }).records;
  };
  const note = async (id: string) => {
    const answer = await place.send("records/read", { workspace: place.context, ids: [id] });
    return (JSON.parse(await expect(answer, 200)) as { records: Note[] }).records[0]!;
  };
  return {
    all,
    note,
    called: async (title: string) => (await all()).filter((n) => n.title === title),
  };
}
/** A contact with one note. */
async function noteAbout(place: Place, last_name: string) {
  const [contact, note] = [crypto.randomUUID(), crypto.randomUUID()];
  const one = { id: contact, add: { first_name: "Ines", last_name } };
  await expect(await saveContacts(place, [one]), 200);
  const about = [{ kind: "contact", id: contact }];
  await change(place, { kind: "note", id: note, add: { title: last_name, text: "Begun", about } });
  return { contact, note };
}

/** The browser of one machine. Closing it ends every window, and the next one has the same profile. */
function machine(type: BrowserType, at: string) {
  const profile = mkdtempSync(path.join(tmpdir(), "snowblocks-waits-"));
  let open: Awaited<ReturnType<BrowserType["launchPersistentContext"]>> | undefined;
  const text = (page: Page) => page.getByRole("textbox", { name: "Note", exact: true });
  const windowOf = (page: Page) => page.getByRole("dialog", { name: "New note" });
  const show = async (page: Page, place = "") => {
    await page.goto(at + place);
    await page.locator("main").first().waitFor();
  };
  return {
    text,
    windowOf,
    show,
    async start(place = "", hears: (request: Request) => void = () => {}) {
      open = await type.launchPersistentContext(profile, {
        ...{ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" },
      });
      // Playwright then asks about every request, also the first one after another rule.
      await open.route("**/never-requested", (route) => route.abort());
      open.on("request", hears);
      const page = open.pages()[0] ?? (await open.newPage());
      page.setDefaultTimeout(10_000);
      await show(page, place);
      return page;
    },
    async another(place = "") {
      const page = await open!.newPage();
      page.setDefaultTimeout(10_000);
      await show(page, place);
      return page;
    },
    async signIn(page: Page, username: string) {
      await page.getByLabel("Username").fill(username);
      await page.getByLabel("Password", { exact: true }).fill(workspacePassword);
      await page.keyboard.press("Enter");
      await page.locator("#sheet").waitFor();
    },
    offline: (is: boolean) => open!.setOffline(is),
    async close() {
      await open?.close();
      open = undefined;
    },
    async end() {
      await open?.close();
      rmSync(profile, { recursive: true, force: true });
    },
  };
}
type Machine = ReturnType<typeof machine>;
/** Everything that a page of this address can read, whoever is signed in. */
const stored = (page: Page) =>
  page.evaluate(() =>
    JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]),
  );
const isKept = (page: Page) =>
  page.evaluate(() => Object.keys(localStorage).join().includes("writing"));
const ofContact = (id: string) => `?page=record-contact-${id}`;
async function toNotes(page: Page) {
  await page.getByRole("tab", { name: /^Notes/ }).click();
}
async function writeAt(one: Machine, page: Page, words: string) {
  await one.text(page).locator("p").last().click();
  await page.keyboard.press("End");
  await page.keyboard.type(words);
}
/** They choose "Log out" in the menu of their account. */
async function logOut(page: Page, username: string) {
  await page.getByRole("button", { name: `${username}, account menu` }).click();
  await page.getByRole("menuitem", { name: "Log out" }).click();
}
const question = (page: Page) => page.getByRole("alertdialog", { name: "Log out?" });

type Given = { one: Machine; north: Place; name: string; database: Postgres };

/** Written offline, then the browser is closed. It is there and saved once, beside what a colleague wrote. */
async function restarts({ one, north, name }: Given) {
  const sees = seenBy(north);
  const { contact, note } = await noteAbout(north, `${name} restarts`);
  /** What was asked about this note, letter by letter. */
  const sent: string[] = [];
  const hears = (request: Request) => {
    const body = request.postData() ?? "";
    if (save.test(request.url()) && body.includes(note)) sent.push(body);
  };
  let page = await one.start(ofContact(contact), hears);
  await one.signIn(page, "cam");
  await toNotes(page);
  await one.text(page).waitFor();

  // Arrived, and the answer is lost together with the page.
  let isFirst = true;
  await page.route(save, async (route) => {
    if (isFirst) {
      isFirst = false;
      await route.fetch();
    }
    await route.abort();
  });
  await writeAt(one, page, " arrived");
  await until(`${name}: arrived`, async () => (await sees.note(note)).text.includes("arrived"));
  await page.keyboard.type(" later");
  await one.offline(true);
  await page.keyboard.press("Escape");
  // And a new one, which only this machine knows of.
  await page.keyboard.press("c");
  await page.getByRole("textbox", { name: "Title of the note" }).last().waitFor();
  await page.keyboard.type(`${name} begun offline`);
  await page.keyboard.press("Enter");
  await page.keyboard.type("A first line");
  await until(`${name}: kept`, async () => (await stored(page)).includes("A first line"));
  await one.close();

  await change(north, {
    ...{ kind: "note", id: note, version: (await sees.note(note)).version },
    edit: [{ field: "text", saw: "Begun arrived", want: "From a colleague\n\nBegun arrived" }],
  });
  const before = new Set(sent.splice(0));
  // The workspace is enough. Nobody has to open the note.
  page = await one.start("", hears);
  await until(`${name}: sent after a new start`, async () => !(await isKept(page)));
  const all = await sees.called(`${name} begun offline`);
  assert.equal(all.length, 1, `${name}: saved once`);
  const begun = await sees.note(all[0]!.id);
  assert.deepEqual([begun.text, begun.about?.[0]?.id], ["A first line", contact]);
  assert.equal((await sees.note(note)).text, "From a colleague\n\nBegun arrived later");
  assert.deepEqual([...before], sent.slice(0, 1), `${name}: asked again with the very same`);
  return { note, contact };
}

/** A session that ends by itself keeps the words for the same person, and for nobody else. */
async function others({ one, north, name, database }: Given) {
  const sees = seenBy(north);
  const { contact, note } = await noteAbout(north, `${name} others`);
  const page = await one.start(ofContact(contact));
  await one.signIn(page, "cam");
  const writes = async (words: string) => {
    await one.show(page, ofContact(contact));
    await toNotes(page);
    await one.text(page).waitFor();
    await page.route(save, (route) => route.abort());
    await writeAt(one, page, words);
    await until(`${name}: kept`, async () => (await stored(page)).includes(words.trim()));
  };
  await writes(" a secret of cam");
  const cam = `(SELECT id FROM accounts WHERE username='cam')`;
  database.sql(`UPDATE sessions SET expires_at=now() WHERE account_id=${cam}`);
  await one.show(page);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page
    .getByText("Your session ended. Sign in again.")
    .or(page.getByLabel("Username"))
    .first()
    .waitFor();

  await one.signIn(page, "dev");
  await page.waitForTimeout(1_000);
  assert.doesNotMatch(await page.innerText("body"), /secret|not saved/, name);
  // Dev has nothing that waits, so nobody asks, and nobody says that somebody else has.
  await logOut(page, "dev");
  await page.getByLabel("Username").waitFor();
  assert.equal(await question(page).count(), 0);
  assert.doesNotMatch((await sees.note(note)).text, /secret/);

  await one.signIn(page, "cam");
  await until(`${name}: back`, async () =>
    (await sees.note(note)).text.includes("a secret of cam"),
  );
  await until(`${name}: gone from the machine`, async () => !(await isKept(page)));

  await writes(" given up");
  await logOut(page, "cam");
  await question(page)
    .getByText("1 note may not be saved. This device forgets it if you go on.")
    .waitFor();
  await question(page).getByRole("button", { name: "Cancel" }).click();
  assert((await stored(page)).includes("given up"));
  await page.keyboard.press("Escape");
  await logOut(page, "cam");
  await question(page).getByRole("button", { name: "Log out" }).click();
  await page.getByLabel("Username").waitFor();
  assert.doesNotMatch(await stored(page), /given up|writing/, `${name}: cleared`);
}

/** What was typed in "New note" is there again until it is added or given up. */
async function inWindow({ one, north, name }: Given) {
  const sees = seenBy(north);
  let page = await one.start("?page=crm-companies");
  await one.signIn(page, "cam");
  const open = async (at: Page) => {
    await at.getByRole("button", { name: "New in CRM" }).waitFor();
    // While Cancel closes the previous window, the shortcut still belongs to it.
    await at.locator('[role="dialog"]').waitFor({ state: "detached" });
    await at.keyboard.press("c");
    await one.text(at).waitFor();
    return one.windowOf(at);
  };
  const says = async (at: Page) =>
    [
      await one.windowOf(at).getByLabel("Title").inputValue(),
      (await one.text(at).innerText()).trim(),
    ].join("|");
  let dialog = await open(page);
  await page.keyboard.type(`${name} window`);
  await one.text(page).click();
  await page.keyboard.type("Typed in a call");
  // The first Esc leaves the text, and the next one closes.
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  assert(await dialog.isVisible());
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  await open(page);
  assert.equal(await says(page), `${name} window|Typed in a call`);
  // A selection that ends outside is no press outside.
  const box = (await one.text(page).boundingBox())!;
  await page.mouse.move(box.x + 60, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(20, box.y + 8, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  assert(await dialog.isVisible(), `${name}: still open after a selection`);
  // Another window of the same person begins with nothing and takes nothing away.
  const second = await one.another("?page=crm-companies");
  await open(second);
  assert.equal(await says(second), "|");
  await second.keyboard.type("Of the other");
  await page.bringToFront();
  await page.mouse.click(5, 5);
  await dialog.waitFor({ state: "detached" });
  assert.equal((await sees.called(`${name} window`)).length, 0, "Nobody has it before it is added");
  await one.close();

  page = await one.start("?page=crm-companies");
  dialog = await open(page);
  const first = await says(page);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await open(page);
  const then = await says(page);
  assert.deepEqual(
    new Set([first, then]),
    new Set([`${name} window|Typed in a call`, "Of the other|"]),
  );
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await open(page);
  assert.equal(await says(page), "|");
  // Added without a connection it waits like any other, and nobody says that it was added.
  await page.keyboard.type(`${name} added offline`);
  await one.offline(true);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.getByText("Note not saved yet").waitFor();
  assert.equal(await page.getByText("Note added").count(), 0);
  await one.offline(false);
  await until(
    `${name}: added`,
    async () => (await sees.called(`${name} added offline`)).length > 0,
  );
  await until(`${name}: nothing waits`, async () => !(await isKept(page)));
  assert.equal((await sees.called(`${name} added offline`)).length, 1);
}

/** Two windows write in the same note offline. One closes, then the browser does. */
async function twoWindows({ one, north, name }: Given) {
  const sees = seenBy(north);
  const { contact, note } = await noteAbout(north, `${name} windows`);
  const first = await one.start(ofContact(contact));
  await one.signIn(first, "cam");
  const second = await one.another(ofContact(contact));
  for (const page of [first, second]) {
    await toNotes(page);
    await one.text(page).waitFor();
  }
  await one.offline(true);
  await writeAt(one, first, "\nFrom the first");
  await second.bringToFront();
  await writeAt(one, second, "\nFrom the second");
  await until(`${name}: both kept`, async () => {
    const all = await stored(first);
    return all.includes("From the first") && all.includes("From the second");
  });
  await first.close();
  await second.waitForTimeout(500);
  assert((await stored(second)).includes("From the first"));
  await one.close();
  const page = await one.start(ofContact(contact));
  await until(`${name}: all of it`, async () => {
    const both = page.getByRole("button", { name: "Keep both" });
    if (await both.count()) await both.first().click();
    else if (!(await one.text(page).count())) await toNotes(page);
    const { text } = await sees.note(note);
    return text.includes("From the first") && text.includes("From the second");
  });
  const { text } = await sees.note(note);
  assert.equal(text.match(/From the/g)?.length, 2, text);
}

/** Somebody in it is erased while it waits. Nothing goes out unseen, and no line is lost. */
async function erased({ one, north, name }: Given) {
  const sees = seenBy(north);
  const { contact } = await noteAbout(north, `${name} erased`);
  const page = await one.start(ofContact(contact));
  await one.signIn(page, "cam");
  // A moment after the page is there, it has all that it takes to write.
  await page.getByRole("tab", { name: /^Notes/ }).waitFor();
  await page.waitForFunction(() =>
    performance.getEntriesByType("resource").some(({ name }) => name.includes("note-writing")),
  );
  await page.waitForTimeout(500);
  await one.offline(true);
  await page.keyboard.press("c");
  await page.getByRole("textbox", { name: "Title of the note" }).waitFor();
  await page.keyboard.type(`${name} names somebody`);
  await page.keyboard.press("Enter");
  await page.keyboard.type("Ines wants a call");
  await until(`${name}: kept`, async () => (await stored(page)).includes("wants a call"));
  await one.close();
  await change(north, { kind: "contact", id: contact, trash: true });
  await expect(await north.send("records/erase", { ...operation(north), ids: [contact] }), 200);

  const again = await one.start();
  await again.getByText("A note is not saved").waitFor();
  assert.equal((await sees.called(`${name} names somebody`)).length, 0, "Nothing goes out unseen");
  await again.reload();
  await again.getByRole("button", { name: "Look", exact: true }).click();
  await again.getByRole("dialog").getByRole("button", { name: "Open" }).click();
  const look = again.getByRole("group", { name: "What you wrote" });
  await look.getByText("Ines wants a call").waitFor();
  await one.text(again).click();
  await again.keyboard.press("ControlOrMeta+a");
  await again.keyboard.type("They want a call");
  await look.getByRole("button", { name: "Save" }).click();
  await until(
    `${name}: saved`,
    async () => (await sees.called(`${name} names somebody`)).length === 1,
  );
  const [{ id }] = (await sees.called(`${name} names somebody`)) as [Note];
  assert.equal((await sees.note(id)).text, "They want a call");
  await until(`${name}: gone from the machine`, async () => !(await isKept(again)));
}

/** The same in a note that everybody has. The page reads it without them before it sends anything. */
async function erasedInNote({ one, north, name }: Given) {
  const sees = seenBy(north);
  const { contact, note } = await noteAbout(north, `${name} erased in a note`);
  const gone = crypto.randomUUID();
  const add = { first_name: "Ines", last_name: `${name} mentioned` };
  await expect(await saveContacts(north, [{ id: gone, add }]), 200);
  await change(north, {
    ...{ kind: "note", id: note, version: 1 },
    edit: [{ field: "text", saw: "Begun", want: `Begun\n\n@[contact:${gone}]` }],
  });
  let page = await one.start(ofContact(contact));
  await one.signIn(page, "cam");
  await toNotes(page);
  await one.text(page).waitFor();
  await one.offline(true);
  await writeAt(one, page, " called Ines");
  await until(`${name}: kept`, async () => (await stored(page)).includes("called Ines"));
  await one.close();
  await change(north, { kind: "contact", id: gone, trash: true });
  await expect(await north.send("records/erase", { ...operation(north), ids: [gone] }), 200);

  page = await one.start();
  await page.getByText("A note is not saved").waitFor();
  const says = async () => (await sees.note(note)).text;
  assert.doesNotMatch(await says(), /called Ines/, "Nothing goes out unseen");
  await page.getByRole("button", { name: "Look", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Open" }).click();
  const look = page.getByRole("group", { name: "What you wrote" });
  await look.getByText("called Ines").waitFor();
  await look.getByRole("button", { name: "Save" }).click();
  await until(`${name}: saved`, async () => /called Ines/.test(await says()));
}

/** They lost the workspace while the machine was off. Their words are theirs until they are done. */
async function removed({ one, north, name }: Given) {
  const { contact } = await noteAbout(north, `${name} removed`);
  let page = await one.start(ofContact(contact));
  await one.signIn(page, "dev");
  await toNotes(page);
  await one.text(page).waitFor();
  await one.offline(true);
  await writeAt(one, page, " and my own words");
  await until(`${name}: kept`, async () => (await stored(page)).includes("my own words"));
  await one.close();
  const members = JSON.parse(await expect(await north.list(), 200)) as Member[];
  const member = members.find(({ username }) => username === "dev")!;
  await expect(await north.remove(member), 204);

  page = await one.start();
  const left = page.getByRole("group", { name: "What you wrote in a note" });
  const notice = page.getByRole("region", { name: "Notes that are not saved" });
  const look = async () => {
    await left.or(notice).first().waitFor();
    if (await notice.count()) await page.getByRole("button", { name: "Look", exact: true }).click();
    await left.getByText("and my own words").waitFor();
  };
  await look();
  await page.reload();
  await look();
  assert(await left.getByRole("button", { name: "Copy the text" }).isVisible());
  await left.getByRole("button", { name: "Discard" }).click();
  await left.waitFor({ state: "detached" });
  assert(!(await isKept(page)), `${name}: gone once they are done`);
}

/** No room is left. It says so while they type, and the browser asks before it takes the words. */
async function full({ one, north, name }: Given) {
  const sees = seenBy(north);
  const { contact, note } = await noteAbout(north, `${name} full`);
  const page = await one.start();
  await page.context().addInitScript(() => {
    const sets = Reflect.get(Storage.prototype, "setItem") as (...of: string[]) => void;
    Storage.prototype.setItem = new Proxy(sets, {
      apply(set, store, [key, value]: [string, string]) {
        if (key.includes("writing")) throw new DOMException("", "QuotaExceededError");
        Reflect.apply(set, store, [key, value]);
      },
    });
  });
  await one.show(page, ofContact(contact));
  await one.signIn(page, "cam");
  await toNotes(page);
  await one.text(page).waitFor();
  await one.offline(true);
  await writeAt(one, page, " here only");
  await page.getByText("This device has no room to keep it").waitFor();
  await page.evaluate(() => {
    (window as unknown as { asks: boolean }).asks = !window.dispatchEvent(
      new Event("beforeunload", { cancelable: true }),
    );
  });
  assert(await page.evaluate(() => (window as unknown as { asks: boolean }).asks), name);
  await one.offline(false);
  await until(`${name}: saved`, async () => (await sees.note(note)).text.includes("here only"));
  await page.getByText("This device has no room to keep it").waitFor({ state: "detached" });
  assert.equal(
    await page.evaluate(() =>
      window.dispatchEvent(new Event("beforeunload", { cancelable: true })),
    ),
    true,
    `${name}: nobody asks once it is saved`,
  );
}

const parts = { restarts, others, inWindow, twoWindows, erased, erasedInNote, full, removed };

export async function browserWaitingNotes(database: Postgres, type: BrowserType = chromium) {
  const { running, instance_id } = await seedTeam(database, "waiting-notes");
  const { url } = running;
  const origin = await webOrigin("127.0.0.1", url);
  const north = await (await signIn(url, instance_id, "alex")).enter("North");
  const at = `${origin}/instances/${instance_id}/workspaces/${north.context.workspace_id}`;
  const only = process.env.SNOWBLOCKS_CASE;
  for (const [part, run] of Object.entries(parts)) {
    if (only && only !== part) continue;
    const one = machine(type, at);
    try {
      await run({ one, north, database, name: type.name() });
    } finally {
      await one.end();
    }
  }
  await running.stop();
}
export const browserWaitingNotesInWebKit = (database: Postgres) =>
  browserWaitingNotes(database, webkit);

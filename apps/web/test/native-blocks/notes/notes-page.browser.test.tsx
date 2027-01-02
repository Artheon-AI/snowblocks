import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { NOTES } from "@/features/native-blocks/notes/all-notes";
import { NotesPage } from "@/features/native-blocks/notes/notes-page";
import { kinds } from "@/features/shell/joined";
import { notePlace } from "@/lib/place";
import { noWritings } from "../../../src/sync/records/without";
import { createRecords } from "@/sync/records/records";
import type { Query, RecordData } from "@/sync/records/types";
import "@/styles/globals.css";
import { OneTab, type Seen } from "../crm/one-tab";
import { noteFields } from "./note-fields";

const uuid = (at: number) => `00000000-0000-4000-8000-${String(at).padStart(12, "0")}`;
const berg = { kind: "company", id: uuid(900), version: 1, name: "Berg Interiors" } as RecordData;
type Note = RecordData & { title: string; text: string; created_at: string; added_by: string };
const note = (at: number, title: string, text: string, by = "nora") =>
  ({
    ...{ kind: "note", id: uuid(at), version: 1, name: title || "Untitled", title, text },
    ...{ about: [{ kind: "company", id: berg.id }], added_by: by },
    created_at: new Date(Date.now() - at * 60_000).toISOString(),
  }) as unknown as Note;
const members = [
  { name: "Nora Berg", username: "nora", account_id: "nora", role: "admin" },
  { name: "Mia Lind", username: "mia", account_id: "mia", role: "editor" },
];
const three = [
  note(1, "First call", "They want quarterly billing."),
  note(2, "Second call", "Prefers a call before nine.", "mia"),
  note(3, "Visit", "The lighthouse has a new office."),
];

type Given = { notes?: Note[]; canEdit?: boolean; place?: Parameters<typeof OneTab>[0]["place"] };
/** The page with all notes in a tab, and a server that has these. */
async function open({ notes = three, canEdit = true, place = "crm-notes" }: Given = {}) {
  let all = notes;
  const line = { isCut: false };
  const point = { revision: 5, mark: "5" };
  const nothing = () => Promise.resolve(undefined);
  const people = members.map((one) => ({ ...one, left: false }));
  const with_ = { linked: [berg], people };
  const short = ({ text, ...one }: Note) =>
    ({ ...one, partial: true, excerpt: text.slice(0, 160) }) as RecordData;
  const asked: Query[] = [];
  const read: string[] = [];
  const next = () => {
    point.revision++;
    point.mark = String(point.revision);
  };
  const records = createRecords(
    kinds,
    {
      ...{ ids: nothing, hits: nothing, board: nothing, column: nothing, similar: nothing },
      ...{
        change: nothing,
        option: nothing,
        field: nothing,
        put: nothing,
        save: nothing,
        add: nothing,
      },
      ...{
        keepRun: nothing,
        large: nothing,
        job: nothing,
        stopJob: nothing,
        trashedFields: nothing,
        countedFields: nothing,
        mentions: nothing,
        stays: nothing,
        erase: nothing,
      },
      ...{ history: nothing, run: nothing, undo: nothing },
      fields: (kind) => Promise.resolve(kind === "note" ? noteFields : []),
      subjects: () => Promise.resolve({ ...point, ...with_, records: [berg], having: 1 }),
      list(query) {
        if (query.kind !== "note") return nothing();
        if (query.lines) asked.push(query);
        const there = all.filter((one) => !one.trashed_at);
        const words = (query.search ?? "").toLowerCase();
        const those = there
          .filter((one) => `${one.title} ${one.text}`.toLowerCase().includes(words))
          .filter((one) => !query.by || one.added_by === query.by.person)
          .toSorted((a, b) => b.created_at.localeCompare(a.created_at));
        const writers = ["mia", "nora"].map((person) => ({ person }));
        const overall = { count: there.length, writers };
        const list = { records: those.map(short), count: those.length, next: null };
        return Promise.resolve({ ...point, ...with_, ...list, depends_on: ["note"], overall });
      },
      read(ids, isShort) {
        read.push(...ids);
        const records = all.map((one) => (isShort ? short(one) : one));
        const those = [...records, berg].filter(({ id }) => ids.includes(id));
        return Promise.resolve({ ...point, ...with_, records: those });
      },
      move(_, them, to) {
        const trashed_at = to === "trash" ? new Date().toISOString() : undefined;
        const ids = them.map(({ id }) => id);
        all = all.map((one) =>
          ids.includes(one.id) ? ({ ...one, version: one.version + 1, trashed_at } as Note) : one,
        );
        next();
        return Promise.resolve({ ...point, taken: [] });
      },
    },
    {
      ...{ restored: () => {}, unsaved: () => {} },
      writings: {
        ...noWritings,
        write(_, __, id, what) {
          if (line.isCut) return nothing();
          const old = all.find((one) => one.id === id) ?? { ...note(0, "", ""), id, version: 0 };
          const says =
            "add" in what
              ? what.add
              : Object.fromEntries(what.edit.map(({ field, want }) => [field, want ?? ""]));
          const now = { ...old, ...says, version: old.version + 1 } as Note;
          all = [now, ...all.filter((one) => one.id !== id)];
          next();
          return Promise.resolve({ ...point, version: now.version, conflicts: [] });
        },
      },
    },
  );
  await Promise.all(["note"].map(records.learn));
  await page.viewport(1100, 800);
  const seen: Seen = {};
  await render(
    <OneTab {...{ records, place, seen, canEdit, members }} width={1100} Notes={NotesPage} />,
  );
  return {
    ...{ records, asked, read, seen, line },
    said: (id: string) => all.find((one) => one.id === id),
    /** Somebody else says this. */
    async other(id: string, change: Partial<Note>) {
      const old = all.find((one) => one.id === id);
      const now = { ...note(0, "", "", "mia"), ...old, id, ...change } as Note;
      now.version = (old?.version ?? 0) + 1;
      all = [now, ...all.filter((one) => one.id !== id)];
      const before = records.point()!;
      next();
      const news = { ...point, known: true, changed: [{ kind: "note", id }], many: [] };
      records.hear(before, news as unknown as Parameters<typeof records.hear>[1]);
      // The page reads nothing that nobody sees.
      if (!records.get(id)) return;
      await expect.poll(() => (records.get(id) as Note | undefined)?.version).toBe(now.version);
    },
  };
}
const button = (name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });
const title = page.getByRole("textbox", { name: "Title of the note" });
const text = page.getByRole("textbox", { name: "Note", exact: true });
const search = page.getByRole("searchbox", { name: "Search notes" });
const rows = () =>
  page
    .getByRole("list", { name: "Notes" })
    .getByRole("button")
    .elements()
    .map((row) => row.querySelector("span > span")!.textContent);
const names = ["First call", "Second call", "Visit"];
const says = (count: string) =>
  expect.element(page.getByText(count, { exact: true })).toBeVisible();

it("has the newest one open, and one step back leaves all that were opened after it", async () => {
  const p = await open();
  await expect.element(title).toHaveValue("First call");
  expect(rows()).toEqual(names);
  await says("3");
  expect(p.seen.place).toBe(notePlace(uuid(1)));
  // Nobody pressed it, so there is no way back from it.
  expect(p.seen.nav!.tab.back).toEqual([]);
  await button(/^Second call/).click();
  await button(/^Visit/).click();
  await expect.element(title).toHaveValue("Visit");
  expect(p.seen.place).toBe(notePlace(uuid(3)));
  await expect.element(button(/^Visit/)).toHaveAttribute("aria-current", "true");
  p.seen.nav!.step("back");
  await expect.element(title).toHaveValue("First call");
});

it("says how many there are only once it knows", async () => {
  await open();
  await says("3");
  const status = page.getByText("3", { exact: true }).element();
  const said = new Set<string | null>();
  const watch = new MutationObserver(() => said.add(status.textContent));
  watch.observe(status, { subtree: true, childList: true, characterData: true });
  await search.fill("nine");
  await says("1 of 3");
  await search.fill("");
  await says("3");
  watch.disconnect();
  expect([...said]).toEqual(["1 of 3", "3"]);
});

it("opens the first of what is left once they look for something else, and says that there is none", async () => {
  const p = await open();
  await expect.element(title).toHaveValue("First call");
  await search.fill("nine");
  await expect.element(title).toHaveValue("Second call");
  await says("1 of 3");
  // One that fits stays open.
  await search.fill("call");
  await says("2 of 3");
  expect([rows(), p.seen.place]).toEqual([["First call", "Second call"], notePlace(uuid(2))]);
  await search.fill("harbour");
  await says("No note matches.");
  await says("Choose a note to read it.");
  await button("Show all notes").click();
  await expect.element(title).toHaveValue("First call");
  await button("By anyone").click();
  await page.getByRole("menuitemradio", { name: "Mia Lind" }).click();
  await expect.element(button("By Mia")).toBeVisible();
  await expect.poll(rows).toEqual(["Second call"]);
  await expect.element(title).toHaveValue("Second call");
});

it("opens the note of an address also where the list has it not, and says what became of it", async () => {
  const p = await open({ place: notePlace(uuid(2)) });
  await expect.element(title).toHaveValue("Second call");
  await search.fill("visit");
  await expect.element(title).toHaveValue("Visit");
  // A link leads out of the list, which stays as it is.
  p.seen.nav!.go(notePlace(uuid(2)));
  await expect.element(title).toHaveValue("Second call");
  await says("1 of 3");
  expect(rows()).toEqual(["Visit"]);
  await p.other(uuid(2), { trashed_at: new Date().toISOString() });
  await expect.element(page.getByText(/^This note is in the trash/)).toBeVisible();
  await expect.element(button("Restore")).toBeVisible();
  expect(title.elements()).toHaveLength(0);
  p.seen.nav!.go(notePlace(uuid(77)));
  await says("This note is not here any more, or it never was.");
});

it("begins one with a key about the record they look at, and nobody has it without a letter", async () => {
  const p = await open();
  await expect.element(title).toHaveValue("First call");
  await search.fill("nine");
  await says("1 of 3");
  await page.getByRole("combobox", { name: "About anything" }).click();
  await page.getByRole("option", { name: /Berg Interiors/ }).click();
  await expect.element(button("About anything")).toBeVisible();
  await expect.element(button("About anything")).toHaveFocus();
  expect(p.asked.at(-1)!.where).toEqual([{ field: "around", is: "is", value: berg.id }]);
  (document.activeElement as HTMLElement).blur();
  await userEvent.keyboard("n");
  await expect.element(title).toHaveFocus();
  await expect.element(search).toHaveValue("");
  const id = p.seen.place!.slice("record-note-".length);
  await expect.poll(rows).toEqual(["Untitled", ...names]);
  // Another one takes its place, and the empty one was never there.
  (document.activeElement as HTMLElement).blur();
  await userEvent.keyboard("n");
  await expect.poll(() => p.seen.place).not.toBe(notePlace(id));
  await expect.poll(rows).toEqual(["Untitled", ...names]);
  const other = p.seen.place!.slice("record-note-".length);
  await userEvent.keyboard("Terms{Enter}");
  await expect.element(text).toHaveFocus();
  await userEvent.keyboard("Net thirty");
  // Its row says so before the server does.
  await expect.element(button(/^Terms.*Net thirty/)).toBeVisible();
  await expect
    .poll(() => p.said(other), { timeout: 5_000 })
    .toMatchObject({ title: "Terms", text: "Net thirty", about: [{ id: berg.id }] });
  expect([p.said(id), p.read.includes(id), p.read.includes(other)]).toEqual([
    undefined,
    false,
    true,
  ]);
  await expect.element(text).toHaveFocus();
  expect(p.seen.place).toBe(notePlace(other));
  await button(/^Visit/).click();
  await expect.poll(rows).toEqual(["Terms", ...names]);
});

it("has what somebody wrote elsewhere without a connection, until it is saved", async () => {
  const p = await open();
  await says("3");
  p.line.isCut = true;
  const own = (mine: string) => ({ base: "", saved: "", mine });
  const begun = { kind: "note", id: uuid(7), on: berg.id, adds: { about: [berg] } };
  const words = { title: own("On the train"), text: own("They call back") };
  void p.records.writing.add({ ...begun, own: words }, () => {});
  const waits = button(/^On the train Not saved yet/);
  await expect.element(waits).toBeVisible();
  await says("4");
  expect(rows()).toEqual(["On the train", ...names]);
  p.line.isCut = false;
  await expect.element(waits).not.toBeInTheDocument();
  await says("4");
});

it("keeps the row of the open one while its words fit no more, until they look for something else", async () => {
  const p = await open();
  await search.fill("lighthouse");
  await expect.element(title).toHaveValue("Visit");
  await text.fill("Nothing of that is left.");
  await expect
    .poll(() => p.said(uuid(3))?.text, { timeout: 5_000 })
    .toBe("Nothing of that is left.");
  await p.other(uuid(1), { title: "First call" });
  await says("0 of 3");
  expect(rows()).toEqual(["Visit"]);
  await search.fill("call");
  await expect.poll(rows).toEqual(["First call", "Second call"]);
  await expect.element(title).toHaveValue("First call");
});

it("leaves the note that somebody writes in open, whatever others do", async () => {
  const p = await open();
  await button(/^Second call/).click();
  await expect.element(text).toBeVisible();
  await text.click();
  await p.other(uuid(8), { title: "From Mia", created_at: new Date().toISOString() });
  await expect.poll(rows, { timeout: 5_000 }).toEqual(["From Mia", ...names]);
  await expect.element(title).toHaveValue("Second call");
  await expect.element(text).toHaveFocus();
  await userEvent.keyboard("My words. ");
  await p.other(uuid(2), { trashed_at: new Date().toISOString() });
  // What they wrote stands beside it, to put somewhere else.
  await expect.element(page.getByText(/^This note is in the trash/)).toBeVisible();
  const left = page.getByRole("region", { name: "What you wrote in a note in the trash" });
  await expect.element(left.or(page.getByRole("group", { name: /What you wrote/ }))).toBeVisible();
  // They may not have seen it yet, and what they go on typing is no key of the page.
  await userEvent.keyboard("n");
  expect(p.seen.place).toBe(notePlace(uuid(2)));
  await expect.poll(rows).toEqual(["From Mia", "First call", "Visit"]);
  // It has its place also once they go on.
  await button(/^Visit/).click();
  await expect.element(title).toHaveValue("Visit");
  await expect.element(page.getByText(/“Second call” is in the trash/)).toBeVisible();
});

it("goes on with the first of the others after a note is deleted", async () => {
  const p = await open();
  await expect.element(title).toHaveValue("First call");
  await button("Delete the note").click();
  await expect.element(title).toHaveValue("Second call");
  await expect.poll(rows).toEqual(["Second call", "Visit"]);
  await says("2");
  expect(p.said(uuid(1))?.trashed_at).toBeTruthy();
});

it("gives whoever can only read now what they wrote before", async () => {
  const p = await open({ canEdit: false, place: notePlace(uuid(1)) });
  await expect.element(page.getByText("They want quarterly billing.").last()).toBeVisible();
  p.line.isCut = true;
  const { writing } = p.records;
  const close = writing.open("note", uuid(1), NOTES);
  await expect.poll(() => writing.state(uuid(1)).isRead).toBe(true);
  writing.type(uuid(1), "text", "They want quarterly billing.\n\nFrom May on");
  const left = page.getByRole("group", { name: "What you wrote in a note" });
  await expect.element(left).toBeVisible();
  await expect.element(left.getByText("From May on")).toBeVisible();
  await expect.element(left.getByRole("button", { name: "Copy the text" })).toBeVisible();
  await left.getByRole("button", { name: "Discard" }).click();
  await expect.element(left).not.toBeInTheDocument();
  close();
});

it("lets a viewer read and look for all of them, and change none", async () => {
  await open({ canEdit: false });
  await expect.element(page.getByRole("heading", { name: "First call" })).toBeVisible();
  await userEvent.keyboard("n");
  for (const name of ["New note", "Delete the note", "Bold"])
    expect(button(name).elements()).toHaveLength(0);
  expect(title.elements()).toHaveLength(0);
  await expect.element(page.getByRole("link", { name: "Berg Interiors" })).toBeVisible();
});

it("says what belongs there while nobody wrote one", async () => {
  await open({ notes: [] });
  await expect.element(page.getByRole("heading", { name: "No notes yet" })).toBeVisible();
  await button("New note").click();
  await expect.element(title).toHaveFocus();
});

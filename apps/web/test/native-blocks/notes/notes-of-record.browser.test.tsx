import { useState } from "react";
import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { RecordPage } from "@/features/native-blocks/crm/record-page";
import { kinds, partsOfRecord } from "@/features/shell/joined";
import { noWritings } from "../../../src/sync/records/without";
import { createRecords } from "@/sync/records/records";
import type { Field, RecordData, Writes } from "@/sync/records/types";
import "@/styles/globals.css";
import { contactFields } from "../crm/contact-fields";
import { InCrm } from "../crm/in-crm";

const about = { needed: false, made: false, operators: [] };
const fields: Field[] = [
  { field: "title", name: "Title", ...about, type: "text", longest: 400, lines: false },
  { field: "text", name: "Text", ...about, type: "text", longest: 50_000, lines: true },
  {
    ...{ field: "about", name: "About", ...about, type: "link", kind: "record" },
    ...{ kinds: ["company", "contact", "deal"], most: 50 },
  },
];
const uuid = (at: number) => `00000000-0000-4000-8000-00000000000${String(at)}`;
const them = { kind: "contact", id: uuid(8), version: 1, name: "Ada Holm" };
const ada = { ...them, first_name: "Ada Holm" } as RecordData;
const berg = { kind: "company", id: uuid(9), version: 1, name: "Berg Interiors" } as RecordData;
type Note = RecordData & { title: string; text: string };
const note = (at: number, title: string, text: string, by = "nora") =>
  ({
    ...{ kind: "note", id: uuid(at), version: 1, name: title || "Untitled", title, text },
    ...{ about: [{ kind: "contact", id: ada.id }], added_by: by },
    created_at: new Date(Date.now() - at * 86_400_000).toISOString(),
  }) as unknown as Note;
const members = [
  { name: "Nora Berg", username: "nora", account_id: "nora", role: "admin" },
  { name: "Mia Lind", username: "mia", account_id: "mia", role: "editor" },
];
const both = [
  note(1, "First call", "They want **quarterly** billing."),
  note(2, "", "Prefers a call before nine.", "mia"),
];

type Given = { notes?: Note[]; canEdit?: boolean; failures?: number };
/** The page of a contact at its notes, and a server that has these. */
async function open({ notes = [], canEdit = true, failures = 0 }: Given = {}) {
  let all = notes;
  const point = { revision: 5, mark: "five" };
  const nothing = () => Promise.resolve(undefined);
  const wrote: Parameters<Writes["write"]>[3][] = [];
  const moved: string[] = [];
  const people = members.map((one) => ({ ...one, left: false }));
  const short = ({ text, ...one }: Note) =>
    ({ ...one, partial: true, excerpt: text.replaceAll("*", "").slice(0, 160) }) as RecordData;
  const records = createRecords(
    kinds,
    {
      ...{ ids: nothing, hits: nothing, board: nothing, column: nothing, similar: nothing },
      ...{ change: nothing, option: nothing, put: nothing, save: nothing, add: nothing },
      ...{ keepRun: nothing, mentions: nothing, stays: nothing, subjects: nothing, erase: nothing },
      ...{ history: nothing, run: nothing, undo: nothing },
      fields: (kind) =>
        Promise.resolve({ note: fields, contact: contactFields }[kind as "note" | "contact"] ?? []),
      list({ kind }) {
        if (kind === "note" && failures-- > 0) return nothing();
        const those =
          kind === "note"
            ? all.filter((o) => !o.trashed_at).map(short)
            : [ada, berg].filter((o) => o.kind === kind);
        const list = { records: those, count: those.length, next: null, depends_on: [kind] };
        return Promise.resolve({ ...point, linked: [ada, berg], people, ...list });
      },
      read(ids, isShort) {
        const those = all.map((one) => (isShort ? short(one) : one));
        const records = [...those, ada, berg].filter(({ id }) => ids.includes(id));
        return Promise.resolve({ ...point, linked: [ada, berg], people, records });
      },
      move(_, them) {
        moved.push(...them.map(({ id }) => id));
        const trashed_at = new Date().toISOString();
        all = all.map((one) => (moved.includes(one.id) ? { ...one, version: 9, trashed_at } : one));
        point.revision++;
        return Promise.resolve({ ...point, taken: [] });
      },
    },
    {
      ...{ restored: () => {}, unsaved: () => {} },
      writings: {
        ...noWritings,
        write(_, __, id, what) {
          wrote.push(what);
          const old = all.find((one) => one.id === id) ?? { ...note(0, "", ""), id, version: 0 };
          const says =
            "add" in what
              ? what.add
              : Object.fromEntries(what.edit.map(({ field, want }) => [field, want ?? ""]));
          const next = { ...old, ...says, version: old.version + 1 } as Note;
          all = [next, ...all.filter((one) => one.id !== id)];
          point.revision++;
          return Promise.resolve({ ...point, version: next.version, conflicts: [] });
        },
      },
    },
  );
  await Promise.all(["note", "contact"].map(records.learn));
  records.show([ada.id]);
  await expect.poll(() => records.get(ada.id)).toBeDefined();
  await page.viewport(1100, 800);
  function Page() {
    const [part, setPart] = useState("Notes");
    return (
      <div className="flex h-180 w-260">
        <RecordPage
          {...{ kind: "contact", id: ada.id, part, setPart, isCovered: false }}
          {...{ under: "page", showRun: () => {}, leave: () => {}, toAll: () => {} }}
        />
      </div>
    );
  }
  await render(
    <InCrm {...{ records, canEdit, members }} more={partsOfRecord}>
      <Page />
    </InCrm>,
  );
  await expect.element(page.getByRole("heading", { name: /Ada Holm/ })).toBeVisible();
  return { records, wrote, moved };
}
const button = (name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });
const title = page.getByRole("textbox", { name: "Title of the note" });
const text = page.getByRole("textbox", { name: "Note", exact: true });
const lines = page.getByRole("list", { name: "Notes" }).getByRole("listitem");
const status = (words: string) =>
  expect.element(page.getByRole("tabpanel").getByRole("status").first()).toHaveTextContent(words);

it("has the newest note open and the others a line each", async () => {
  await open({ notes: both });
  await status("2 notes");
  await expect.element(title).toHaveValue("First call");
  await expect.element(text).toHaveTextContent("They want quarterly billing.");
  const other = button(/^Untitled/);
  await expect
    .poll(() => other.element().textContent)
    .toContain("Mia: Prefers a call before nine.");
  await other.click();
  await expect.poll(() => title.elements().length).toBe(2);
  // The keyboard goes from one arrow to the other.
  await expect.element(button("Close the note").last()).toHaveFocus();
  await button("Close the note").first().click();
  const first = button(/^First call/);
  await expect.element(first).toHaveFocus();
  await expect
    .poll(() => first.element().textContent)
    .toContain("Nora: They want quarterly billing.");
  expect(title.elements()).toHaveLength(1);
});

it("begins a note with a key, which nobody has before its first letter", async () => {
  const p = await open({ notes: both });
  await status("2 notes");
  await userEvent.keyboard("c");
  await expect.element(title.first()).toHaveFocus();
  await expect.element(title.first()).toHaveValue("");
  expect(p.wrote).toEqual([]);
  await status("2 notes");
  // The other one stays as it was.
  await expect.poll(() => title.elements().length).toBe(2);
  await userEvent.keyboard("T");
  const names = [{ kind: "contact", id: ada.id }];
  await expect.poll(() => p.wrote).toEqual([{ add: { about: names, title: "T" } }]);
  await status("3 notes");
  await userEvent.keyboard("erms{Enter}");
  await expect.element(text.first()).toHaveFocus();
  // C is a letter there.
  await userEvent.keyboard("c");
  await expect.element(text.first()).toHaveTextContent("c");
  expect(lines.elements()).toHaveLength(3);
});

it("leaves nothing of a note without a letter", async () => {
  const p = await open({ notes: both });
  await button("New note").click();
  await expect.poll(() => lines.elements().length).toBe(3);
  await page.getByRole("tab", { name: "Overview" }).click();
  await page.getByRole("tab", { name: /^Notes/ }).click();
  await expect.poll(() => lines.elements().length).toBe(2);
  await button("New note").click();
  await button("Delete the note").first().click();
  await expect.poll(() => lines.elements().length).toBe(2);
  expect([p.wrote, p.moved]).toEqual([[], []]);
});

it("deletes a note with what was just typed in it", async () => {
  const p = await open({ notes: both });
  await title.click();
  await userEvent.keyboard("{End} again");
  await button("Delete the note").click();
  await status("1 note");
  await expect.poll(() => p.moved).toEqual([uuid(1)]);
  await expect.element(page.getByText("First call again is deleted")).toBeVisible();
  // The next one stays a closed line.
  await expect.element(button(/^Untitled/)).toBeVisible();
  expect(p.wrote).toEqual([
    { version: 1, edit: [{ field: "title", saw: "First call", want: "First call again" }] },
  ]);
});

it("takes what a note is about off and adds something else", async () => {
  const p = await open();
  await status("No notes yet");
  await userEvent.keyboard("c");
  await button(/^Take off/)
    .first()
    .click();
  const plus = page.getByRole("combobox", { name: "Add a contact, company or deal" });
  await expect.element(plus).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await page.getByRole("option", { name: /Berg Interiors/ }).click();
  await title.click();
  await userEvent.keyboard("T");
  const those = [{ kind: "company", id: berg.id }];
  await expect.poll(() => p.wrote).toEqual([{ add: { about: those, title: "T" } }]);
});

it("lets a Viewer read, with nothing to press that does nothing", async () => {
  const p = await open({ notes: both, canEdit: false });
  await expect.element(page.getByRole("article", { name: "First call" })).toBeVisible();
  await button(/^Untitled/).click();
  await expect.poll(() => page.getByRole("article").elements().length).toBe(2);
  const names = page.getByRole("tabpanel").getByRole("button").elements();
  expect(names.map((one) => one.getAttribute("aria-label"))).toEqual([
    "Close the note",
    "Close the note",
  ]);
  expect(button("Note").elements()).toEqual([]);
  await userEvent.keyboard("c");
  expect(page.getByRole("tabpanel").getByRole("textbox").elements()).toEqual([]);
  expect(p.wrote).toEqual([]);
});

it("says that the notes did not load, and tries again", async () => {
  await open({ notes: both, failures: 2 });
  await expect.element(page.getByText("Could not load the notes")).toBeVisible();
  await button("Retry").click();
  await status("2 notes");
});

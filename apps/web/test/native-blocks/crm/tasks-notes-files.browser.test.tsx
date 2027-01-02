import { Dialog } from "@base-ui/react/dialog";
import { useState } from "react";
import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { kinds } from "@/features/native-blocks/crm/kinds";
import { NewInCrm } from "@/features/native-blocks/crm/page-menus";
import { TrashWindow } from "@/features/native-blocks/crm/trash-window";
import { ChangesPage } from "@/features/records/changes-page";
import { FieldLine } from "@/features/records/field-line";
import { OwnRunLine, type RunShown } from "@/features/records/run-line";
import { RunWindows } from "@/features/records/run-window";
import { createRecords } from "@/sync/records/records";
import type { Change, Field, RecordData, RunChanges, RunCount } from "@/sync/records/types";
import "@/styles/globals.css";
import { InCrm, type Opened } from "./in-crm";

const about = { needed: false, made: false, operators: [] };
const text = { type: "text", longest: 400, lines: false } as const;
const aboutThem: Field = {
  ...{ field: "about", name: "About", ...about, type: "link", kind: "record" },
  ...{ kinds: ["company", "contact", "deal"], most: 50 },
};
const fields: Record<string, Field[]> = {
  task: [
    { field: "title", name: "Title", ...about, ...text },
    aboutThem,
    { field: "finished_at", name: "Finished", ...about, made: true, type: "moment" },
    {
      field: "finished_by",
      name: "Finished by",
      ...about,
      made: true,
      type: "person",
      edits: false,
    },
  ],
  note: [
    { field: "title", name: "Title", ...about, ...text },
    { field: "text", name: "Text", ...about, type: "text", longest: 50_000, lines: true },
    aboutThem,
  ],
};
const LONG = "They want quarterly billing. ".repeat(20).trim();
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const uuid = (at: number) => `00000000-0000-4000-8000-00000000000${String(at)}`;
const [offer, terms, draft, berg, ada] = [1, 2, 3, 4, 5].map(uuid) as [
  string,
  string,
  string,
  string,
  string,
];
const nora = { name: "Nora Berg", username: "nora" };

const task = {
  kind: "task",
  id: offer,
  version: 1,
  name: "Send the offer",
  title: "Send the offer",
};
const note = {
  ...{ kind: "note", id: terms, version: 1, name: "Terms", title: "Terms" },
  about: [{ kind: "company", id: berg }],
};
const file = { kind: "file", id: draft, version: 1, name: "Terms, draft.docx" };
const others = [
  { kind: "company", id: berg, version: 1, name: "Berg Interiors" },
  { kind: "contact", id: ada, version: 1, name: "Ada Holm" },
] as RecordData[];

async function open({
  entries = [],
  run,
  did = [],
  isTrash = false,
  answered = Promise.resolve(),
}: {
  entries?: object[];
  run?: Partial<RunChanges>;
  did?: RunCount[];
  isTrash?: boolean;
  /** A direct read has its answer then. */
  answered?: Promise<void>;
} = {}) {
  const asked: unknown[] = [];
  const opened: Opened[] = [];
  const nothing = () => Promise.resolve(undefined);
  const point = { revision: 5, mark: "five" };
  const trashed = (days: number) => (isTrash ? { trashed_at: daysAgo(days) } : {});
  const short = { ...note, partial: true, excerpt: LONG.slice(0, 160), ...trashed(2.5) };
  let all = [
    { ...task, ...trashed(1.5) },
    { ...note, text: LONG, ...trashed(2.5) },
    { ...file, ...trashed(29.5) },
  ] as RecordData[];
  const listed = () => all.map((one) => (one.id === terms ? (short as RecordData) : one));
  const records = createRecords(
    kinds,
    {
      ...{ ids: nothing, hits: nothing, board: nothing, column: nothing, similar: nothing },
      ...{ add: nothing, change: nothing, option: nothing, field: nothing, put: nothing },
      ...{
        keepRun: nothing,
        large: nothing,
        job: nothing,
        stopJob: nothing,
        trashedFields: () => Promise.resolve([]),
        countedFields: nothing,
        mentions: nothing,
        stays: nothing,
        subjects: nothing,
      },
      list({ kind, trash }) {
        const those = [...listed(), ...others].filter(
          (one) => one.kind === kind && !!one.trashed_at === !!trash,
        );
        const list = { records: those, count: those.length, next: null, depends_on: [kind] };
        return Promise.resolve({ ...point, linked: [], people: [], ...list });
      },
      async read(ids) {
        asked.push(["read", ...ids]);
        await answered;
        const those = [...all, ...others].filter(({ id }) => ids.includes(id));
        return { ...point, records: those, linked: [], people: [] };
      },
      save(_, __, ___, edits) {
        asked.push(["save", edits]);
        return nothing();
      },
      move(_, [one], to) {
        asked.push([to, one!.id]);
        all = all.map((other) => {
          if (other.id !== one!.id) return other;
          const { trashed_at: _at, ...back } = other;
          return { ...back, version: 2 } as RecordData;
        });
        point.revision++;
        return Promise.resolve({ ...point, taken: [] });
      },
      erase(_, id) {
        asked.push(["erase", id]);
        all = all.filter((one) => one.id !== id);
        point.revision++;
        return Promise.resolve({ ...point });
      },
      history: () =>
        Promise.resolve({
          ...{
            ...point,
            entries: entries as Change[],
            linked: [...listed(), ...others],
            people: [],
          },
        }),
      fields: (kind) => Promise.resolve(fields[kind] ?? []),
      run: () =>
        Promise.resolve({
          ...{ ...point, did, records: [], linked: [...listed(), ...others], people: [] },
          ...run,
        }),
      undo(undo, id, part) {
        asked.push(["undo", id, part]);
        return Promise.resolve({
          ...{ ...point, linked: [], people: [], undo, change: "six" },
          ...{ changes: 2, records: 2, left: 0, stayed: [], stayed_count: 0, options: [] },
        });
      },
    },
    { restored: () => {}, unsaved: () => {} },
  );
  await Promise.all(["task", "note"].map((kind) => records.learn(kind)));
  if (did.length) {
    records.show([berg]);
    await expect.poll(() => records.get(berg)).toBeDefined();
    records.hear(
      { ...point, seen: [] },
      {
        ...{ ...point, known: true, changed: [], many: [] },
        runs: {
          mark: "runs",
          live: [{ run: "one", quiet: 60_000 }],
          own: { run: "one", agent: "Helper", at: daysAgo(1), quiet: 60_000, did },
        },
      },
    );
  }
  await page.viewport(1000, 700);
  function Page() {
    const [shown, show] = useState<RunShown>();
    return (
      <>
        <NewInCrm picked={() => {}} />
        <OwnRunLine show={show} />
        <RunWindows shown={shown} close={() => show(undefined)} />
        {isTrash ? (
          <Dialog.Root defaultOpen>
            <Dialog.Portal>
              <TrashWindow close={() => {}} finalFocus={() => null} />
            </Dialog.Portal>
          </Dialog.Root>
        ) : (
          <div className="flex h-100 w-200 flex-col">
            {entries.length > 0 && <ChangesPage id={undefined} />}
            <dl className="w-80">
              <FieldLine at={{ kind: "note", id: terms, column: "text" }} />
              <FieldLine at={{ kind: "note", id: terms, column: "about" }} />
            </dl>
          </div>
        )}
      </>
    );
  }
  await render(
    <InCrm {...{ records, opened }} members={[{ ...nora, account_id: "nora", role: "admin" }]}>
      <Page />
    </InCrm>,
  );
  return { asked, opened, records };
}
const button = (name: string) => page.getByRole("button", { name, exact: true });
const iconOf = (element: Element | undefined) =>
  [...(element?.querySelector("svg")?.classList ?? [])].find((name) => name.startsWith("lucide-"));

it("has a task, a note and a file in the trash, with their icons, and brings them back", async () => {
  const p = await open({ isTrash: true });
  const lines = page.getByRole("list", { name: "In the trash" }).getByRole("listitem");
  const said = () => lines.elements().map((one) => one.querySelector("span + span")!.textContent);
  await expect
    .poll(said)
    .toEqual([
      "Send the offerTask, 29 days left",
      "TermsNote, 28 days left",
      "Terms, draft.docxFile, 1 day left",
    ]);
  expect(lines.elements().map(iconOf)).toEqual([
    "lucide-check",
    "lucide-notebook-pen",
    "lucide-file-text",
  ]);
  await button("Restore Send the offer").click();
  await expect.element(page.getByText("Send the offer is back")).toBeVisible();
  await expect.poll(() => lines.elements()).toHaveLength(2);
  expect(p.asked).toContainEqual(["back", offer]);
  // Nothing goes with it, so nobody types its name.
  await button("Erase Terms now").click();
  const question = page.getByRole("alertdialog");
  await expect
    .element(question)
    .toHaveTextContent("Erase Terms now?This cannot be undone.CancelErase now");
  expect(question.getByRole("textbox").query()).toBeNull();
  await question.getByRole("button", { name: "Erase now" }).click();
  await expect.element(page.getByText("Terms is erased")).toBeVisible();
  expect(p.asked).toContainEqual(["erase", terms]);
});

const made = {
  ...{ at: new Date().toISOString(), person: nora, source: "command_line", in_force: true },
  ...{ count: 1, entry: "change", version: 1 },
};
it("says in Recent changes what happened to a task and a note, by names that lead nowhere yet", async () => {
  const excerpt = (words: string) => ({ partial: true, excerpt: words });
  const day = "2026-01-06T10:00:00Z";
  const all: [kind: string, id: string, what: string, fields: object[]][] = [
    ["task", offer, "added", []],
    [
      ...(["task", offer, "edited"] as const),
      [
        { field: "finished_at", before: null, after: day },
        { field: "finished_by", before: null, after: "nora" },
      ],
    ],
    ["task", offer, "edited", [{ field: "finished_at", before: day, after: null }]],
    [
      ...(["note", terms, "edited"] as const),
      [{ field: "text", before: excerpt(LONG.slice(0, 160)), after: excerpt("They agreed.") }],
    ],
    [
      ...(["note", terms, "edited"] as const),
      [{ field: "text", before: excerpt("The same."), after: excerpt("The same.") }],
    ],
    [
      ...(["note", terms, "edited"] as const),
      [{ field: "about", before: null, after: { kind: "contact", id: ada } }],
    ],
    ["note", terms, "deleted", []],
  ];
  const p = await open({
    entries: [
      ...all.map(([kind, record_id, what, fields], at) => ({
        ...{ ...made, id: `m${String(at)}`, revision: 90 - at, kind, record_id, what, fields },
      })),
      // Only the last change of what an agent did stands here, and the others can be about another kind.
      {
        ...{ ...made, id: "last", revision: 9, kind: "note", record_id: terms, what: "added" },
        ...{ fields: [], run: "one", agent: "Helper", of_run: { changes: 2, in_force: 2 } },
      },
    ],
  });
  const lines = () =>
    [...document.querySelectorAll('[aria-label="Activity"] p')].map((one) => one.textContent);
  await expect
    .poll(lines)
    .toEqual([
      "Nora Berg added Send the offer",
      "Nora Berg finished Send the offer",
      "Nora Berg opened Send the offer again",
      "Nora Berg changed the text of Terms from They want quarterly billing. They want quarterly billing. They want quarterly bi… to They agreed.",
      "Nora Berg changed the text of Terms",
      "Nora Berg added the contact Ada Holm for Terms",
      "Nora Berg moved Terms to the trash",
      "Helper for Nora Berg made 2 changes",
    ]);
  // The sign of the kind stands at the picture of whoever did it.
  const signs = page.getByRole("list", { name: "Activity" }).getByRole("listitem").elements();
  const [check, book] = ["lucide-check", "lucide-notebook-pen"];
  expect(signs.map(iconOf)).toEqual([check, check, check, book, book, book, book, "lucide-bot"]);
  const links = page.getByRole("list", { name: "Activity" }).getByRole("link");
  expect(links.elements().map((one) => one.textContent)).toEqual([
    "Ada Holm",
    "Show all 2 changes",
  ]);
  // The rest of the text is not here, so nothing offers to show it.
  expect(button("Show all of it").query()).toBeNull();
  await links.first().click();
  expect(p.opened).toEqual([{ place: `record-contact-${ada}` }]);
});

it("counts what an agent did with tasks and notes, behind the others, and takes it back", async () => {
  const count = { values: 0, records: 0, added: 0, deleted: 0, restored: 0 };
  const value = (field: string, before: unknown, after: unknown) => ({
    ...{ field, stands: true, at: "2026-01-06T10:00:00Z" },
    parts: [{ field, before, after }],
  });
  const p = await open({
    did: [
      { ...count, kind: "note", values: 1, records: 1 },
      { ...count, kind: "task", added: 2 },
      { ...count, kind: "company", values: 2, records: 1 },
    ],
    run: {
      records: [
        { kind: "task", id: offer, what: "added", values: [] },
        {
          ...{ kind: "note", id: terms },
          values: [
            value(
              "text",
              { partial: true, excerpt: "They agreed." },
              { partial: true, excerpt: LONG.slice(0, 160) },
            ),
          ],
        },
      ],
    },
  });
  const says = "Helper changed 3 values on 1 company and 1 note and added 2 tasks";
  await expect.element(page.getByRole("status").filter({ hasText: says })).toBeVisible();
  await button("Show").click();
  const window = page.getByRole("dialog", { name: "What Helper changed" });
  const rows = window.getByRole("listitem");
  await expect.poll(() => rows.elements()).toHaveLength(2);
  expect(rows.elements().map(iconOf)).toEqual(["lucide-check", "lucide-notebook-pen"]);
  await expect.element(rows.first()).toHaveTextContent("Send the offerAddedUndo");
  await expect
    .poll(() => rows.elements().at(-1)!.textContent)
    .toMatch(/^TermsTextThey agreed\.They want .+ quarterly bi…Undo$/);
  expect(window.getByRole("link").query()).toBeNull();
  await button("Undo Send the offer").click();
  await button("Undo all").click();
  expect(p.asked).toContainEqual(["undo", "one", { record: offer }]);
  expect(p.asked).toContainEqual(["undo", "one", undefined]);
});

it("counts the tasks, notes and files that an agent added as one number, behind the others", async () => {
  const count = { values: 0, records: 0, added: 0, deleted: 0, restored: 0 };
  await open({
    did: [
      { ...count, kind: "file", added: 1 },
      { ...count, kind: "note", added: 1200 },
      { ...count, kind: "contact", added: 1 },
      { ...count, kind: "task", added: 2, deleted: 1 },
    ],
  });
  const says =
    "Helper added 1 contact and 1,203 tasks, notes and files and moved 1 task to the trash";
  await expect.element(page.getByRole("status").filter({ hasText: says })).toBeVisible();
});

it("reads all of a note before it shows its text, and shows what it is about", async () => {
  let answer = () => {};
  const p = await open({ answered: new Promise((resolve) => (answer = resolve)) });
  p.records.list({ kind: "note" }).show();
  const [body, them] = [document.querySelectorAll("dd")[0]!, document.querySelectorAll("dd")[1]!];
  // The list brought its first words. They are not its text, and nobody edits them.
  await expect.poll(() => p.records.get(terms)?.excerpt).toBe(LONG.slice(0, 160));
  await expect.poll(() => body.textContent).toBe("Loading…");
  expect(button("Change text").query()).toBeNull();
  answer();
  await expect.poll(() => body.textContent).toContain(LONG);
  await expect.element(button("Change text")).toBeInTheDocument();
  await expect.poll(() => them.textContent).toBe("BBerg Interiors");
  // One of several kinds is found by its name, and each has the look of its own kind.
  (button("Change about").element() as HTMLElement).click();
  await expect.element(page.getByPlaceholder("Find a record")).toBeVisible();
  await expect
    .poll(() =>
      page
        .getByRole("option")
        .elements()
        .map((one) => one.querySelector(".truncate")?.textContent),
    )
    .toEqual(["Berg Interiors", "Ada Holm"]);
  await page.getByRole("option", { name: /^Ada Holm/ }).click();
  await userEvent.keyboard("{Escape}");
  expect(p.asked).toContainEqual([
    "save",
    [{ field: "about", saw: null, want: { kind: "contact", id: ada } }],
  ]);
});

it("offers a task and a note for a new one, with their keys, and no file yet", async () => {
  await open();
  await button("New in CRM").click();
  await expect
    .poll(() =>
      page
        .getByRole("menuitem")
        .elements()
        .map((one) => one.textContent?.trim()),
    )
    .toEqual(["Company", "Contact", "Deal", "TaskT", "NoteC"]);
});

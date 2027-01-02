import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { kinds } from "@/features/shell/joined";
import { Activity } from "@/features/records/activity";
import { StayedValue } from "@/features/records/stayed";
import { createRecords } from "@/sync/records/records";
import type { Entry, Field, RecordData } from "@/sync/records/types";
import "@/styles/globals.css";
import { InCrm } from "./in-crm";

const about = { needed: false, made: false, operators: [] };
const text = { type: "text", longest: 400, lines: false } as const;
const fields: Record<string, Field[]> = {
  note: [
    { field: "title", name: "Title", ...about, ...text },
    { field: "text", name: "Text", ...about, type: "text", longest: 50_000, lines: true },
  ],
  company: [{ field: "location", name: "Location", ...about, ...text }],
};
const nora = { name: "Nora Berg", username: "nora" };
const mia = { name: "Mia Lind", username: "mia" };
// Just after midnight, what happened some minutes ago was yesterday.
const noon = new Date().setHours(12, 0, 0, 0);
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: noon }));
afterEach(() => void vi.useRealTimers());
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const berg = { kind: "company", id: "berg", version: 1, name: "Berg & Co", location: "Oslo" };
type Told = RecordData & Record<string, unknown>;

const note = (id: string, title: string, words = ""): Told => ({
  ...{ kind: "note", id, version: 1, name: title || "Untitled", title, text: words },
  ...{ created_at: ago(5), added_by: "nora", about: [{ kind: "company", id: "berg" }] },
});
const task = (id: string, title: string): Told => ({
  ...{ kind: "task", id, version: 1, name: title, title, finished_at: ago(5) },
});
const file = (id: string, name: string): Told => ({
  ...{ kind: "file", id, version: 1, name, size: 9, media_type: "application/zip" },
  ...{ created_at: ago(5), added_by: "nora" },
});
/** One stands on the timeline so many minutes ago. */
const stands = ({ kind, id }: Told, minutes: number, by: object = { person: nora }) =>
  ({ entry: "pointer", kind, id, at: ago(minutes), ...by }) as Entry;
const moved = (at: number, minutes: number) =>
  ({
    ...{ entry: "change", id: `m${String(at)}`, revision: at, kind: "company", record_id: "berg" },
    ...{ what: "edited", at: ago(minutes), person: nora, in_force: true, count: 1, version: 1 },
    fields: [{ field: "location", before: "Bergen", after: "Oslo" }],
  }) as unknown as Entry;

/** The page of a company, and a server that others write to. */
async function open(
  start: { records?: Told[]; entries: Entry[] },
  { size = 25, limit, canEdit = true }: { size?: number; limit?: number; canEdit?: boolean } = {},
) {
  let revision = 9;
  let [entries, all] = [start.entries, [berg, ...(start.records ?? [])] as Told[]];
  const point = () => ({ revision, mark: `at ${String(revision)}` });
  const nothing = () => Promise.resolve(undefined);
  const asked: (string | undefined)[] = [];
  let held: Promise<void> | undefined;
  const short = (one: Told) =>
    one.kind === "note"
      ? { ...one, text: undefined, partial: true, excerpt: String(one["text"]).slice(0, 160) }
      : one;
  const nobody = { linked: [], people: [] };
  const kindOf = (one: Entry) => (one.entry === "pointer" ? one.kind : "change");
  const engine = createRecords(
    kinds,
    {
      ...{ list: nothing, ids: nothing, hits: nothing, board: nothing, column: nothing },
      ...{ similar: nothing, add: nothing, change: nothing, erase: nothing, run: nothing },
      ...{
        keepRun: nothing,
        large: nothing,
        job: nothing,
        stopJob: nothing,
        trashedFields: nothing,
        countedFields: nothing,
        option: nothing,
        field: nothing,
        mentions: nothing,
        stays: nothing,
      },
      ...{ subjects: nothing, put: nothing, undo: nothing, save: nothing },
      move(_, [one], to) {
        all = all.map((other) =>
          other.id === one!.id && to === "trash" ? { ...other, trashed_at: ago(0) } : other,
        );
        entries = entries.filter(({ id }) => id !== one!.id);
        revision++;
        return Promise.resolve({ ...point(), taken: [] });
      },
      read: (ids) =>
        Promise.resolve({
          ...{ ...point(), ...nobody },
          records: structuredClone(all.filter(({ id }) => ids.includes(id))),
        }),
      async history({ show }, cursor, most = size) {
        asked.push(show);
        await held;
        const those = entries.filter((one) => !show || kindOf(one) === show);
        const from = Number(cursor ?? 0);
        const some = those.slice(from, from + most);
        const older = those.length - from - some.length;
        return structuredClone({
          ...{ ...point(), people: [], entries: some, older },
          linked: all.filter(({ id }) => some.some((one) => one.id === id)).map(short),
          available: [...new Set(entries.map(kindOf))],
          next: older ? String(from + some.length) : null,
        });
      },
      fields: (kind) => Promise.resolve(fields[kind] ?? []),
    },
    {
      ...{ restored: () => {}, unsaved: () => {} },
    },
  );
  await Promise.all(Object.keys(fields).map((kind) => engine.learn(kind)));
  engine.show(["berg"]);
  await expect.poll(() => engine.get("berg")).toBeDefined();
  await page.viewport(700, 700);
  const view = await render(
    <InCrm
      records={engine}
      canEdit={canEdit}
      members={[
        { ...nora, account_id: "nora", role: "owner" },
        { ...mia, account_id: "mia", role: "editor" },
      ]}
    >
      <Activity
        about={{ kind: "company", id: "berg" }}
        empty="Nothing here yet."
        {...(limit !== undefined && { limit })}
      />
    </InCrm>,
  );
  return {
    ...{ asked, engine, view },
    /** Somebody else did this, and the page hears of it. */
    async happens(next: { records?: Told[]; entries?: Entry[] }, kind: string, id: string) {
      revision++;
      const before = engine.point()!;
      if (next.records)
        all = [...all.filter((o) => !next.records!.some((n) => n.id === o.id)), ...next.records];
      entries = next.entries ?? entries;
      engine.hear(before, { ...point(), known: true, changed: [{ kind, id }], many: [] });
      await expect.poll(() => engine.point()?.revision).toBe(revision);
    },
    entries: () => entries,
    hold() {
      let go = () => {};
      held = new Promise((resolve) => (go = resolve));
      return () => ((held = undefined), go());
    },
  };
}
const said = () =>
  [...document.querySelectorAll('[aria-label="Activity"] > li')].map((one) =>
    [...one.querySelectorAll("p, ol button > span, ul, h4")]
      .filter((part) => !part.closest("p button"))
      .map((part) => part.textContent)
      .join(" | "),
  );
const button = (name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });
const choices = () =>
  [...document.querySelectorAll('[aria-label="What shows"] button')].map(
    (one) => `${one.textContent}${one.getAttribute("aria-pressed") === "true" ? "*" : ""}`,
  );
const signs = () =>
  [...document.querySelectorAll('[aria-label="Activity"] > li svg')].map((one) =>
    [...one.classList].find((name) => name.startsWith("lucide-")),
  );
const [call, offer, draft] = [
  note("call", "Call", "They want to begin in May."),
  task("offer", "Send the offer"),
  file("draft", "Draft.zip"),
];
const all = { records: [call, offer, draft, note("empty", "")] };

it("says who wrote, finished and added something, with the sign of what it was", async () => {
  await open({
    ...all,
    entries: [
      stands(call, 3),
      stands(offer, 4, { person: mia }),
      stands(draft, 5, { person: nora, agent: "Helper" }),
      stands(note("empty", ""), 6, { person: mia, agent: "Helper" }),
      moved(1, 7),
    ],
  });
  await expect
    .poll(said)
    .toEqual([
      "Today | Nora Berg wrote a note | Call | They want to begin in May.",
      "Mia Lind finished Send the offer",
      "Helper for Nora Berg added Draft.zipDraft.zip",
      "Helper for Mia Lind wrote a note | Untitled | Empty",
      "Nora Berg changed the location from Bergen to Oslo",
    ]);
  const [book, check, paper] = ["notebook-pen", "check", "file-text"].map((n) => `lucide-${n}`);
  const bot = "lucide-bot";
  expect(signs()).toEqual([book, check, bot, paper, bot, book, "lucide-undo-2"]);
  // Nobody takes back that a task is done from here, and it leads nowhere.
  const done = document.querySelectorAll('[aria-label="Activity"] > li')[1]!;
  expect(done.querySelectorAll("button, a")).toHaveLength(0);
  await button("Draft.zip").click();
  await expect.element(page.getByRole("dialog", { name: "Draft.zip" })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(button("Draft.zip")).toHaveFocus();
});

it("shows one kind alone, and counts that kind alone", async () => {
  const many = Array.from({ length: 5 }, (_, at) => note(`n${String(at)}`, `Note ${String(at)}`));
  const p = await open(
    {
      records: [...many, offer],
      entries: [...many.map((one, at) => stands(one, at + 2)), stands(offer, 20), moved(1, 30)],
    },
    { size: 3 },
  );
  await expect.poll(choices).toEqual(["All*", "Notes", "Tasks", "Changes"]);
  await expect.element(button("Show older, 4 more")).toBeVisible();
  const go = p.hold();
  await button("Notes").click();
  // What was there stays until the answer comes.
  expect(said()).toHaveLength(3);
  go();
  await expect.element(button("Show older, 2 more")).toBeVisible();
  expect(p.asked).toEqual([undefined, "note"]);
  await button("Show older, 2 more").click();
  await expect.poll(said).toHaveLength(5);
  expect(choices()).toEqual(["All", "Notes*", "Tasks", "Changes"]);
  await button("Tasks").click();
  await expect.poll(said).toEqual(["Today | Nora Berg finished Send the offer"]);
  await button("All").click();
  await expect.poll(said).toHaveLength(3);
});

it("leads back to everything once the last one of a kind is gone", async () => {
  const p = await open({
    ...all,
    entries: [stands(call, 3), stands(offer, 4), moved(1, 7)],
  });
  await button("Tasks").click();
  await expect.poll(said).toHaveLength(1);
  // Somebody opens it again.
  const { finished_at: _, ...opened } = offer;
  const left = p.entries().filter(({ id }) => id !== "offer");
  await p.happens({ records: [{ ...opened, version: 2 } as Told], entries: left }, "task", "offer");
  await expect.poll(choices).toEqual(["All*", "Notes", "Changes"]);
  expect(said()).toHaveLength(2);
  await expect.element(button("All")).toHaveFocus();
  await button("Notes").click();
  await button(/^Call/).click();
  await button("Delete the note").click();
  await expect.poll(choices).toEqual(["All*", "Notes", "Changes"]);
  await p.happens({}, "note", "call");
  // Only one kind is left, so there is nothing to choose.
  await expect.poll(choices).toEqual([]);
  await expect.poll(said).toEqual(["Today | Nora Berg changed the location from Bergen to Oslo"]);
  expect(document.activeElement).not.toBe(document.body);
});

it("has nothing to choose with one kind, and none of it for one field", async () => {
  await open({ entries: [moved(1, 7)] });
  await expect.poll(said).toHaveLength(1);
  expect(choices()).toEqual([]);
});

it("keeps a note open and the cursor in it, whatever others do to its line", async () => {
  const p = await open({ ...all, entries: [stands(call, 3), moved(1, 7)] });
  await button(/^Call/).click();
  const title = page.getByRole("textbox", { name: "Title of the note" });
  await title.click();
  await expect.element(title).toHaveFocus();
  const field = title.element();
  const stays = async () => {
    await new Promise((go) => setTimeout(go, 100));
    expect(document.activeElement).toBe(field);
  };
  await p.happens(
    { records: [offer], entries: [stands(offer, 0), ...p.entries()] },
    "task",
    "offer",
  );
  await expect.poll(said, { timeout: 4000 }).toHaveLength(3);
  await stays();
  // It is about somebody else now.
  await p.happens({ entries: [stands(offer, 0), moved(1, 7)] }, "note", "call");
  await expect.poll(() => p.asked.length, { timeout: 4000 }).toBe(3);
  await stays();
  expect(said()[1]).toContain("wrote a note");
  await button(/^Call/).click();
  await expect.poll(said).toHaveLength(2);
});

it("says of a closed note that what somebody wrote in it is not saved yet", async () => {
  await open({ ...all, entries: [stands(call, 3), moved(1, 7)] });
  await button(/^Call/).click();
  await page.getByRole("textbox", { name: "Title of the note" }).fill("Visit");
  await button(/^Visit/).click();
  await expect.element(page.getByText("Not saved yet")).toBeVisible();
});

it("closes a note that a colleague deletes, and the keyboard stays there", async () => {
  const p = await open({ ...all, entries: [stands(call, 3), moved(1, 7)] });
  await button(/^Call/).click();
  await page.getByRole("textbox", { name: "Title of the note" }).click();
  const gone = { ...call, trashed_at: ago(0), version: 2 };
  await p.happens({ records: [gone], entries: [moved(1, 7)] }, "note", "call");
  await expect.poll(said).toHaveLength(1);
  const { activeElement } = document;
  expect(activeElement).not.toBe(document.body);
  let passed = 0;
  const heard = (event: KeyboardEvent) => void (passed += event.key === "j" ? 1 : 0);
  document.addEventListener("keydown", heard);
  await userEvent.keyboard("j");
  document.removeEventListener("keydown", heard);
  expect(passed).toBe(0);
  // One that comes back is closed.
  await p.happens(
    { records: [{ ...call, version: 3 }], entries: [stands(call, 3), moved(1, 7)] },
    "note",
    "call",
  );
  await expect.poll(said, { timeout: 4000 }).toHaveLength(2);
  expect(page.getByRole("textbox").query()).toBeNull();
});

it("folds changes only where nothing stands between them, and keeps what is open", async () => {
  const days = [moved(6, 2), moved(5, 3), moved(4, 4)];
  const before = [moved(3, 6), moved(2, 7), moved(1, 8)];
  const p = await open({ ...all, entries: [...days, stands(call, 5), ...before] });
  await expect.poll(said).toHaveLength(3);
  await button(/made 3 changes/)
    .first()
    .click();
  const isOpen = () =>
    [...document.querySelectorAll('[aria-label="Activity"] > li')].map(
      (one) => !!one.querySelector("ul"),
    );
  await expect.poll(isOpen).toEqual([true, false, false]);
  // A file that somebody says is from before splits it.
  await p.happens({ records: [draft], entries: [moved(7, 1), ...p.entries()] }, "company", "berg");
  await expect.element(button(/made 4 changes/)).toBeVisible();
  expect(isOpen()).toEqual([true, false, false]);
});

it("has the newest six in the overview by their titles, and opens a note there", async () => {
  const many = Array.from({ length: 7 }, (_, at) =>
    note(`n${String(at)}`, `Note ${String(at)}`, "Words"),
  );
  await open({ records: many, entries: many.map((one, at) => stands(one, at)) }, { limit: 6 });
  await expect.poll(said).toHaveLength(6);
  expect(choices()).toEqual([]);
  expect(said()[0]).toBe("Nora Berg wrote a note | Note 0");
  const times = [...document.querySelectorAll("time")].map((one) => one.textContent);
  expect(times[0]).toBe("Just now");
  expect(times[1]).toMatch(/^\d\d:\d\d$|Yesterday/);
  await button("Note 2").click();
  await expect.element(page.getByRole("textbox", { name: "Title of the note" })).toBeVisible();
  await expect.element(button("Note 2")).toHaveAttribute("aria-expanded", "true");
});

it("lets a Viewer read everything and write nothing", async () => {
  await open({ ...all, entries: [stands(call, 3), moved(1, 7)] }, { canEdit: false });
  await button(/^Call/).click();
  await expect.element(page.getByRole("article", { name: "Call" })).toBeVisible();
  expect(page.getByRole("textbox").query()).toBeNull();
  expect(button(/Undo|Delete/).query()).toBeNull();
});

it("says why an undo left somebody there who was added", async () => {
  const { engine } = await open({ entries: [] });
  const stayed = { kind: "company", id: "berg", because: "about" } as const;
  await render(
    <InCrm records={engine}>
      <p data-testid="stayed">
        <StayedValue one={stayed as never} />
      </p>
    </InCrm>,
  );
  await expect
    .element(page.getByTestId("stayed"))
    .toHaveTextContent("Berg & Co stayed. A note, a task or a file is about it since.");
});

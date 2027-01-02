import { Toast } from "@base-ui/react/toast";
import { createClientWith } from "@snowblocks/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps } from "react";
import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { kinds, recordKinds } from "@/features/native-blocks/crm/kinds";
import { Messages } from "@/features/records/messages";
import { useRowsHeld } from "@/features/records/table/use-rows-held";
import {
  RecordsProvider,
  useSource,
  type Opening,
  type OpeningBeside,
} from "@/features/records/source";
import { RecordTable } from "@/features/records/table/record-table";
import { Ticked } from "@/features/records/table/ticked";
import { useTicks } from "@/features/records/table/ticks";
import { cellOf } from "@/sync/records/columns";
import { createRecords } from "@/sync/records/records";
import type { EditField, Field, Large, Query, RecordData } from "@/sync/records/types";
import "@/styles/globals.css";
import { jobTitle } from "./records/job-title";

const about = (field: string, name: string) => ({
  ...{ field, name, needed: false, made: false },
  operators: [],
});
const line = { type: "text", longest: 200, lines: false } as const;
const option = (id: string, name: string) => ({ id, name, colour: "blue" });
const fields: Field[] = [
  { ...about("first_name", "First name"), ...line },
  { ...about("last_name", "Last name"), ...line },
  {
    ...about("companies", "Companies"),
    type: "link",
    kind: "company",
    most: 20,
    parts: [jobTitle],
  },
  { ...about("main_company", "Main company"), type: "main", of: "companies" },
  { ...about("emails", "Email addresses"), type: "email", most: 20 },
  { ...about("main_email", "Main email address"), type: "main", of: "emails" },
  {
    ...about("status", "Status"),
    type: "choice",
    options: [option("p", "Prospect"), option("c", "Customer")],
  },
  { ...about("owner", "Owner"), type: "person", edits: false },
  { ...about("location", "Location"), ...line },
  { ...about("created_at", "Created"), type: "moment", made: true },
];
const people = [
  { account_id: "nora", name: "Nora Berg", username: "nora" },
  { account_id: "mia", name: "Mia Lind", username: "mia" },
];
/** The table with its rows, as a page has it. */
function Held({
  kind,
  query = usual,
  columns,
}: {
  kind: "contact" | "company";
  query?: Query | undefined;
  columns: { name: string; width: number }[];
}) {
  const { records, canEdit } = useSource();
  const rows = useRowsHeld(records, query);
  const ticks = useTicks(records, { ...rows, count: rows.count }, "");
  const remove = (ids: string[]) => {
    records.deleteAll(
      ids.map((id) => ({ kind, id })),
      "contacts",
    );
    ticks.clear();
  };
  return (
    <>
      <RecordTable
        {...{ kind, query, rows, columns, remove }}
        many="Contacts"
        widthOf={() => 220}
        sort={[]}
        look=""
        ticks={canEdit ? ticks : undefined}
        {...{ asked: undefined, found: undefined, start: undefined, opened: undefined }}
        {...{ closePeek: undefined, after: null }}
        {...{ arrange: () => {}, filter: () => {}, leave: () => {} }}
      />
      <Ticked {...{ kind, ticks, remove }} count={rows.count ?? 0} clear={ticks.clear} />
    </>
  );
}
type Saved = RecordData & Record<string, unknown>;
const names = ["name", "main_email", "status", "owner", "location"];
const usual: Query = { kind: "contact" };
const count = (many: number) =>
  page.getByRole("status").filter({ hasText: new RegExp(`^Count\\s*${String(many)}$`) });

/** A table of contacts, and a server that saves what it is sent. */
async function open({
  rows = 10,
  canEdit = true,
  columns = names,
  first = {},
  lind = {},
  all = Promise.resolve(),
  /** So many IDs come in one answer after the first rows. */
  part = Infinity,
} = {}) {
  let revision = 1;
  let can = fields;
  /** What each answer about single records waits for. */
  const now: { reads?: Promise<void>; refuses?: boolean; ids?: Promise<unknown> } = {};
  const saved = new Map<string, Saved>();
  for (let i = 0; i < rows; i++) {
    const [id, name] = [`id-${String(i)}`, `Person ${String(i).padStart(3, "0")}`];
    const [first_name, last_name] = name.split(" ") as [string, string];
    saved.set(id, {
      ...{ kind: "contact", id, version: 1, name, first_name, last_name },
      ...{ status: "p", owner: "nora", location: "Turku", created_at: "2026-01-05T10:00:00Z" },
      ...(i === 0 && first),
    } as Saved);
  }
  const companies = [
    { kind: "company", id: "berg", version: 1, name: "Berg", status: "c" },
    { kind: "company", id: "lind", version: 1, name: "Lind", ...lind },
  ];
  /** Whoever searches for a company waits until these are called. */
  const searches: (() => void)[] = [];
  const point = () => ({
    ...{ revision, mark: "one", depends_on: ["contact"], linked: companies, people: [] },
  });
  const id = (value: unknown) => (value as { id?: string } | null)?.id ?? value;
  let sent = 0;
  function save(of: string, edits: EditField[]) {
    const record = saved.get(of)!;
    for (const { field, saw, want } of edits) {
      const isSeveral = fields.find((one) => one.field === field)?.most;
      const all = isSeveral ? ((record[field] as unknown[] | undefined) ?? []) : [];
      const others = all.filter((one) => id(one) !== id(saw));
      record[field] = isSeveral ? (want ? [...others, want] : others) : (want ?? undefined);
    }
    record.version++;
    revision++;
    sent++;
  }
  const there = ({ sort, where }: Partial<Query> = {}) => {
    const all = [...saved.values()].filter((one) => !one.trashed_at);
    const found = where ? all.filter((one) => one.location === where[0]!.value) : all;
    return sort?.[0]?.descending ? found.reverse() : found;
  };
  /** The IDs of each change, the last one last. */
  const moves: string[][] = [];
  const larges: Large[] = [];
  function trash(ids: string[], trashed_at: string | null) {
    revision++;
    moves.push(ids);
    for (const one of ids) {
      const record = saved.get(one)!;
      saved.set(one, { ...record, trashed_at, version: record.version + 1 });
    }
  }
  const records = createRecords(
    kinds,
    {
      async list(query) {
        if (query.kind === "company") {
          await new Promise<void>((go) => searches.push(go));
          return { ...point(), count: 2, next: null, records: companies };
        }
        return {
          ...{ ...point(), count: there(query).length, next: "50" },
          records: structuredClone(there(query).slice(0, 50)),
        };
      },
      async ids(query, cursor) {
        await all;
        await now.ids;
        const [ids, to] = [there(query).map((one) => one.id), Number(cursor) + part];
        return {
          ...{ ...point(), ids: ids.slice(Number(cursor), to) },
          next: to < ids.length ? String(to) : null,
        };
      },
      async read(ids) {
        await now.reads;
        return {
          ...point(),
          records: structuredClone(ids.flatMap((one) => saved.get(one) ?? [])),
        };
      },
      save: (_, __, of, edits) => {
        if (now.refuses) return Promise.resolve({ problem: "forbidden" });
        save(of, edits);
        const { version } = saved.get(of)!;
        return Promise.resolve({ version, revision, mark: "one" });
      },
      hits: () => Promise.resolve(undefined),
      board: () => Promise.resolve(undefined),
      column: () => Promise.resolve(undefined),
      history: () => Promise.resolve({ ...point(), entries: [], linked: [], people: [] }),
      fields: () => Promise.resolve(can),
      similar: () => Promise.resolve({ similar: [], links_to: null }),
      add: () => Promise.resolve(undefined),
      move: (_, all) => {
        trash(
          all.map((one) => one.id),
          "2026-01-06T10:00:00Z",
        );
        return Promise.resolve({ revision, mark: "one", taken: [] });
      },
      undo: (undo) => {
        trash(moves.at(-1)!, null);
        const none = { changes: 1, records: 1, left: 0, stayed: [], stayed_count: 0 };
        return Promise.resolve({ undo, ...none, ...point() });
      },
      change: () => Promise.resolve(undefined),
      erase: () => Promise.resolve(undefined),
      run: () => Promise.resolve(undefined),
      option: () => Promise.resolve(undefined),
      field: () => Promise.resolve(undefined),
      keepRun: () => Promise.resolve(undefined),
      trashedFields: () => Promise.resolve(undefined),
      countedFields: () => Promise.resolve(undefined),
      mentions: () => Promise.resolve(undefined),
      large: (_, what) => {
        larges.push(what);
        return Promise.resolve(undefined);
      },
      job: () => Promise.resolve(undefined),
      stopJob: () => Promise.resolve(undefined),
      stays: () => Promise.resolve(undefined),
      subjects: () => Promise.resolve(undefined),
      put: () => Promise.resolve(undefined),
    },
    { restored: () => {}, unsaved: () => {} },
  );
  await Promise.all(["contact", "company"].map(records.learn));
  const client = createClientWith("https://north.example.test", () =>
    Promise.resolve(Response.json(people.map((one) => ({ ...one, role: "member" })))),
  );
  const team = {
    ...{ client, actor: { instance_id: "one", account_id: "nora" }, workspace: {} },
    ...{ signedOut: () => {}, recheck: () => {} },
  } as unknown as ComponentProps<typeof RecordsProvider>["people"];
  const opened: [string, Opening | OpeningBeside | undefined, "beside"?][] = [];
  const cache = new QueryClient();
  const drawn = (canEdit: boolean, query?: Query) => (
    <QueryClientProvider client={cache}>
      <RecordsProvider
        kinds={recordKinds}
        {...{ records, canEdit }}
        people={team}
        open={(_, one, how) => void opened.push([one, how])}
        beside={(_, one, how) => void opened.push([one, how, "beside"])}
      >
        <Toast.Provider>
          <Messages />
          <div className="flex h-96 w-200 flex-col">
            <Held
              kind="contact"
              query={query}
              columns={columns.map((name) => ({ name, width: 220 }))}
            />
          </div>
        </Toast.Provider>
      </RecordsProvider>
    </QueryClientProvider>
  );
  const { rerender } = await render(drawn(canEdit));
  const grid = page.getByRole("grid");
  await expect.element(page.getByText("Person 000")).toBeVisible();
  (grid.element() as HTMLElement).focus();
  // On the first cell, whether the keyboard brought them there or something else.
  await userEvent.keyboard("{ArrowDown}{ArrowUp}");
  return {
    ...{ grid, saved, records, opened, moves, larges, searches, now },
    may: (canEdit: boolean) => rerender(drawn(canEdit)),
    /** They sort or filter. */
    ask: (query: Query) => rerender(drawn(true, query)),
    /** Somebody else changes this one. */
    async change(id: string, fields: object) {
      const before = { revision, mark: "one", seen: [] };
      const record = saved.get(id)!;
      saved.set(id, { ...record, ...fields, version: record.version + 1 });
      revision++;
      const changed = [{ kind: "contact", id }];
      records.hear(before, { revision, mark: "one", known: true, changed, many: [] });
      await Promise.resolve();
    },
    /** Somebody else deletes these. */
    async other(ids: string[]) {
      const before = { revision, mark: "one", seen: [] };
      trash(ids, "2026-01-06T10:00:00Z");
      const changed = ids.map((id) => ({ kind: "contact", id }));
      records.hear(before, { revision, mark: "one", known: true, changed, many: [] });
      await Promise.resolve();
    },
    /** Somebody else calls every option by another name. */
    async rename(name: string) {
      const before = { revision, mark: "one", seen: [] };
      can = fields.map((field) =>
        field.type === "choice"
          ? { ...field, options: field.options.map((one) => ({ ...one, name })) }
          : field,
      );
      revision++;
      const news = { known: true, options: true, changed: [], many: [] };
      records.hear(before, { revision, mark: "one", ...news });
      await Promise.resolve();
    },
    sent: () => sent,
    /** The selected cell, such as "3 status". */
    at: () => {
      const cell = grid.element().getAttribute("aria-activedescendant");
      return cell?.replace(/^cell-id-(\d+)-/, "$1 ");
    },
    cell: (row: number, column: string) =>
      document.getElementById(`cell-id-${String(row)}-${column}`)!,
  };
}
const mod = navigator.platform.startsWith("Mac") ? "Meta" : "Control";
const held = (key: string) => `{${mod}>}${key}{/${mod}}`;

it("changes fifty cells with the keyboard alone", async () => {
  const p = await open();
  for (let row = 0; row < 10; row++) {
    const n = String(row);
    // The name opens with Enter, and typing replaces what the others say.
    await userEvent.keyboard(`{F2}${held("a")}Ada King${n}{Tab}`);
    await userEvent.keyboard(`ada${n}@one.example{Tab}`);
    await userEvent.keyboard("cus");
    await expect
      .element(page.getByRole("option", { name: "Customer" }))
      .toHaveAttribute("data-highlighted");
    await userEvent.keyboard("{Tab}");
    // Tab chose nothing, so they go back and choose.
    await userEvent.keyboard("{ArrowLeft}cus");
    await expect.element(page.getByRole("combobox", { name: "Search status" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(p.at).toBe(`${String(Math.min(9, row + 1))} status`);
    await userEvent.keyboard(`${row < 9 ? "{ArrowUp}" : ""}{ArrowRight}mia`);
    await expect.element(page.getByRole("combobox", { name: "Search owner" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(p.at).toBe(`${String(Math.min(9, row + 1))} owner`);
    await userEvent.keyboard(`${row < 9 ? "{ArrowUp}" : ""}{ArrowRight}Oulu ${n}{Enter}{Home}`);
  }
  await expect.poll(p.sent).toBe(50);
  for (const [at, record] of [...p.saved.values()].entries())
    expect(record).toMatchObject({
      ...{ first_name: "Ada", last_name: `King${String(at)}`, status: "c", owner: "mia" },
      ...{ emails: [`ada${String(at)}@one.example`], location: `Oulu ${String(at)}` },
    });
  // Several hundred real key presses, 15 s by themselves and four times that on a busy machine.
}, 120_000);

it("goes to every place with the keyboard, and leaves with Tab once no cell is selected", async () => {
  let goOn = () => {};
  const p = await open({ rows: 200, all: new Promise<void>((go) => (goOn = go)) });
  const goes = async (keys: string, to: string | undefined) => {
    await userEvent.keyboard(keys);
    await expect.poll(p.at, { message: keys }).toBe(to);
  };
  // No key leads behind the rows that are known, and from there they go on once more are here.
  await goes("{PageDown}".repeat(8), "49 name");
  await goes("{ArrowDown}", "49 name");
  goOn();
  await expect.poll(() => p.records.list(usual).get().ids.length).toBe(200);
  await goes("{ArrowDown}", "50 name");
  await goes(held("{ArrowUp}"), "0 name");
  await goes("jjk", "1 name");
  await goes("{End}", "1 location");
  await goes("{Enter}", "1 location");
  await expect.element(p.grid.getByRole("textbox")).toHaveFocus();
  await goes("{Escape}", "1 location");
  await expect.element(p.grid).toHaveFocus();
  await goes("{Tab}", "2 name");
  await goes("{Shift>}{Tab}{/Shift}", "1 location");
  await goes("{Home}", "1 name");
  await goes(held("{ArrowRight}"), "1 location");
  await goes(held("{ArrowDown}"), "199 location");
  // After the last cell Tab leaves the table, and the cell stays for whoever comes back.
  await goes("{Tab}", "199 location");
  await expect.element(p.grid).not.toHaveFocus();
  (p.grid.element() as HTMLElement).focus();
  await goes(held("{ArrowUp}"), "0 location");
  await goes("{PageDown}", "7 location");
  await goes("{PageUp}", "0 location");
  // On its name Enter opens it, and Space opens it beside the table from every cell.
  await goes(" {Home}{Enter}", "0 name");
  expect(p.opened).toEqual([
    ["id-0", { from: usual, isToggle: true }, "beside"],
    ["id-0", { from: usual }],
  ]);
  await goes("{Escape}", undefined);
  await expect.element(p.grid).toHaveFocus();
  await userEvent.keyboard("{Tab}");
  await expect.element(p.grid).not.toHaveFocus();
  expect(p.sent()).toBe(0);
});

it("selects rows, also those that nobody has seen yet, and leaves them with Escape", async () => {
  const p = await open({ rows: 200 });
  const ticked = () => p.grid.element().querySelectorAll('[role="row"][aria-selected="true"]');
  const everything = p.grid.getByRole("checkbox", { name: "Select every row" });
  await userEvent.keyboard("xjx");
  await expect.poll(() => ticked().length).toBe(2);
  await expect.element(everything).toHaveAttribute("aria-checked", "mixed");
  await userEvent.keyboard(held("a"));
  await expect.element(everything).toBeChecked();
  await userEvent.keyboard(`${held("{ArrowDown}")}`);
  await expect.poll(p.at).toBe("199 name");
  await expect.element(p.grid.getByRole("checkbox", { name: "Select Person 199" })).toBeChecked();
  // One less than all, and the cell stays when they clear the rest.
  await userEvent.keyboard("x");
  await expect.element(everything).toHaveAttribute("aria-checked", "mixed");
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => ticked().length).toBe(0);
  expect(p.at()).toBe("199 name");
  // The menu of a row gives the keyboard back.
  await userEvent.keyboard("{Shift>}{F10}{/Shift}");
  await expect.element(page.getByRole("menuitem", { name: "Copy name" })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(p.grid).toHaveFocus();
  expect(p.at()).toBe("199 name");
  expect(p.sent()).toBe(0);
});

const backwards: Query = { kind: "contact", sort: [{ field: "name", descending: true }] };
it("stays at the same person after another order, also while the rest of it is on its way", async () => {
  const p = await open({ rows: 200 });
  await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowRight}");
  expect(p.at()).toBe("3 main_email");
  let goOn = () => {};
  p.now.ids = new Promise<void>((go) => (goOn = go));
  await p.ask(backwards);
  await expect.element(page.getByText("Person 199")).toBeVisible();
  // Nobody knows yet where the person stands, so no key is for anybody.
  await userEvent.keyboard("{ArrowDown}{Delete}x");
  expect(p.at()).toBe("3 main_email");
  goOn();
  await expect.poll(() => p.records.list(backwards).get().ids.length).toBe(200);
  expect(p.at()).toBe("3 main_email");
  await userEvent.keyboard("{ArrowDown}");
  await expect.poll(p.at).toBe("2 main_email");
  expect(p.sent()).toBe(0);
});

it("selects nobody else where a person is too far down, or not in the list", async () => {
  const p = await open({ rows: 2000, part: 700, first: { location: "Oslo" } });
  await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}");
  expect(p.at()).toBe("3 name");
  await p.ask(backwards);
  await expect.poll(() => p.records.list(backwards).get().ids.length).toBe(750);
  await expect.poll(p.at).toBeUndefined();
  await userEvent.keyboard("{Delete}");
  await userEvent.keyboard("{ArrowDown}");
  await expect.poll(p.at).toBe("1999 name");
  // The rows that somebody deletes make way for the next, also where not all are known.
  p.records.delete({ kind: "contact", id: "id-1999" });
  await expect.poll(p.at).toBe("1998 name");
  await p.ask({ kind: "contact", where: [{ field: "location", is: "is", value: "Oslo" }] });
  await expect.element(page.getByText("Person 000")).toBeVisible();
  await expect.poll(p.at).toBeUndefined();
  expect(p.sent()).toBe(0);
});

it("empties with Backspace, never with Space, and pastes what was copied", async () => {
  const p = await open({ rows: 3 });
  await userEvent.keyboard(`{End}{Enter}{Enter}`);
  expect(p.saved.get("id-0")!["location"]).toBe("Turku");
  await userEvent.keyboard("{Backspace}");
  await expect.poll(() => p.saved.get("id-1")!["location"]).toBeUndefined();
  // A choice goes to another row by its ID.
  p.records.set({ kind: "contact", id: "id-2", column: "status" }, "c");
  await userEvent.keyboard(`{ArrowDown}{ArrowLeft}{ArrowLeft}${held("c")}{ArrowUp}${held("v")}`);
  await expect.poll(() => p.saved.get("id-1")!["status"]).toBe("c");
  // A text that is no option changes nothing and says so.
  await userEvent.keyboard(`{Home}${held("c")}{ArrowRight}{ArrowRight}${held("v")}`);
  await expect.element(page.getByText("Status has no option “Person 001”.")).toBeVisible();
  expect(p.saved.get("id-1")!["status"]).toBe("c");
});

it("pastes the name of a company only while the cell says what it said", async () => {
  const p = await open({ rows: 2, columns: ["name", "location", "main_company"] });
  const cell = { kind: "contact", id: "id-0", column: "main_company" };
  // The name of a company, copied as a text.
  p.records.set({ ...cell, column: "location" }, "Berg");
  await expect.poll(p.sent).toBe(1);
  const paste = async (times: number) => {
    await userEvent.keyboard(held("v"));
    await expect.poll(() => p.searches.length).toBe(times);
  };
  await userEvent.keyboard(`{ArrowRight}${held("c")}{ArrowRight}`);
  await paste(1);
  p.records.set(cell, "lind");
  await expect.poll(p.sent).toBe(2);
  p.searches[0]!();
  await expect.element(page.getByText("This changed meanwhile. Paste again.")).toBeVisible();
  expect(p.records.cell(cell).text).toBe("lind");
  await paste(2);
  p.searches[1]!();
  await expect.poll(() => p.records.cell(cell).text).toBe("berg");
  // What a colleague writes about their work there goes with the company, so it counts too.
  p.records.set(cell, "lind");
  await expect.poll(() => p.saved.get("id-0")!["main_company"]).toBe("lind");
  await paste(3);
  const companies = [{ id: "lind", job_title: "CEO" }];
  await p.change("id-0", { companies });
  await expect.poll(() => p.records.get("id-0")).toMatchObject({ companies });
  p.searches[2]!();
  await expect.element(page.getByText("This changed meanwhile. Paste again.")).toBeVisible();
  expect(p.records.cell(cell).text).toBe("lind");
});

it("copies nothing of a company in the trash, which the cell does not show", async () => {
  const p = await open({
    ...{ rows: 2, columns: ["name", "main_company"] },
    first: { companies: [{ id: "lind" }], main_company: "lind" },
    lind: { trashed_at: "2026-01-06T10:00:00Z" },
  });
  await userEvent.keyboard("{ArrowRight}");
  expect(p.cell(0, "main_company").textContent).toBe("");
  const event = new ClipboardEvent("copy", { clipboardData: new DataTransfer() });
  document.dispatchEvent(event);
  expect([...event.clipboardData!.types]).toEqual([]);
});

/** A table whose last row is far away and not read any more. The next answer waits for `read`. */
async function farAway(columns = names) {
  const p = await open({ rows: 50, columns });
  // It is far from what is in sight, so the page lets it go.
  await p.change("id-49", { location: "Oslo" });
  let read = () => {};
  p.now.reads = new Promise((go) => (read = go));
  await userEvent.keyboard(`${held("{ArrowDown}")}{End}`);
  await expect.poll(p.at).toBe(`49 ${columns.at(-1)!}`);
  expect(p.records.get("id-49")).toBeUndefined();
  return { ...p, read: () => read() };
}
const last = (p: Awaited<ReturnType<typeof farAway>>) => p.saved.get("id-49")!;

it("keeps every letter that somebody types before the record is there", async () => {
  const p = await farAway();
  await userEvent.keyboard("New York, NY");
  p.read();
  await expect.element(p.grid.getByRole("textbox")).toHaveValue("New York, NY");
  await userEvent.keyboard("C{Enter}");
  await expect.poll(() => last(p)["location"]).toBe("New York, NYC");
});

it("saves what somebody typed and left before the record is there", async () => {
  const p = await farAway();
  await userEvent.keyboard("+420 770{Tab}");
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  await expect.element(p.grid.getByText("+420 770")).toBeVisible();
  expect(p.sent()).toBe(0);
  p.read();
  await expect.poll(() => last(p)["location"]).toBe("+420 770");
});

it("types nothing into a cell out of sight after a click where no row is yet", async () => {
  let goOn = () => {};
  const p = await open({ rows: 200, all: new Promise<void>((go) => (goOn = go)) });
  // They change their mind while the last row is on its way.
  await userEvent.keyboard(`{End}${held("{ArrowDown}")}`);
  await expect.poll(p.at).toBe("0 location");
  const grid = p.grid.element();
  grid.scrollTop = 5000;
  await expect.poll(() => grid.scrollTop).toBe(5000);
  await userEvent.click(p.grid, { position: { x: 300, y: 150 } });
  await userEvent.keyboard("770{Enter}");
  expect(p.records.cell({ kind: "contact", id: "id-0", column: "location" }).text).toBe("Turku");
  expect(p.sent()).toBe(0);
  goOn();
  await expect.element(page.getByText("Person 125")).toBeVisible();
  expect(grid.getAttribute("aria-activedescendant")).toBeNull();
});

it("opens a list with every letter that somebody typed before the record is there", async () => {
  const p = await farAway(["name", "status"]);
  await userEvent.keyboard("cus");
  p.read();
  await expect.element(page.getByRole("option", { name: "Customer" })).toBeVisible();
  expect(page.getByRole("option").elements()).toHaveLength(1);
  await expect.element(page.getByRole("combobox", { name: "Search status" })).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => last(p)["status"]).toBe("c");
});

it("goes on with the whole text after somebody was only a reader for a while", async () => {
  const p = await open({ rows: 2 });
  p.now.refuses = true;
  await userEvent.keyboard("{End}321 321");
  await p.may(false);
  await expect.poll(p.records.needing).toHaveLength(1);
  await p.may(true);
  await expect.element(p.grid.getByRole("textbox")).toHaveValue("321 321");
});

it("goes on after what is there, also when somebody types before the record is", async () => {
  const p = await farAway();
  await userEvent.keyboard("{F2} We");
  p.read();
  await expect.element(p.grid.getByRole("textbox")).toHaveValue("Oslo We");
  await userEvent.keyboard("st{Enter}");
  await expect.poll(() => last(p)["location"]).toBe("Oslo West");
});

it("names a text as not saved once its cell closed under it", async () => {
  const p = await open({ rows: 2 });
  await userEvent.keyboard("{End}{Enter}, Finland");
  expect(p.records.needing()).toEqual([]);
  await p.other(["id-0"]);
  await expect
    .poll(p.records.needing)
    .toEqual([{ kind: "contact", id: "id-0", column: "location" }]);
  expect(p.records.cell(p.records.needing()[0]!)).toMatchObject({
    ...{ text: "Turku, Finland", state: "refused", problem: "trashed" },
  });
});

it("says why a cell cannot be changed here, and leads to where it can", async () => {
  const title = cellOf.part("companies.job_title");
  const p = await open({
    ...{ rows: 2, columns: ["name", title, "main_company", "status", "created_at"] },
    first: { status: "p", companies: [{ id: "berg", job_title: "CEO" }], main_company: "berg" },
  });
  // It is the status of the company, and that of a contact without one is theirs.
  await expect.poll(() => p.cell(0, "status").textContent).toBe("Customer");
  expect(p.cell(1, "status").textContent).toBe("Prospect");
  expect(p.cell(0, title).textContent).toBe("CEO");
  await userEvent.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}{Enter}");
  await expect.element(page.getByText("This is the status of Berg.")).toBeVisible();
  await userEvent.keyboard("{Tab}{Enter}");
  expect(p.opened.map(([id]) => id)).toEqual(["berg"]);
  await userEvent.keyboard("{Escape}{ArrowDown}{Home}{ArrowRight}{Enter}");
  await expect.element(page.getByText("A job title needs a company.")).toBeVisible();
  await userEvent.keyboard("{Escape}{End}{Enter}x{Backspace}");
  expect(p.cell(1, "created_at").textContent).toBe("5 Jan 2026");
  expect(p.sent()).toBe(0);
});

it("lets whoever only reads go around and copy, and change nothing", async () => {
  const p = await open({ rows: 2, canEdit: false });
  await userEvent.keyboard("{ArrowRight}{ArrowRight}{Enter}x{Backspace}j");
  // A letter is a command for them everywhere.
  expect(p.at()).toBe("1 status");
  expect(p.grid.getByRole("combobox").query()).toBeNull();
  expect(p.cell(1, "status").getAttribute("aria-readonly")).toBe("true");
  expect(p.sent()).toBe(0);
});

it("deletes the selected rows as one, and brings them back where they were", async () => {
  const p = await open();
  const rows = () =>
    [...p.grid.element().querySelectorAll("[data-row]")].map((row) => row.getAttribute("data-row"));
  const all = rows();
  await userEvent.keyboard("x{ArrowDown}{ArrowDown}x{ArrowDown}x");
  await expect.element(page.getByText("3 selected")).toBeVisible();
  await page.getByRole("button", { name: "Delete" }).click();
  await expect.element(count(7)).toBeVisible();
  expect(p.moves).toEqual([["id-0", "id-2", "id-3"]]);
  expect(rows()).toEqual(all.filter((id) => !p.moves[0]!.includes(id!)));
  expect(page.getByText(/selected$/).query()).toBeNull();
  p.records.undoLast();
  await expect.element(count(10)).toBeVisible();
  expect(rows()).toEqual(all);
});

it("does not count a selected row any more once somebody else deleted it", async () => {
  const p = await open({ rows: 200 });
  await userEvent.keyboard(`x${held("{ArrowDown}")}`);
  await expect.poll(p.at).toBe("199 name");
  await userEvent.keyboard("x{ArrowUp}x");
  await expect.element(page.getByText("3 selected")).toBeVisible();
  // One in sight, and one far away from it.
  await p.other(["id-0", "id-198"]);
  await expect.element(page.getByText("1 selected")).toBeVisible();
  await page.getByRole("button", { name: "Delete" }).click();
  await expect.poll(() => p.moves.at(-1)).toEqual(["id-199"]);
});

it("sends more than one change can hold as a large one, and their IDs where some are not ticked", async () => {
  const p = await open({ rows: 502 });
  const remove = page.getByRole("button", { name: "Delete" });
  await userEvent.keyboard(held("a"));
  await expect.element(page.getByText("502 selected")).toBeVisible();
  await userEvent.keyboard("{ArrowDown}");
  p.grid
    .element()
    .querySelector<HTMLElement>("[data-row] [role=checkbox], [data-row] input")!
    .click();
  await expect.element(page.getByText("501 selected")).toBeVisible();
  await remove.click();
  await expect.poll(() => p.larges).toHaveLength(1);
  expect(p.larges[0]).toMatchObject({ kind: "contact", trash: true, count: 501 });
  expect(p.larges[0]!.ids).toHaveLength(501);
  expect(p.moves).toEqual([]);
});

it("says the new name of an option in an open table, although no record changed", async () => {
  const p = await open();
  await expect.element(p.cell(3, "status")).toHaveTextContent("Prospect");
  await p.rename("Lead");
  await expect.element(p.cell(3, "status")).toHaveTextContent("Lead");
});

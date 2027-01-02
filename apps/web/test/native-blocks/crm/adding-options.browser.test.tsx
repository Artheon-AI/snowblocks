import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { kinds } from "@/features/native-blocks/crm/kinds";
import { RecordsPage } from "@/features/native-blocks/crm/records-page";
import { createRecords } from "@/sync/records/records";
import type {
  EditField,
  Field,
  History,
  News,
  Option,
  Problem,
  RecordData,
  ReplacedField,
  Requests,
} from "@/sync/records/types";
import "@/styles/globals.css";
import { own } from "../../own-fields";
import { InCrm } from "./in-crm";

const about = (field: string, name: string) => ({
  ...{ field, name, needed: false, made: false, operators: [] },
});
const option = (id: string, name: string): Option => ({ id, name, colour: "blue" });
type Any = RecordData & Record<string, unknown>;

/** Three companies in a table, and a server that adds the option that a value names. */
async function open(role = "admin") {
  let revision = 1;
  const fields: Field[] = [
    { ...about("name", "Name"), type: "text", longest: 200, lines: false, needed: true },
    { ...about("industry", "Industry"), type: "choice", options: [option("food", "Food")] },
    own("choice", "Level"),
    own("several", "Markets"),
    {
      ...{ ...about("status", "Status"), type: "choice", needed: true },
      options: [{ ...option("customer", "Customer"), means: "customer" }],
    },
  ];
  const all = new Map(
    ["Acme", "Birch", "Cedar"].map((name): [string, Any] => [
      name,
      { kind: "company", id: name, version: 1, name },
    ]),
  );
  const server = {
    refuses: undefined as Problem | undefined,
    history: [] as History["entries"],
    /** Answers to saves wait for it. */
    until: Promise.resolve(),
  };
  const sent: EditField[] = [];
  const undone: string[] = [];
  const point = () => ({ revision, mark: `at-${String(revision)}` });
  const nobody = { linked: [], people: [] };
  const optionsOf = (field: string) =>
    (fields.find((one) => one.field === field) as Extract<Field, { type: "choice" }>).options;
  /** The ID of what somebody wants, which is added if nobody has it. */
  function idOf(field: string, want: unknown) {
    const name = (want as { new?: string } | null)?.new;
    if (name === undefined) return want;
    const there = optionsOf(field).find((one) => one.name === name);
    if (!there) {
      const at = fields.findIndex((one) => one.field === field);
      const options = [...optionsOf(field), option(`id-${name}`, name)];
      fields[at] = { ...fields[at]!, options } as Field;
    }
    return there?.id ?? `id-${name}`;
  }
  function put(id: string, edit: EditField[]) {
    const next = { ...all.get(id)! };
    const replaced = edit.map(({ field, saw, want }): ReplacedField => {
      sent.push({ field, saw, want });
      const after = idOf(field, want);
      const others = [next[field] ?? []].flat().filter((one) => one !== saw);
      const isMany = !!fields.find((one) => one.field === field)?.most;
      next[field] = isMany ? [...others, ...(after ? [after] : [])] : (after ?? undefined);
      return { field, before: saw, after };
    });
    all.set(id, { ...next, version: next.version + 1 });
    return replaced;
  }
  const requests = new Proxy(
    {
      trashedFields: () => Promise.resolve([]),
      countedFields: () => Promise.resolve({ records: 0, filled: {} }),
      fields: (kind) => Promise.resolve(kind === "company" ? [...fields] : []),
      list: () =>
        Promise.resolve({
          ...{ ...point(), ...nobody, depends_on: ["company"], next: null, count: all.size },
          records: [...all.values()],
        }),
      read: (ids) =>
        Promise.resolve({
          ...{ ...point(), ...nobody },
          records: [...all.values()].filter(({ id }) => ids.includes(id)),
        }),
      history: () => Promise.resolve({ ...point(), ...nobody, entries: server.history }),
      async save(_, __, id, edit) {
        await server.until;
        if (server.refuses) return { problem: server.refuses };
        const replaced = put(id, edit);
        revision++;
        const { knownFrom } = await import("@/sync/records/newcomers");
        return {
          ...{ ...point(), version: all.get(id)!.version, known: knownFrom(edit, replaced) },
        };
      },
      change(_, edits) {
        for (const { id, edit } of edits) put(id, edit);
        revision++;
        return Promise.resolve(point());
      },
      undo(undo, id) {
        undone.push(id);
        revision++;
        const count = { changes: 1, records: 1, left: 0, stayed: [], stayed_count: 0 };
        return Promise.resolve({ undo, ...point(), ...nobody, ...count });
      },
    } as Partial<Requests>,
    { get: (its, name) => its[name as keyof Requests] ?? (() => Promise.resolve(undefined)) },
  ) as Requests;
  const records = createRecords(kinds, requests, { restored: () => {}, unsaved: () => {} });
  await records.learn("company");
  await page.viewport(1300, 700);
  await render(
    <InCrm {...{ records, role }} place="crm-companies">
      <div className="flex h-150 w-300">
        <RecordsPage
          kind="company"
          layout={{
            columns: ["name", "industry", "own.choice", "own.several", "status"].map((name) => ({
              ...{ name, width: 200 },
            })),
          }}
          asked={{ search: "", only: false, filters: [] }}
          {...{ arrange: () => {}, ask: () => {}, leave: () => {}, trash: () => {} }}
          {...{ start: undefined, opened: undefined, closePeek: undefined, showView: () => {} }}
        />
      </div>
    </InCrm>,
  );
  await expect.element(cell("Acme", 1)).toBeVisible();
  return {
    ...{ records, sent, server, undone, optionsOf },
    says: (id: string, field: string) => all.get(id)![field],
    /** Somebody else takes an option away. */
    async removes(field: string, id: string) {
      const at = fields.findIndex((one) => one.field === field);
      const options = optionsOf(field).map((one) => ({ ...one, removed: one.id === id }));
      fields[at] = { ...fields[at]!, options } as Field;
      const person = { name: "Jonas Vik", username: "jonas" };
      const change = { list: `company.${field}`, id, name: "", what: "removed", fields: [] };
      server.history = [
        { ...{ entry: "change", person, fields: [] }, options: [change] },
      ] as unknown as History["entries"];
      return Promise.resolve();
    },
    async tells() {
      revision++;
      const news: News = { ...point(), known: true, changed: [], many: [], options: true };
      records.hear(records.point(), news);
      await Promise.resolve();
    },
  };
}
const cell = (name: string, at: number) =>
  page
    .getByRole("row", { name: new RegExp(name) })
    .getByRole("gridcell")
    .nth(at);
const row = (name: string) => page.getByRole("option", { name, exact: true });
/** Go to a cell, and type there. */
async function type(name: string, at: number, text: string) {
  await userEvent.click(cell(name, at));
  await userEvent.keyboard(text);
}
/** Where the columns stand behind that of the name. */
const [industry, level, markets, status] = [1, 2, 3, 4];

it("adds an option with the value that needs it, and one undo takes back both", async () => {
  const p = await open();
  let go = () => {};
  p.server.until = new Promise((done) => (go = done));
  await type("Acme", level, "Silver");
  await expect.element(row("Add “Silver”")).toBeVisible();
  // Nothing was sent before the value.
  expect(p.sent).toEqual([]);
  await userEvent.keyboard("{Enter}");
  await expect.element(cell("Acme", level)).toHaveTextContent("Silver");
  go();
  await expect.poll(() => p.says("Acme", "own.choice")).toBe("id-Silver");
  expect(p.sent).toEqual([{ field: "own.choice", saw: null, want: { new: "Silver" } }]);
  await expect.element(cell("Acme", level)).toHaveTextContent("Silver");
  // Everybody is offered it now, however they write it.
  await type("Birch", level, " sílver");
  await expect.element(row("Silver")).toBeVisible();
  expect(page.getByRole("option").elements()).toHaveLength(1);
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => p.says("Birch", "own.choice")).toBe("id-Silver");
  p.records.undoLast();
  p.records.undoLast();
  await expect.poll(() => p.undone).toEqual(["at-3", "at-2"]);
});

it("adds one among several, and goes on with it before it is saved", async () => {
  const p = await open();
  await type("Acme", markets, "East");
  await userEvent.keyboard("{Enter}");
  await expect.element(row("East")).toHaveAttribute("aria-selected", "true");
  await userEvent.keyboard("nor{Enter}{Escape}");
  await expect.poll(() => p.says("Acme", "own.several")).toEqual(["id-East", "north"]);
  await expect.element(cell("Acme", markets)).toHaveTextContent("NorthEast");
});

it("offers that in a field of ours only to whoever may change its options", async () => {
  await open("editor");
  await type("Acme", industry, "Cranes");
  await expect.element(page.getByText("No matches")).toBeVisible();
  expect(page.getByRole("option").elements()).toEqual([]);
  await userEvent.keyboard("{Escape}");
  await type("Acme", level, "Silver");
  await expect.element(row("Add “Silver”")).toBeVisible();
});

it("adds no status in a cell, also for whoever may change them", async () => {
  await open();
  await type("Acme", status, "Cust");
  await expect.element(row("Customer")).toBeVisible();
  await userEvent.keyboard("omised");
  await expect.element(page.getByText("No matches")).toBeVisible();
  expect(page.getByRole("option").elements()).toEqual([]);
});

it("says why to an Editor whose page did not know that yet", async () => {
  const p = await open();
  p.server.refuses = "options_for_admins";
  await type("Acme", industry, "Cranes{Enter}");
  await userEvent.click(cell("Acme", industry));
  await expect
    .element(
      page.getByText("Only the Owner and Admins can change which options there are here.").first(),
    )
    .toBeVisible();
});

it("gives several ticked ones an option that nobody had", async () => {
  const p = await open();
  for (const name of ["Acme", "Birch", "Cedar"])
    await userEvent.click(page.getByRole("checkbox", { name: `Select ${name}` }));
  await userEvent.click(page.getByRole("button", { name: "Edit a field" }));
  await userEvent.keyboard("Level{Enter}");
  await expect.element(page.getByPlaceholder("Find or add")).toBeVisible();
  await userEvent.keyboard("Silver{Enter}");
  await expect.poll(() => p.says("Cedar", "own.choice")).toBe("id-Silver");
  expect(p.sent.map(({ want }) => want)).toEqual(Array(3).fill({ new: "Silver" }));
  await expect.element(cell("Birch", level)).toHaveTextContent("Silver");
  expect(p.optionsOf("own.choice").map(({ name }) => name)).toEqual([
    ...["North", "South", "West", "Silver"],
  ]);
});

it("says who removed the option that somebody chose, and offers those that are there", async () => {
  const p = await open();
  await type("Acme", level, "south");
  await p.removes("own.choice", "south");
  p.server.refuses = "removed";
  await userEvent.keyboard("{Enter}");
  await userEvent.click(cell("Acme", level));
  await expect.element(page.getByText("Jonas Vik removed South").first()).toBeVisible();
  p.server.refuses = undefined;
  await userEvent.keyboard("{Enter}");
  await expect.element(row("North")).toBeVisible();
  expect(row("South").elements()).toEqual([]);
  await userEvent.keyboard("{ArrowDown}{Enter}");
  await expect.poll(() => p.says("Acme", "own.choice")).toBe("north");
});

it("follows somebody else who removes one while the list is open", async () => {
  const p = await open();
  await type("Acme", level, "{Enter}");
  await expect.element(row("South")).toBeVisible();
  await p.removes("own.choice", "south");
  await p.tells();
  await expect.element(row("South")).not.toBeInTheDocument();
  await expect.element(row("North")).toBeVisible();
});

import { useState } from "react";
import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { kinds } from "@/features/native-blocks/crm/kinds";
import { RecordsPage } from "@/features/native-blocks/crm/records-page";
import type { TableLayout } from "@/features/records/table/layout";
import { createRecords } from "@/sync/records/records";
import type { EditField, Field, News, Query, RecordData, Requests } from "@/sync/records/types";
import "@/styles/globals.css";
import { own } from "../../own-fields";
import { InCrm } from "./in-crm";

const about = (field: string, name: string) => ({
  ...{ field, name, needed: false, made: false },
  operators: [],
});
const text = (field: string, name: string): Field => ({
  ...{ ...about(field, name), type: "text", longest: 200, lines: false },
});
const ofContact: Field[] = [
  text("first_name", "First name"),
  { ...about("companies", "Companies"), type: "link", kind: "company", most: 20 },
  {
    ...{ ...about("main_company", "Main company"), type: "main", of: "companies" },
    path: { name: "company", kind: "company" },
  },
];
const money = { type: "money" as const, currencies: ["EUR"] };
const ofCompany: Field[] = [
  text("name", "Name"),
  { ...about("open_deals", "Open deals"), ...money, made: true },
];
const amount = (once: string) => ({ once, currency: "EUR", total: once });
const contact = (id: string, name: string, company?: string) => ({
  ...{ kind: "contact", id, version: 1, name, first_name: name },
  ...(company && { companies: [{ id: company }], main_company: company }),
});
const company = (id: string, name: string, says: object) => ({
  ...{ kind: "company", id, version: 1, name, open_deals: amount("500"), ...says },
});

const columns = (...names: string[]): TableLayout => ({
  columns: names.map((name) => ({ name, width: 160 })),
});

/** The contacts on a server with two companies. Ada and Bea are at the first one, and Cy at none. */
async function open({ layout = columns("name", "main_company"), canEdit = true } = {}) {
  let revision = 1;
  const fields: Record<string, Field[]> = {
    contact: ofContact,
    company: [...ofCompany, own("choice", "Region"), own("number", "Seats")],
  };
  const saved = new Map<string, RecordData>(
    [
      ...[contact("ada", "Ada", "acme"), contact("bea", "Bea", "acme"), contact("cy", "Cy")],
      company("acme", "Acme", { "own.choice": "north", "own.number": 12 }),
      company("berg", "Berg", { "own.choice": "south", "own.number": 7 }),
    ].map((record) => [record.id, record as RecordData]),
  );
  const asked = { lists: [] as Query[], hits: [] as Query[], read: [] as string[][] };
  const saves: { kind: string; id: string; edit: EditField[] }[] = [];
  const point = () => ({ revision, mark: `at ${String(revision)}` });
  /** What a link leads to comes without what the server works out. */
  const linkedTo = (records: RecordData[]) => {
    const ids = records.flatMap((one) => (one as { main_company?: string }).main_company ?? []);
    return [...new Set(ids)].map((id) => {
      const { open_deals: _, ...rest } = saved.get(id) as RecordData & { open_deals?: unknown };
      return rest as RecordData;
    });
  };
  const answer = (records: RecordData[]) => ({
    ...{ ...point(), records, linked: linkedTo(records), people: [] },
  });
  const change = (id: string, says: object) => {
    revision++;
    saved.set(id, { ...saved.get(id)!, ...says, version: revision });
  };
  const nothing = () => Promise.resolve(undefined);
  const requests = new Proxy(
    {
      trashedFields: () => Promise.resolve([]),
      countedFields: () => Promise.resolve({ records: 0, filled: {} }),
      fields: (kind) => Promise.resolve([...(fields[kind] ?? [])]),
      list(query) {
        asked.lists.push(query);
        const isAsked = (one: RecordData) =>
          one.kind === query.kind && !!one.trashed_at === !!query.trash;
        const all = [...saved.values()].filter(isAsked);
        const depends_on = ["contact", "company"];
        return Promise.resolve({ ...answer(all), depends_on, next: null, count: all.length });
      },
      hits(query) {
        asked.hits.push(query);
        return Promise.resolve({ ...point(), depends_on: [], next: null, count: 0, hits: [] });
      },
      read(ids) {
        asked.read.push(ids);
        return Promise.resolve(answer(ids.flatMap((id) => saved.get(id) ?? [])));
      },
      save(_, kind, id, edit) {
        saves.push({ kind, id, edit });
        change(id, Object.fromEntries(edit.map(({ field, want }) => [field, want])));
        return Promise.resolve({ version: revision, ...point() });
      },
    } as Partial<Requests>,
    { get: (its, name) => its[name as keyof Requests] ?? nothing },
  ) as Requests;
  const records = createRecords(kinds, requests, { restored: () => {}, unsaved: () => {} });
  /** Somebody else did something, and the page hears of it. */
  const hear = (news: Partial<News>) => {
    const at = records.point()!;
    const none = { changed: [], many: [], runs: undefined, options: false };
    records.hear(at, { ...point(), known: true, ...none, ...news } as unknown as News);
  };
  const now = { layout };
  function Page() {
    const [layout, setLayout] = useState(now.layout);
    const [asks, ask] = useState({ filters: [], search: "", only: false });
    now.layout = layout;
    return (
      <InCrm {...{ records, canEdit }}>
        <div className="flex h-96 w-250 flex-col">
          <RecordsPage
            {...{ kind: "contact", layout, asked: asks, start: undefined, opened: undefined }}
            closePeek={undefined}
            trash={() => {}}
            showView={() => {}}
            leave={() => {}}
            ask={(change) => ask((before) => ({ ...before, ...change }) as typeof before)}
            arrange={(change) => setLayout((before) => ({ ...before, ...change }))}
          />
        </div>
      </InCrm>
    );
  }
  await page.viewport(1100, 700);
  await render(<Page />);
  await expect.element(page.getByRole("button", { name: "Ada", exact: true })).toBeVisible();
  return {
    ...{ asked, saves, records, now, hear, fields },
    /** Somebody else changes a record. */
    change(id: string, says: object) {
      change(id, says);
      const { kind } = saved.get(id)!;
      hear({ changed: [{ kind, id }] as News["changed"] });
    },
  };
}
const region = "company.own.choice";
const seats = "company.own.number";
const deals = "company.open_deals";
const cell = (id: string, column: string) => ({
  get element() {
    return document.getElementById(`cell-${id}-${column}`)!;
  },
});
const says = (column: string, ...texts: string[]) =>
  expect
    .poll(() => ["ada", "bea", "cy"].map((id) => cell(id, column).element?.textContent))
    .toEqual(texts);
const heading = (name: string) =>
  page.getByRole("columnheader").getByRole("button", { name, exact: true });
const menu = (name: string) => page.getByRole("menuitem", { name });

it("shows what the company says in a column, and sorts, moves and hides it", async () => {
  const p = await open();
  await page.getByRole("button", { name: "Add a column" }).click();
  await page.getByRole("option", { name: "More about the company" }).click();
  await page.getByRole("option", { name: "Seats" }).click();
  await expect.element(heading("Company › Seats")).toBeVisible();
  await says(seats, "12", "12", "");
  // As wide and at the same side as in the table of companies.
  expect(p.now.layout.columns?.at(-1)).toEqual({ name: seats, width: 104 });
  await expect
    .element(page.elementLocator(cell("ada", seats).element.firstElementChild!))
    .toHaveClass("justify-end");

  await heading("Company › Seats").click();
  // No list can be asked for it here yet, so nobody is offered that.
  await expect.element(menu("Filter")).not.toBeInTheDocument();
  await menu("Largest first").click();
  const sort = [{ field: seats, descending: true }];
  await expect.poll(() => p.asked.lists.at(-1)?.sort).toEqual(sort);
  await expect
    .element(page.getByRole("button", { name: "Sort" }))
    .toHaveTextContent("Company › Seats");
  await heading("Company › Seats").click();
  await menu("Move left").click();
  expect(p.now.layout.columns?.map(({ name }) => name)).toEqual(["name", seats, "main_company"]);
  await heading("Company › Seats").click();
  await menu("Hide").click();
  await expect.element(heading("Company › Seats")).not.toBeInTheDocument();
});

it("changes the value at the company, for everybody who is there", async () => {
  const p = await open({ layout: columns("name", "main_company", seats, region) });
  await says(seats, "12", "12", "");
  await userEvent.click(cell("ada", seats).element);
  await userEvent.keyboard("40{Enter}");
  await says(seats, "40", "40", "");
  expect(p.saves).toEqual([
    { kind: "company", id: "acme", edit: [{ field: "own.number", saw: 12, want: 40 }] },
  ]);
  // The choice opens its list, and a cell that somebody empties is empty at the company.
  await userEvent.click(cell("bea", region).element);
  await userEvent.keyboard("{Enter}");
  await page.getByRole("option", { name: "West" }).click();
  await says(region, "West", "West", "");
  await userEvent.click(cell("bea", seats).element);
  await userEvent.keyboard("{Delete}");
  await says(seats, "", "", "");
  expect(p.saves.map(({ id }) => id)).toEqual(["acme", "acme", "acme"]);

  // Who has no company has no such value, and nobody can write one.
  await userEvent.click(cell("cy", seats).element);
  await userEvent.keyboard("9{Enter}");
  await says(seats, "", "", "");
  expect(p.saves).toHaveLength(3);
});

it("keeps what somebody types when they go on to another cell", async () => {
  const p = await open({ layout: columns("name", seats) });
  await userEvent.click(cell("ada", seats).element);
  await userEvent.keyboard("31");
  await userEvent.click(cell("cy", "name").element);
  await says(seats, "31", "31", "");
  expect(p.saves).toHaveLength(1);
});

it("saves what was typed at the company of before when somebody moves the contact", async () => {
  const p = await open({ layout: columns("name", "main_company", seats) });
  await userEvent.click(cell("ada", seats).element);
  await userEvent.keyboard("99");
  p.change("ada", { companies: [{ id: "berg" }], main_company: "berg" });
  await says(seats, "7", "99", "");
  await userEvent.keyboard("{Escape}");
  expect(p.saves.map(({ id, edit }) => [id, edit[0]!.want])).toEqual([["acme", 99]]);
});

it("follows the company, and is empty while that is in the trash", async () => {
  const p = await open({ layout: columns("name", "main_company", region, seats) });
  await says(region, "North", "North", "");
  p.change("acme", { "own.choice": "west" });
  await says(region, "West", "West", "");
  p.change("bea", { companies: [{ id: "berg" }], main_company: "berg" });
  await says(region, "West", "South", "");
  p.change("acme", { trashed_at: "2026-12-01T10:00:00Z" });
  await says(region, "", "South", "");
  p.change("acme", { trashed_at: undefined });
  await says(region, "West", "South", "");
});

it("asks once for the open deals of all companies in sight", async () => {
  const p = await open({ layout: columns("name", "main_company", deals) });
  await says(deals, "€500", "€500", "");
  expect(p.asked.read).toEqual([["acme"]]);
  p.change("acme", { open_deals: amount("700") });
  await says(deals, "€700", "€700", "");
});

it("loses a field that somebody deletes, and has its column again when it is back", async () => {
  const p = await open({ layout: columns("name", seats, region) });
  await expect.element(heading("Company › Region")).toBeVisible();
  const all = p.fields["company"]!;
  p.fields["company"] = all.filter(({ name }) => name !== "Region");
  p.hear({ options: true });
  await expect.element(heading("Company › Region")).not.toBeInTheDocument();
  await expect.element(heading("Company › Seats")).toBeVisible();
  p.fields["company"] = all.map((one) => (one.name === "Region" ? { ...one, name: "Area" } : one));
  p.hear({ options: true });
  await expect.element(heading("Company › Area")).toBeVisible();
  await says(region, "North", "North", "");
});

it("does not ask the search for columns in which it cannot look", async () => {
  const p = await open({ layout: columns("name", region, "main_company") });
  await page.getByRole("button", { name: "Search contacts" }).click();
  await userEvent.keyboard("nor");
  await expect.poll(() => p.asked.hits.at(-1)?.shown).toEqual(["name", "main_company"]);
});

it("lets a Viewer look at it and change nothing", async () => {
  const p = await open({ layout: columns("name", seats), canEdit: false });
  await says(seats, "12", "12", "");
  await userEvent.click(cell("ada", seats).element);
  await userEvent.keyboard("9{Enter}");
  await says(seats, "12", "12", "");
  expect(p.saves).toEqual([]);
  await heading("Company › Seats").click();
  await expect.element(menu("Hide")).toBeVisible();
  await expect.element(menu("Edit field")).not.toBeInTheDocument();
});

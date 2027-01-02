import { useState } from "react";
import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { kinds } from "@/features/native-blocks/crm/kinds";
import { RecordsPage } from "@/features/native-blocks/crm/records-page";
import { addDays, todayIn } from "@/lib/days";
import { createRecords } from "@/sync/records/records";
import type { EditField, Field, News, Problem, RecordData, Requests } from "@/sync/records/types";
import "@/styles/globals.css";
import { everyType, own } from "../../own-fields";
import { InCrm } from "./in-crm";

const about = (field: string, name: string) => ({
  ...{ field, name, needed: false, made: false, operators: [] },
});
const line = { type: "text", longest: 200, lines: false } as const;
const company: Field[] = [
  { ...about("name", "Name"), ...line, needed: true },
  { ...about("description", "Description"), ...line, longest: 5000, lines: true },
  ...everyType.map((type) => own(type)),
];
const contact: Field[] = [
  { ...about("first_name", "First name"), ...line },
  { ...about("last_name", "Last name"), ...line },
  { ...about("companies", "Companies"), type: "link", kind: "company", most: 20 },
  { ...about("main_company", "Main company"), type: "main", of: "companies" },
  {
    ...{ ...about("status", "Status"), type: "choice" },
    options: [{ id: "customer", name: "Customer", colour: "green" }],
  },
];
type Any = RecordData & Record<string, unknown>;
const idOf = (value: unknown) => (value as { id?: string } | null)?.id ?? value;

/** Three records of a kind that are ticked, and a server that saves what it is sent. */
async function open(kind: "company" | "contact" = "company", more: Record<string, unknown> = {}) {
  let revision = 1;
  const now = { fields: { company, contact } as Record<string, Field[]> };
  const names = { company: ["Acme", "Birch", "Cedar"], contact: ["Ada", "Bea", "Cy"] };
  const make = (kind: "company" | "contact") =>
    names[kind].map((name): [string, Any] => [
      name,
      {
        kind,
        id: name,
        version: 1,
        name,
        ...(kind === "contact" && { first_name: name, ...more }),
      },
    ]);
  const all = new Map([...make("company"), ...make("contact")]);
  const point = () => ({ revision, mark: `at-${String(revision)}` });
  const nobody = { linked: [], people: [] };
  const sent: EditField[][] = [];
  const server = { refuses: undefined as Problem | undefined };
  const requests = new Proxy(
    {
      trashedFields: () => Promise.resolve([]),
      countedFields: () => Promise.resolve({ records: 0, filled: {} }),
      fields: (kind) => Promise.resolve(now.fields[kind] ?? []),
      list({ kind }) {
        const records = [...all.values()].filter((one) => one.kind === kind);
        const list = { depends_on: [kind], next: null, count: records.length, records };
        return Promise.resolve({ ...point(), ...nobody, ...list });
      },
      read: (ids) =>
        Promise.resolve({
          ...{ ...point(), ...nobody },
          records: [...all.values()].filter(({ id }) => ids.includes(id)),
        }),
      change(_, edits) {
        if (server.refuses) return Promise.resolve({ problem: server.refuses });
        for (const { id, edit } of edits) {
          sent.push(edit);
          const next = { ...all.get(id)! };
          for (const { field, saw, want } of edit) {
            const of = now.fields[kind]!.find((one) => one.field === field);
            const others = [next[field] ?? []].flat().filter((one) => idOf(one) !== idOf(saw));
            next[field] = of?.most ? [...others, ...(want ? [want] : [])] : (want ?? undefined);
          }
          all.set(id, { ...next, version: next.version + 1 });
        }
        revision++;
        return Promise.resolve(point());
      },
    } as Partial<Requests>,
    { get: (its, name) => its[name as keyof Requests] ?? (() => Promise.resolve(undefined)) },
  ) as Requests;
  const records = createRecords(kinds, requests, { restored: () => {}, unsaved: () => {} });
  await Promise.all(["deal", "company", "contact"].map(records.learn));
  let mayEdit: (can: boolean) => void = () => {};
  function App() {
    const [canEdit, setCan] = useState(true);
    mayEdit = setCan;
    return (
      <InCrm
        {...{ records, canEdit }}
        place={kind === "company" ? "crm-companies" : "crm-contacts"}
        members={[{ account_id: "nora", username: "nora", name: "Nora Berg", role: "admin" }]}
      >
        <div className="flex h-150 w-300">
          <RecordsPage
            {...{ kind }}
            layout={{ columns: [{ name: "name", width: 200 }] }}
            asked={{ search: "", only: false, filters: [] }}
            {...{ arrange: () => {}, ask: () => {}, leave: () => {}, trash: () => {} }}
            {...{ start: undefined, opened: undefined, closePeek: undefined, showView: () => {} }}
          />
        </div>
      </InCrm>
    );
  }
  await page.viewport(1300, 700);
  await render(<App />);
  for (const name of names[kind])
    await userEvent.click(page.getByRole("checkbox", { name: `Select ${name}` }));
  return {
    ...{ records, sent, server },
    says: (field: string) => names[kind].map((id) => all.get(id)![field]),
    may: (can: boolean) => mayEdit(can),
    /** Somebody else changes the fields of the team. */
    async offers(fields: Field[]) {
      now.fields[kind] = fields;
      revision++;
      const news: News = { ...point(), known: true, changed: [], many: [], options: true };
      records.hear(records.point(), news);
      await expect.poll(() => records.fields(kind)).toBe(fields);
    },
  };
}
const today = todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone);
const said = (text: string | RegExp) =>
  expect.element(page.getByText(text, { exact: false }).first()).toBeVisible();
const editor = page.getByRole("dialog", { name: "Edit a field" });
/** Open the editor of a field from the bar, with the keys alone. */
async function edit(name: string) {
  await expect.element(editor).not.toBeInTheDocument();
  page.getByRole("button", { name: "Edit a field" }).element().focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("combobox", { name: "Which field" })).toHaveFocus();
  await userEvent.keyboard(`${name}{Enter}`);
  await said(new RegExp(`^${name} of 3 `, "iu"));
}

it("gives every type of field one value for all of them, with the keys alone", async () => {
  const p = await open();
  const all: [type: string, keys: string, want: unknown][] = [
    ["text", "Short words{Enter}", "Short words"],
    ["link", "north.example/jobs{Enter}", expect.stringContaining("north.example/jobs")],
    ["number", "18k{Enter}", 18000],
    ["rating", "4{Enter}", 4],
    ["money", "1,200{Enter}", expect.objectContaining({ currency: "EUR" })],
    ["date", "tomorrow{Enter}", addDays(today, 1)],
    ["choice", "sou{Enter}", "south"],
    ["several", "sou{Enter}{Tab}{Enter}", ["south"]],
    ["yes_no", "n{Enter}", false],
    ["person", "nora{Enter}", "nora"],
  ];
  expect(all.map(([type]) => type).toSorted()).toEqual([...everyType].toSorted());
  for (const [type, keys, want] of all) {
    await edit(type);
    await userEvent.keyboard(keys);
    await said(`${type} changed for 3 companies`);
    expect(p.says(`own.${type}`), type).toEqual([want, want, want]);
  }
});

it("marks what it cannot read and says nothing, and empties a field only with a button that says so", async () => {
  const p = await open();
  await edit("number");
  const box = editor.getByRole("textbox", { name: "number" });
  await expect.element(editor.getByRole("button", { name: "Empty" })).toBeVisible();
  await userEvent.keyboard("many{Enter}");
  await expect.element(box).toHaveAttribute("aria-invalid", "true");
  await expect.element(box).toHaveValue("many");
  expect(editor.getByRole("alert").elements()).toEqual([]);
  expect(p.sent).toEqual([]);
  await userEvent.clear(box);
  await userEvent.type(box, "7");
  await expect.element(box).toHaveAttribute("aria-invalid", "false");
  await userEvent.click(editor.getByRole("button", { name: "Change" }));
  await expect.poll(() => p.says("own.number")).toEqual([7, 7, 7]);
  await edit("number");
  await userEvent.click(editor.getByRole("button", { name: "Empty" }));
  await expect.poll(() => p.says("own.number")).toEqual([undefined, undefined, undefined]);
});

it("keeps what was typed when the server refuses it, and saves it on the next try", async () => {
  const p = await open();
  p.server.refuses = "taken";
  await edit("description");
  await userEvent.keyboard("First line{Shift>}{Enter}{/Shift}second line{Enter}");
  await expect
    .element(editor.getByRole("alert"))
    .toHaveTextContent("Nothing was changed. Only one record can have this.");
  const box = editor.getByRole("textbox", { name: "Description" });
  await expect.element(box).toHaveValue("First line\nsecond line");
  p.server.refuses = undefined;
  await userEvent.click(editor.getByRole("button", { name: "Change" }));
  await expect.element(editor).not.toBeInTheDocument();
  expect(p.says("description")[2]).toBe("First line\nsecond line");
  // The editor said it, so no message says it a second time.
  expect(page.getByText("Nothing was changed").elements()).toEqual([]);
});

it("changes nothing in a field that somebody deleted meanwhile, and keeps what was typed", async () => {
  const p = await open();
  await edit("text");
  await userEvent.keyboard("Half a sentence");
  await p.offers(company.filter(({ field }) => field !== "own.text"));
  await expect
    .element(editor.getByText("Somebody deleted the field text. What you typed is not saved."))
    .toBeVisible();
  await expect.element(editor.getByRole("button", { name: "Copy" })).toBeVisible();
  await expect.element(editor.getByRole("button", { name: "Restore the field" })).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect.element(editor.getByRole("textbox")).toHaveValue("Half a sentence");
  expect(p.sent).toEqual([]);
});

it("says so when somebody can no longer change records, and keeps what was typed", async () => {
  const p = await open();
  await edit("text");
  await userEvent.keyboard("Half a sentence");
  p.may(false);
  await expect
    .element(editor.getByRole("alert"))
    .toHaveTextContent("Nothing was changed. You can no longer change records.");
  await userEvent.keyboard("{Enter}");
  await expect.element(editor.getByRole("textbox")).toHaveValue("Half a sentence");
  expect(p.sent).toEqual([]);
  // There is nothing else for them to do with the rows.
  expect(page.getByRole("button", { name: "Delete" }).elements()).toEqual([]);
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("toolbar")).not.toBeInTheDocument();
});

it("says which contacts kept the status of their company, and offers no undo of nothing", async () => {
  const p = await open("contact", { companies: [{ id: "Acme" }], main_company: "Acme" });
  await edit("status");
  await userEvent.keyboard("{Enter}");
  await said("3 contacts have the status of the company");
  expect(page.getByRole("button", { name: "Undo" }).elements()).toEqual([]);
  expect(p.sent).toEqual([]);
});

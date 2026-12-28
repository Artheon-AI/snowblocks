import { createClientWith } from "@snowblocks/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps } from "react";
import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { kinds } from "@/features/crm/kinds";
import { Activity } from "@/features/records/activity";
import { FieldLine } from "@/features/records/field-line";
import { RecordsProvider } from "@/features/records/source";
import { createRecords } from "@/sync/records/records";
import type { About, Change, Field, RecordData } from "@/sync/records/types";
import "@/styles/globals.css";

const about = (field: string, name: string) => ({
  ...{ field, name, needed: false, made: false },
  operators: [],
});
const line = { type: "text", longest: 200, lines: false } as const;
const option = (id: string, name: string) => ({ id, name, colour: "blue" as const });
const fields: Field[] = [
  { ...about("first_name", "First name"), ...line },
  { ...about("companies", "Companies"), type: "link", kind: "company", most: 20 },
  { ...about("main_company", "Main company"), type: "main", of: "companies" },
  { ...about("emails", "Email addresses"), type: "email", most: 20 },
  { ...about("main_email", "Main email address"), type: "main", of: "emails" },
  {
    ...about("status", "Status"),
    ...{ type: "choice", options: [option("p", "Prospect"), option("c", "Customer")] },
  },
  { ...about("owner", "Owner"), type: "person" },
  { ...about("location", "Location"), ...line },
  { ...about("notes", "Notes"), type: "text", longest: 5000, lines: true },
];
const records: (RecordData & Record<string, unknown>)[] = [
  { kind: "contact", id: "ada", version: 9, name: "Ada Holm", status: "c" },
  // They were called something else when it happened.
  { kind: "company", id: "berg", version: 2, name: "Berg & Co" },
];
const nora = { name: "Nora Berg", username: "nora" };
type Given = { person?: object | null; [key: string]: unknown };
const made = { at: new Date().toISOString(), person: nora, in_force: true, count: 1 };
const did = (replaced: [string, unknown, unknown][], more: Given = {}) => ({
  ...{ ...made, entry: "change", kind: "contact", record_id: "ada", what: "edited" },
  ...{ fields: replaced.map(([field, before, after]) => ({ field, before, after })), ...more },
});
const save = (more: Given) => ({ ...made, entry: "save", ...more });

/** Show these entries, the newest first. */
async function open(entries: Given[], of: About = { kind: "contact", id: "ada" }, canEdit = false) {
  const all = entries.map((one, at) => ({
    ...{ id: String(at), revision: entries.length - at, ...one },
  })) as unknown as Change[];
  const asked: About[] = [];
  const sent: unknown[] = [];
  const nothing = () => Promise.resolve(undefined);
  const point = { revision: entries.length, mark: "0" };
  const engine = createRecords(
    kinds,
    {
      ...{ list: nothing, ids: nothing, similar: nothing, add: nothing },
      ...{ move: nothing, erase: nothing },
      undo: (_, id) => {
        sent.push(id);
        return nothing();
      },
      save: (_, kind, id, edit) => {
        sent.push(edit);
        return nothing();
      },
      read: (ids) => {
        const found = records.filter(({ id }) => ids.includes(id));
        return Promise.resolve({ ...point, records: found, linked: [], people: [] });
      },
      history: (about) => {
        asked.push(about);
        const people = [{ account_id: "mia", name: "Mia Lind", username: "mia", left: true }];
        return Promise.resolve({ entries: all, linked: records, people });
      },
      fields: () => Promise.resolve(fields),
    },
    { restored: () => {}, unsaved: () => {} },
  );
  await engine.learn("contact");
  engine.show(["ada"]);
  await expect.poll(() => engine.get("ada")).toBeDefined();
  const people = {
    client: createClientWith("https://north.example.test", () =>
      Promise.resolve(Response.json([{ ...nora, account_id: "nora", role: "owner" }])),
    ),
    ...{ actor: { instance_id: "one", account_id: "nora" }, workspace: {} },
    ...{ signedOut: () => {}, recheck: () => {} },
  } as unknown as ComponentProps<typeof RecordsProvider>["people"];
  await render(
    <QueryClientProvider client={new QueryClient()}>
      <RecordsProvider {...{ people, canEdit }} records={engine} open={() => {}}>
        <Activity about={of} empty="Nothing yet." />
        <dl>
          <FieldLine at={{ kind: "contact", id: "ada", column: "status" }} />
          <FieldLine at={{ kind: "contact", id: "ada", column: "emails" }} />
        </dl>
      </RecordsProvider>
    </QueryClientProvider>,
  );
  return { asked, sent, says: () => said() };
}
/** What each entry says, without its time. */
const said = () =>
  [...document.querySelectorAll('[aria-label="Activity"] p')].map((one) => one.textContent);

it("says who changed what, with the names that everything has now", async () => {
  const p = await open([
    did([["status", "p", "c"]]),
    did([
      ["owner", "nora", "mia"],
      ["location", null, "Oslo"],
    ]),
    did([["location", "Turku", null]], { agent: "Helper" }),
    did([
      ["emails", null, "ada@new.example"],
      ["main_email", null, "ada@new.example"],
    ]),
    did([
      ["emails", "ada@old.example", null],
      ["emails", null, "ada@new.example"],
      ["main_email", "ada@old.example", "ada@new.example"],
    ]),
    did([["main_email", "ada@old.example", "ada@new.example"]]),
    did([["companies", null, { id: "berg", job_title: "Adviser" }]]),
    did([["companies", { id: "berg", job_title: "Adviser" }, { id: "berg" }]]),
    did([["companies", { id: "gone" }, null]]),
    { ...made, entry: "note", text: "Something that this version does not know" },
    did([["emails", "ada@taken.example", null]], { what: "restored" }),
    did([], { what: "deleted" }),
    did([], { what: "added" }),
  ]);
  await expect
    .poll(p.says)
    .toEqual([
      "Nora Berg (nora) changed the status from Prospect to Customer",
      "Nora Berg (nora) changed the owner from Nora Berg to Mia Lind (left) and set the location to Oslo",
      "Helper for Nora Berg (nora) cleared the location, which was Turku",
      "Nora Berg (nora) added the email address ada@new.example",
      "Nora Berg (nora) changed the email address from ada@old.example to ada@new.example",
      "Nora Berg (nora) made ada@new.example the main email address",
      "Nora Berg (nora) added the company Berg & Co as Adviser",
      "Nora Berg (nora) cleared the job title at Berg & Co, which was Adviser",
      "Nora Berg (nora) removed the company (erased)",
      "Nora Berg (nora) brought this contact back from the trash, without the email address ada@taken.example",
      "Nora Berg (nora) moved this contact to the trash",
      "Nora Berg (nora) added this contact",
    ]);
});

it("says what was taken back, by whom, and what does not count any more", async () => {
  const p = await open([
    did([["status", "c", "p"]], { undoes: "1" }),
    did([["status", "p", "c"]], { in_force: false }),
    did([["emails", "ada@new.example", null]], { undoes: "x" }),
    did([["location", null, "Oslo"]], { undoes: "x" }),
    did([], { what: "deleted", undoes: "x" }),
  ]);
  await expect
    .poll(p.says)
    .toEqual([
      "Nora Berg (nora) took back changing the status from Prospect to Customer",
      "Nora Berg (nora) changed the status from Prospect to Customer, taken back since",
      "Nora Berg (nora) took back adding the email address ada@new.example",
      "Nora Berg (nora) took back clearing the location, which was Oslo",
      "Nora Berg (nora) took back a change, which moved this contact to the trash",
    ]);
});

it("folds many changes of one save, and the whole of a long text", async () => {
  const text = `${"Long ".repeat(30)}\nand its end`;
  const p = await open([
    did([
      ["status", "p", "c"],
      ["first_name", "Ada", "Eva"],
      ["location", null, "Oslo"],
    ]),
    did([["notes", null, text]]),
  ]);
  await expect.poll(() => p.says()[0]).toBe("Nora Berg (nora) made 3 changes");
  expect(p.says()[1]).toMatch(/^Nora Berg \(nora\) set the notes to Long .*Long…$/);
  const more = page.getByRole("button", { name: "Show all of it" });
  await more.last().click();
  await expect.element(page.getByText(/and its end$/).last()).toBeVisible();
  await more.first().click();
  await expect.element(page.getByText("changed the first name from Ada to Eva")).toBeVisible();
});

it("tells of a run and of everything without a record", async () => {
  const some = [
    { kind: "contact", id: "ada", what: "added" },
    { kind: "company", id: "berg", what: "added" },
  ];
  const p = await open(
    [
      save({ count: 2, records: some }),
      save({ count: 40, records: some, agent: "Helper" }),
      save({ count: 1, records: [{ ...some[0], what: "edited" }], undoes: "x" }),
      save({ count: 0, records: [], undoes: "x" }),
      did([], { record_id: "gone", what: "erased", person: null }),
    ],
    {},
  );
  await expect
    .poll(p.says)
    .toEqual([
      "Nora Berg (nora) added Ada Holm and Berg & Co",
      "Helper for Nora Berg (nora) changed Ada Holm, Berg & Co and 38 more",
      "Nora Berg (nora) took back a change of Ada Holm",
      "Nora Berg (nora) took back a change, but everything stayed as it was",
      "Snowblocks erased a contact for good",
    ]);
});

it("has the history of one field in the menu of its line", async () => {
  const p = await open([
    did([
      ["emails", null, "ada@new.example"],
      ["status", "p", "c"],
    ]),
  ]);
  await page.getByRole("button", { name: "More about email" }).click();
  await page.getByRole("menuitem", { name: "History" }).click();
  const window = page.getByRole("dialog", { name: "History of email" });
  await expect
    .element(window.getByRole("paragraph"))
    .toHaveTextContent("Nora Berg (nora) added the email address ada@new.example");
  expect(p.asked.at(-1)).toEqual({
    ...{ kind: "contact", id: "ada", fields: ["emails", "main_email"] },
  });
});

it("offers to undo what counts, and says what stayed when it was taken back", async () => {
  const p = await open(
    [
      did([["status", "p", "c"]], { id: "one" }),
      did([["status", "p", "c"]], { id: "many", count: 50 }),
      did([["status", "p", "c"]], { in_force: false, stayed: "all" }),
      did([["status", "p", "c"]], { in_force: false, stayed: "some" }),
      did([], { what: "erased" }),
      did([], { what: "deleted", record_id: "gone" }),
    ],
    undefined,
    true,
  );
  await expect
    .poll(() => p.says().slice(2, 4))
    .toEqual([
      "Nora Berg (nora) changed the status from Prospect to Customer, taken back since, but everything stayed as it was",
      "Nora Berg (nora) changed the status from Prospect to Customer, taken back since, but some of it stayed as it was",
    ]);
  const undo = page.getByRole("button", { name: /^Undo/ });
  await expect
    .poll(() => undo.elements().map((one) => one.textContent))
    .toEqual(["Undo", "Undo all 50"]);
  await undo.last().click();
  await expect.poll(() => p.sent).toEqual(["many"]);
  await expect.element(page.getByRole("button", { name: "Undoing…" })).toBeVisible();
});

it("brings back an earlier value of a field, and a company with its job title", async () => {
  const p = await open(
    [did([["location", "Turku", "Oslo"]]), did([["location", null, "Turku"]])],
    { kind: "contact", id: "ada", fields: ["location"] },
    true,
  );
  await page.getByRole("button", { name: "Restore Turku" }).click();
  expect(p.sent).toEqual([[{ field: "location", saw: null, want: "Turku" }]]);
  // The values that a change brought are not among them, and undoing would take back more.
  expect(page.getByRole("button", { name: /Restore|Undo/ }).elements()).toHaveLength(0);
});

it("brings back a company as it was", async () => {
  const p = await open(
    [did([["companies", { id: "berg", job_title: "Adviser" }, null]])],
    { kind: "contact", id: "ada", fields: ["companies", "main_company"] },
    true,
  );
  await page.getByRole("button", { name: "Restore Berg & Co" }).click();
  const back = { field: "companies", saw: null, want: { id: "berg", job_title: "Adviser" } };
  expect(p.sent).toEqual([[back]]);
});

it("offers nothing to whoever only reads", async () => {
  const p = await open([did([["status", "p", "c"]])]);
  await expect.poll(p.says).toHaveLength(1);
  expect(page.getByRole("button", { name: /Undo|Restore/ }).elements()).toHaveLength(0);
});

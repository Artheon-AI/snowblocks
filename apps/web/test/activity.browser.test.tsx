import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { kinds } from "@/features/native-blocks/crm/kinds";
import { Activity } from "@/features/records/activity";
import { FieldLine } from "@/features/records/field-line";
import { createRecords } from "@/sync/records/records";
import type { About, Change, Field, RecordData } from "@/sync/records/types";
import "@/styles/globals.css";
import { InCrm } from "./native-blocks/crm/in-crm";
import { own } from "./own-fields";
import { jobTitle } from "./records/job-title";

const about = (field: string, name: string) => ({
  ...{ field, name, needed: false, made: false },
  operators: [],
});
const line = { type: "text", longest: 200, lines: false } as const;
const option = (id: string, name: string) => ({ id, name, colour: "blue" as const });
const fields: Field[] = [
  { ...about("first_name", "First name"), ...line },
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
    ...{ type: "choice", options: [option("p", "Prospect"), option("c", "Customer")] },
  },
  { ...about("owner", "Owner"), type: "person", edits: false },
  { ...about("location", "Location"), ...line },
  { ...about("notes", "Notes"), type: "text", longest: 5000, lines: true },
  own("several", "Markets"),
];
const records: (RecordData & Record<string, unknown>)[] = [
  {
    kind: "contact",
    id: "ada",
    version: 9,
    name: "Ada Holm",
    status: "c",
    owner: "nora",
    "own.several": ["north", "west"],
  },
  // They were called something else when it happened.
  { kind: "company", id: "berg", version: 2, name: "Berg & Co" },
  // Whoever has no name goes by the address.
  { kind: "company", id: "omar", version: 1, name: "", main_email: "omar@one.example" },
];
const nora = { name: "Nora Berg", username: "nora" };
type Given = { person?: object | null; [key: string]: unknown };
const made = { at: new Date().toISOString(), person: nora, in_force: true, count: 1 };
const did = (replaced: [string, unknown, unknown][], more: Given = {}) => ({
  ...{ ...made, entry: "change", kind: "contact", record_id: "ada", what: "edited" },
  ...{ fields: replaced.map(([field, before, after]) => ({ field, before, after })), ...more },
});
const save = (more: Given) => ({ ...made, entry: "save", ...more });

/** Each on a day of its own, as those of one day are one line. */
const apart = (entries: Given[]) =>
  entries.map((one, at) => ({ ...one, at: new Date(Date.now() - at * 864e5).toISOString() }));
/** Show these entries, the newest first. */
async function open(
  entries: Given[],
  of: About = { kind: "contact", id: "ada" },
  canEdit: boolean | "editor" = false,
) {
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
      ...{
        list: nothing,
        ids: nothing,
        hits: nothing,
        board: nothing,
        column: nothing,
        similar: nothing,
        add: nothing,
      },
      ...{
        move: nothing,
        change: nothing,
        erase: nothing,
        run: nothing,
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
        subjects: nothing,
        put: nothing,
      },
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
        return Promise.resolve({ ...point, entries: all, linked: records, people });
      },
      fields: () => Promise.resolve(fields),
    },
    { restored: () => {}, unsaved: () => {} },
  );
  await engine.learn("contact");
  engine.show(["ada"]);
  await expect.poll(() => engine.get("ada")).toBeDefined();
  await render(
    <InCrm
      records={engine}
      canEdit={!!canEdit}
      {...(canEdit === "editor" && { role: "editor" })}
      members={[{ ...nora, account_id: "nora", role: "owner" }]}
    >
      <Activity about={of} empty="Nothing yet." />
      <dl>
        <FieldLine at={{ kind: "contact", id: "ada", column: "status" }} />
        <FieldLine at={{ kind: "contact", id: "ada", column: "owner" }} />
        <FieldLine at={{ kind: "contact", id: "ada", column: "emails" }} />
        <FieldLine at={{ kind: "contact", id: "ada", column: "location" }} />
        <FieldLine at={{ kind: "contact", id: "ada", column: "companies" }} />
        <FieldLine at={{ kind: "contact", id: "ada", column: "own.several" }} />
      </dl>
    </InCrm>,
  );
  return { asked, sent, says: () => said() };
}
/** What each entry says, without its time. */
const said = () =>
  [...document.querySelectorAll('[aria-label="Activity"] p')].map((one) => one.textContent);

it("says who changed what, with the names that everything has now", async () => {
  const p = await open(
    apart([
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
      did([["companies", { id: "omar" }, null]]),
      { ...made, entry: "note", text: "Something that this version does not know" },
      did([["emails", "ada@taken.example", null]], { what: "restored" }),
      did([], { what: "deleted" }),
      did([], { what: "added" }),
    ]),
  );
  await expect
    .poll(p.says)
    .toEqual([
      "Nora Berg changed the status from Prospect to Customer",
      "Nora Berg changed the owner from Nora Berg to Mia Lind (left) and set the location to Oslo",
      "Helper for Nora Berg cleared the location, which was Turku",
      "Nora Berg added the email address ada@new.example",
      "Nora Berg changed the email address from ada@old.example to ada@new.example",
      "Nora Berg made ada@new.example the main email address",
      "Nora Berg added the company Berg & Co as Adviser",
      "Nora Berg cleared the job title at Berg & Co, which was Adviser",
      "Nora Berg removed the company (erased)",
      "Nora Berg removed the company omar@one.example",
      "Nora Berg restored this contact from the trash, without the email address ada@taken.example",
      "Nora Berg moved this contact to the trash",
      "Nora Berg added this contact",
    ]);
});

it("says what was undone, by whom, and leaves out the line that undid it", async () => {
  const mia = { name: "Mia Lind", username: "mia" };
  const p = await open(
    apart([
      did([["status", "c", "p"]], { undoes: "1" }),
      did([["status", "p", "c"]], { in_force: false }),
      did([["location", null, "Oslo"]], { undoes: "3", person: mia }),
      did([["location", "Oslo", null]], { in_force: false }),
      did([["location", null, "Oslo"]], { in_force: false }),
    ]),
  );
  await expect
    .poll(p.says)
    .toEqual([
      "Nora Berg changed the status from Prospect to Customer Undone by Nora Berg",
      "Nora Berg cleared the location, which was Oslo Undone by Mia Lind",
      "Nora Berg set the location to Oslo Undone",
    ]);
});

it("shows an undo whose own change is not in here, and one that took back an undo", async () => {
  const p = await open(
    apart([
      did([["status", "p", "c"]], { undoes: "1" }),
      did([["status", "c", "p"]], { undoes: "2", in_force: false }),
      did([["status", "p", "c"]]),
      did([["location", "Turku", "Oslo"]], { undoes: "older" }),
    ]),
  );
  await expect
    .poll(p.says)
    .toEqual([
      "Nora Berg took back changing the status from Customer to Prospect",
      "Nora Berg changed the status from Prospect to Customer",
      "Nora Berg took back changing the location from Oslo to Turku",
    ]);
});

it("tells two people with one name apart, also once one of them left", async () => {
  const other = { name: "nora berg", username: "nberg" };
  const day = (days: number) => ({ at: new Date(Date.now() - days * 864e5).toISOString() });
  await open([
    did([["location", null, "Oslo"]], { ...day(0), person: other, undoes: "1" }),
    did([["location", "Oslo", null]], { ...day(1), in_force: false }),
    did([["owner", "mia", "nora"]], { ...day(2), person: other, agent: "Helper" }),
    did([["status", "p", "c"]], day(4)),
    did([["location", null, "Turku"]], { ...day(4), person: other }),
    did([["status", null, "p"]], day(4)),
  ]);
  await expect
    .poll(said)
    .toEqual([
      "Nora Berg (nora) cleared the location, which was Oslo Undone by nora berg (nberg)",
      "Helper for nora berg (nberg) changed the owner from Mia Lind (left) to Nora Berg (nora)",
    ]);
  const row = page.getByRole("button", { name: /made 3 changes/ });
  await expect
    .element(row)
    .toHaveTextContent(
      "Nora Berg (nora) and nora berg (nberg) made 3 changes: status and location",
    );
  // The value of the owner has little room, and says it too.
  await expect.element(page.getByTitle("Nora Berg (nora)")).toHaveTextContent("Nora Berg (nora)");
});

it("folds many changes of one save, and the whole of a long text", async () => {
  const text = `${"Long ".repeat(30)}\nand its end`;
  await open([
    did([
      ["status", "p", "c"],
      ["first_name", "Ada", "Eva"],
      ["location", null, "Oslo"],
    ]),
    did([["notes", null, text]]),
  ]);
  const more = page.getByRole("button", { name: "Show all of it" });
  await more.click();
  await expect.element(page.getByText(/and its end$/).last()).toBeVisible();
  const save = page.getByRole("button", { name: /made 3 changes/ });
  await expect
    .poll(() => save.element().textContent)
    .toBe("Nora Berg made 3 changes: first name, status and location");
  await save.click();
  await expect.element(page.getByText("changed the first name from Ada to Eva")).toBeVisible();
});

it("folds three changes of a day, and two of one run", async () => {
  const day = 864e5;
  const at = (days: number) => ({ at: new Date(Date.now() - days * day).toISOString() });
  const helper = { agent: "Helper", run: "one" };
  await open([
    did([["status", "p", "c"]], at(0)),
    did([["location", null, "Oslo"]], at(0)),
    did([["owner", "nora", "mia"]], at(0)),
    did([["status", null, "p"]], { ...at(3), ...helper }),
    did([["location", null, "Turku"]], { ...at(3), ...helper }),
    did([["location", "Turku", null]], at(5)),
    did([["status", "p", null]], at(5)),
  ]);
  const row = page.getByRole("button", { name: /made \d changes/ });
  await expect
    .poll(() => row.elements().map((one) => one.textContent))
    .toEqual([
      "Nora Berg made 3 changes: status, location and owner",
      "Helper for Nora Berg made 2 changes: status and location",
    ]);
  expect(said()).toHaveLength(2);
  await row.first().click();
  await expect.poll(said).toHaveLength(5);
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
      save({ count: 40, records: some, what: "added" }),
      save({ count: 2, records: [some[0], { ...some[1], what: "edited" }] }),
      save({ count: 1, records: [{ ...some[0], what: "restored" }], undoes: "x" }),
      save({ count: 1, records: [{ ...some[0], what: "edited" }], undoes: "x" }),
      save({ count: 0, records: [], undoes: "x" }),
      did([], { record_id: "gone", what: "erased", person: null }),
    ],
    {},
  );
  await expect.poll(p.says).toEqual([
    "Nora Berg added Ada Holm and Berg & Co",
    // Nobody knows here what happened to the others.
    "Helper for Nora Berg changed Ada Holm, Berg & Co and 38 more",
    "Nora Berg added Ada Holm, Berg & Co and 38 more",
    "Nora Berg added Ada Holm and changed Berg & Co",
    "Nora Berg took back a change, which restored Ada Holm from the trash",
    "Nora Berg took back a change of Ada Holm",
    "Nora Berg took back a change, but everything stayed as it was",
    "Snowblocks erased a contact for good",
  ]);
});

it("counts those who were erased, and not the records that they went out of", async () => {
  const gone = { kind: "contact", id: "gone", what: "erased" };
  const left = { kind: "contact", id: "ada", what: "edited" };
  const p = await open(
    [
      save({ count: 4, records: [gone, left, left] }),
      save({ count: 2, records: [gone, { ...gone, id: "too" }] }),
      save({ count: 5, records: [gone, { ...gone, id: "too" }, { ...gone, id: "three" }] }),
    ],
    {},
  );
  await expect.poll(p.says).toEqual([
    "Nora Berg erased a contact for good and changed 3 other records",
    "Nora Berg erased 2 records for good",
    // Nobody knows here what happened to the other two.
    "Nora Berg erased records for good",
  ]);
});

it("says in the menu of a line who changed it last", async () => {
  const p = await open([
    did([
      ["emails", null, "ada@new.example"],
      ["main_email", null, "ada@new.example"],
      ["status", "p", "c"],
    ]),
  ]);
  await page.getByRole("button", { name: "More about email" }).click();
  await expect.element(page.getByText(/^Emptied by Nora Berg/)).toBeVisible();
  expect(p.asked.at(-1)).toEqual({
    ...{ kind: "contact", id: "ada", fields: ["emails", "main_email"] },
  });
});

it("offers to undo what counts, and says what stayed when it was taken back", async () => {
  const p = await open(
    apart([
      did([["status", "p", "c"]], { id: "one" }),
      did([["status", "p", "c"]], { id: "many", count: 50 }),
      did([["status", "p", "c"]], { in_force: false, stayed: "all" }),
      did([["status", "p", "c"]], { in_force: false, stayed: "some" }),
      did([], { what: "erased" }),
      did([], { what: "deleted", record_id: "gone" }),
    ]),
    undefined,
    true,
  );
  await expect
    .poll(() => p.says().slice(2, 4))
    .toEqual([
      "Nora Berg changed the status from Prospect to Customer Undone, but everything stayed as it was",
      "Nora Berg changed the status from Prospect to Customer Undone, but some of it stayed as it was",
    ]);
  const undo = page.getByRole("button", { name: /^Undo/ });
  await expect
    .poll(() => undo.elements().map((one) => one.textContent))
    .toEqual(["Undo", "Undo all 50"]);
  await undo.last().click();
  await expect.poll(() => p.sent).toEqual(["many"]);
  await expect.element(page.getByRole("button", { name: "Undoing…" })).toBeVisible();
});

it("brings back an earlier value of a field from its menu", async () => {
  const p = await open(
    [did([["location", "Turku", "Oslo"]]), did([["location", null, "Turku"]])],
    undefined,
    true,
  );
  await page.getByRole("button", { name: "More about location" }).click();
  await page.getByRole("button", { name: "Restore Turku" }).click();
  await expect.poll(() => p.sent).toEqual([[{ field: "location", saw: null, want: "Turku" }]]);
});

it("brings back all that was chosen among several at once", async () => {
  const p = await open(
    [
      did([
        ["own.several", null, "west"],
        ["own.several", "south", null],
      ]),
      did([["own.several", null, "north"]]),
    ],
    undefined,
    true,
  );
  await page.getByRole("button", { name: "More about markets" }).click();
  await expect.element(page.getByText(/^Changed by Nora Berg/)).toBeVisible();
  await page.getByRole("button", { name: "Restore North, South" }).click();
  await expect
    .poll(() => p.sent)
    .toEqual([
      [
        { field: "own.several", saw: "west", want: null },
        { field: "own.several", saw: null, want: "south" },
      ],
    ]);
});

it("says that a field was deleted since, and never its key", async () => {
  const gone = ["own.gone", null, "Shiftly"] as [string, unknown, unknown];
  const p = await open(apart([did([gone]), did([gone, ["location", null, "Turku"]])]));
  await expect
    .poll(() => p.says())
    .toEqual([
      "Nora Berg changed a field that is gone",
      "Nora Berg set the location to Turku and changed a field that is gone",
    ]);
});

it("brings back a company as it was", async () => {
  const p = await open(
    [did([["companies", { id: "berg", job_title: "Adviser" }, null]])],
    undefined,
    true,
  );
  await page.getByRole("button", { name: "More about company" }).click();
  await page.getByRole("button", { name: "Restore Berg & Co" }).click();
  const back = { field: "companies", saw: null, want: { id: "berg", job_title: "Adviser" } };
  await expect.poll(() => p.sent).toEqual([[back]]);
});

it("offers nothing to whoever only reads", async () => {
  const p = await open([did([["status", "p", "c"]])]);
  await expect.poll(p.says).toHaveLength(1);
  expect(page.getByRole("button", { name: /Undo|Restore/ }).elements()).toHaveLength(0);
});

it("says what became of the stages, and offers only whoever manages them the way back", async () => {
  const field = (name: string, before: unknown, after: unknown) => ({ field: name, before, after });
  const option = (more: object) => [{ list: "stage", id: "a", name: "Demo", fields: [], ...more }];
  const entries = apart([
    {
      ...{ ...made, entry: "save", count: 6, records: [{ kind: "deal", id: "x", what: "edited" }] },
      options: option({ what: "removed", to: { id: "b", name: "New" } }),
    },
    {
      ...{ ...made, entry: "options", count: 0 },
      options: option({ what: "edited", fields: [field("name", "Meeting", "Demo")] }),
    },
    {
      ...{ ...made, entry: "options", count: 0 },
      options: option({ what: "edited", fields: [field("chance", 30, 40)] }),
    },
  ]);
  const p = await open(entries, {}, true);
  await expect
    .poll(p.says)
    .toEqual([
      "Nora Berg removed the stage Demo and moved its 6 deals to New",
      "Nora Berg renamed the stage Meeting to Demo",
      "Nora Berg changed the stage Demo: chance from 30% to 40%",
    ]);
  await page.getByRole("button", { name: "Undo all 6" }).click();
  expect(p.sent).toEqual(["0"]);
});
it("offers an Editor no way back for a stage", async () => {
  const option = { list: "stage", id: "a", name: "Demo", what: "added", fields: [] };
  const p = await open(
    [{ ...made, entry: "options", count: 0, options: [option] }, did([["location", null, "Oslo"]])],
    {},
    "editor",
  );
  await expect.poll(p.says).toHaveLength(2);
  expect(page.getByRole("button", { name: "Undo" }).elements()).toHaveLength(1);
});
it("brings back a stage also after its deals were erased", async () => {
  const option = { list: "stage", id: "a", name: "Demo", what: "removed", fields: [] };
  const deal = { kind: "deal", id: "x", what: "edited" };
  const p = await open(
    [{ ...made, entry: "save", count: 2, erased: 2, records: [deal], options: [option] }],
    {},
    true,
  );
  await expect.poll(p.says).toHaveLength(1);
  expect(p.says()[0]).not.toContain("Erased");
  await page.getByRole("button", { name: /^Undo/ }).click();
  expect(p.sent).toHaveLength(1);
});

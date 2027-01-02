import { expect, it } from "vitest";
import { page, userEvent, type Locator } from "vitest/browser";
import { render } from "vitest-browser-react";

import { kinds } from "@/features/native-blocks/crm/kinds";
import { RecordPage } from "@/features/native-blocks/crm/record-page";
import { FieldLine } from "@/features/records/field-line";
import { useRowsHeld } from "@/features/records/table/use-rows-held";
import { useSource } from "@/features/records/source";
import { RecordTable } from "@/features/records/table/record-table";
import { createRecords } from "@/sync/records/records";
import { asSent, knownFrom, settled } from "@/sync/records/newcomers";
import type { EditField, Field, Problem, RecordData } from "@/sync/records/types";
import "@/styles/globals.css";
import { InCrm, type Opened } from "./native-blocks/crm/in-crm";
import { everyType, own } from "./own-fields";
import { jobTitle } from "./records/job-title";

const about = (field: string, name = field) => ({
  ...{ field, name, needed: false, made: false },
  operators: [],
});
const option = (id: string, name: string) => ({ id, name, colour: "blue" as const });
const fields: Field[] = [
  {
    ...about("status", "Status"),
    type: "choice",
    options: [option("p", "Prospect"), option("c", "Customer")],
  },
  { ...about("owner", "Owner"), type: "person", edits: false },
  { ...about("notes", "Notes"), type: "text", longest: 5000, lines: true },
  { ...about("location", "Location"), type: "text", longest: 200, lines: false },
  { ...about("employees", "Employees"), type: "number", whole: true },
  { ...about("started", "Started"), type: "date" },
  { ...about("website", "Website"), type: "website" },
  { ...about("linkedin", "LinkedIn"), type: "profile" },
  { ...about("emails", "Email addresses"), type: "email", most: 20 },
  { ...about("main_email", "Main email address"), type: "main", of: "emails" },
  { ...about("phones", "Phones"), type: "phone", most: 20 },
  { ...about("domains", "Domains"), type: "domain", most: 20 },
  {
    ...about("companies", "Companies"),
    type: "link",
    kind: "company",
    most: 20,
    adds: "new_company",
    parts: [jobTitle],
  },
  { ...about("main_company", "Main company"), type: "main", of: "companies" },
  ...everyType.map((type) => own(type)),
];
const company = (id: string, name: string) => ({ kind: "company", id, version: 1, name });
/** A company in the trash. Whoever links to it keeps the link. */
const old = { ...company("old", "Old Works"), trashed_at: "2026-01-01T00:00:00Z" };
const people = [
  { account_id: "nora", name: "Nora Berg", username: "nora" },
  { account_id: "mia", name: "Mia Lind", username: "mia" },
];

const query = { kind: "contact" };
function Rows({ columns }: { columns: { name: string; width: number }[] }) {
  const rows = useRowsHeld(useSource().records, query);
  return (
    <RecordTable
      {...{ query, rows, columns }}
      kind="contact"
      many="Contacts"
      widthOf={() => 300}
      sort={[]}
      look=""
      {...{ asked: undefined, found: undefined, start: undefined, opened: undefined }}
      {...{ ticks: undefined, closePeek: undefined, after: null }}
      {...{ arrange: () => {}, filter: () => {}, leave: () => {}, remove: () => {} }}
    />
  );
}
/** A record on a page and in a table, and a server that saves what it is sent. */
async function open({
  canEdit = true,
  columns = ["name"],
  table = columns.slice(0, 2),
  hasPage = false,
  ...own
}: Record<string, unknown> & {
  canEdit?: boolean;
  columns?: string[];
  /** Those of the table. The first one is the head of its row. */
  table?: string[];
  /** Show the page of the contact, whose fields have a tab in this narrow window. */
  hasPage?: boolean;
}) {
  let revision = 1;
  const ada = {
    ...{ kind: "contact", id: "ada", version: 1, first_name: "Ada", name: "Ada" },
    ...{ status: "p", owner: "nora", ...own },
  } as RecordData & Record<string, unknown>;
  const companies = [{ ...company("berg", "Berg"), status: "c" }, company("lind", "Lind Studio")];
  const sent: EditField[][] = [];
  let refuses: Problem | undefined;
  /** Answers wait for this one. */
  let held: Promise<void> | undefined;
  const point = () => ({
    revision,
    mark: "one",
    depends_on: [],
    linked: [...companies, old],
    people: [
      { ...people[0]!, account_id: "gone", name: "Otto Vale", username: "otto", left: true },
    ],
  });
  const id = (value: unknown) => (value as { id?: string } | null)?.id ?? value;
  function save(edits: EditField[]) {
    for (const { field, saw, want } of edits) {
      if (!fields.find((one) => one.field === field)?.most) ada[field] = want ?? undefined;
      else {
        const others = ((ada[field] as unknown[]) ?? []).filter((one) => id(one) !== id(saw));
        ada[field] = want == null ? others : [...others, want];
      }
    }
    revision++;
    ada.version++;
  }
  const records = createRecords(
    kinds,
    {
      list: async ({ kind, search = "" }) => {
        await held;
        const fits = ({ name }: { name: string }) => name.toLowerCase().includes(search);
        const of = { company: companies.filter(fits), contact: [structuredClone(ada)] };
        // Nobody has a deal.
        const all = of[kind as keyof typeof of] ?? [];
        return { ...point(), count: all.length, records: all, next: null };
      },
      hits: () => Promise.resolve(undefined),
      board: () => Promise.resolve(undefined),
      column: () => Promise.resolve(undefined),
      ids: () => Promise.resolve({ ...point(), ids: ["ada"], next: null }),
      read: () => Promise.resolve({ ...point(), records: [structuredClone(ada)] }),
      save: (_, __, ___, edits) => {
        sent.push(edits.map(asSent));
        if (refuses) return Promise.resolve({ problem: refuses });
        const names = edits.flatMap(({ want }) => (want as { new?: string } | null)?.new ?? []);
        companies.push(...names.map((name) => company("fresh", name)));
        const replaced = [{ field: "companies", before: null, after: { id: "fresh" } }];
        const known = knownFrom(edits, replaced);
        save(settled(edits, known));
        return Promise.resolve({ version: ada.version, known, revision, mark: "one" });
      },
      history: () => Promise.resolve({ ...point(), entries: [], linked: [], people: [] }),
      fields: (kind) => Promise.resolve(kind === "deal" ? [] : fields),
      similar: () => Promise.resolve({ similar: [], links_to: null }),
      add: () => Promise.resolve(undefined),
      ...{ move: () => Promise.resolve(undefined), undo: () => Promise.resolve(undefined) },
      change: () => Promise.resolve(undefined),
      erase: () => Promise.resolve(undefined),
      run: () => Promise.resolve(undefined),
      option: () => Promise.resolve(undefined),
      field: () => Promise.resolve(undefined),
      keepRun: () => Promise.resolve(undefined),
      trashedFields: () => Promise.resolve(undefined),
      countedFields: () => Promise.resolve(undefined),
      mentions: () => Promise.resolve(undefined),
      large: () => Promise.resolve(undefined),
      job: () => Promise.resolve(undefined),
      stopJob: () => Promise.resolve(undefined),
      stays: () => Promise.resolve(undefined),
      subjects: () => Promise.resolve(undefined),
      put: () => Promise.resolve(undefined),
    },
    { restored: () => {}, unsaved: () => {} },
  );
  await Promise.all(["contact", "company", "deal"].map(records.learn));
  records.list({ kind: "contact" }).show();
  await expect.poll(() => records.get("ada")).toBeDefined();
  const opened: Opened[] = [];
  await render(
    <InCrm {...{ records, canEdit, opened }} members={people}>
      {hasPage && (
        <RecordPage
          {...{
            kind: "contact",
            id: "ada",
            part: "Details",
            under: "page",
            isCovered: false,
            showRun: () => {},
          }}
          {...{ setPart: () => {}, leave: () => {}, toAll: () => {} }}
        />
      )}
      <dl className="w-80">
        {columns.map((column) => (
          <FieldLine key={column} at={{ kind: "contact", id: "ada", column }} />
        ))}
      </dl>
      <div className="flex h-96 w-200 flex-col">
        <Rows columns={table.map((name) => ({ name, width: 300 }))} />
      </div>
    </InCrm>,
  );
  return {
    ...{ sent, records, opened },
    refuse: (problem?: Problem) => void (refuses = problem),
    /** Lists are not answered until the answer is called. */
    hold() {
      let answer = () => {};
      held = new Promise((go) => (answer = go));
      return () => answer();
    },
    /** Somebody else saves. */
    other(edits: EditField[]) {
      const asked = records.point()!;
      save(edits);
      const changed = [{ kind: "contact", id: "ada" }];
      records.hear(asked, { revision, mark: "one", known: true, changed, many: [] });
    },
  };
}
const text = (of: Locator) => of.element().textContent;
/** What selects the whole text. */
const all = navigator.platform.startsWith("Mac") ? "{Meta>}a{/Meta}" : "{Control>}a{/Control}";
const change = (name: string) => page.getByRole("button", { name: `Change ${name}`, exact: true });
const line = (name: string) => page.getByRole("definition").filter({ has: change(name) });
const last = (p: { sent: EditField[][] }) => p.sent.at(-1)?.map(({ field, want }) => [field, want]);
/** All values of all lines, the first ones first. */
const said = () => [...document.querySelectorAll("dl dd")].map((dd) => dd.textContent).join(" ");
const hasKeyboard = (name: string) => expect.element(change(name)).toHaveFocus();

it("changes a value of each type where it stands", async () => {
  const p = await open({
    ...{ notes: "One", location: "Turku", employees: 12, started: "2026-01-05" },
    columns: [
      "status",
      "owner",
      "notes",
      "location",
      "employees",
      "started",
      "website",
      "linkedin",
    ],
  });
  async function write(name: string, text: string, key = "{Enter}") {
    await change(name).click();
    await userEvent.keyboard(`${text}${key}`);
    await hasKeyboard(name);
    return last(p);
  }
  // A new line at the end is a new line, and not the end of the text.
  expect(await write("notes", "{Enter}Two", "{Control>}{Enter}{/Control}")).toEqual([
    ["notes", "One\nTwo"],
  ]);
  expect(await write("location", " A")).toEqual([["location", "Turku A"]]);
  expect(await write("employees", "{Backspace}{Backspace}12,000")).toEqual([["employees", 12_000]]);
  await expect.poll(() => text(line("employees"))).toContain("12,000");
  expect(await write("website", "berg.example")).toEqual([["website", "berg.example"]]);
  await expect.element(page.getByRole("link", { name: "berg.example" })).toBeVisible();
  expect(await write("LinkedIn", "linkedin.com/in/ada")).toEqual([
    ["linkedin", "linkedin.com/in/ada"],
  ]);
  await change("started").click();
  await userEvent.fill(page.getByRole("textbox", { name: "started" }), "1 Mar 2040");
  await userEvent.keyboard("{Enter}");
  expect(last(p)).toEqual([["started", "2040-03-01"]]);
  await expect.poll(() => text(line("started"))).toContain("1 Mar 2040");
  expect(await write("status", "cus")).toEqual([["status", "c"]]);
  expect(await write("owner", "mia")).toEqual([["owner", "mia"]]);
  await expect.poll(() => text(line("owner"))).toContain("Mia");
  // It can have nobody, and Escape leaves everything as it was.
  await change("owner").click();
  await page.getByRole("option", { name: "Nobody" }).click();
  expect(last(p)).toEqual([["owner", null]]);
  const before = p.sent.length;
  await write("location", `${all}Oulu`, "{Escape}");
  await write("status", "pro", "{Escape}");
  expect(p.sent.length).toBe(before);
  await expect.poll(() => text(line("location"))).toContain("Turku A");
});

it("adds one more value, makes it the main one and removes the other", async () => {
  const p = await open({
    emails: ["ada@one.example"],
    main_email: "ada@one.example",
    columns: ["main_email"],
  });
  // The first one more is in the menu of the field.
  await page.getByRole("button", { name: /^More about (?!ada)/ }).click();
  const add = page.getByRole("button", { name: "Add another email address" });
  await add.click();
  await userEvent.keyboard("ada@two.example{Enter}");
  await expect.element(add).toHaveFocus();
  expect(last(p)).toEqual([["emails", "ada@two.example"]]);
  await expect.element(page.getByText("ada@two.example is added")).toBeVisible();
  const act = async (value: string, name: string, next = add) => {
    await page.getByRole("button", { name: `More about ${value}` }).click();
    await page.getByRole("menuitem", { name }).click();
    await expect.element(next).toHaveFocus();
  };
  await act("ada@two.example", "Make it the main one");
  expect(last(p)).toEqual([["main_email", "ada@two.example"]]);
  await expect.poll(said).toMatch(/^ada@two.*ada@one/);
  // It was the last other one, so the keyboard goes to the one that is left.
  await act("ada@one.example", "Remove", change("email"));
  expect(p.sent.at(-1)).toEqual([{ field: "emails", saw: "ada@one.example", want: null }]);
  await expect.poll(said).not.toContain("ada@one");
  // One that is refused can be changed right there, until its person gives it up.
  p.refuse("invalid");
  await page.getByRole("button", { name: "More about email" }).click();
  await add.click();
  await userEvent.keyboard("not one{Enter}");
  await expect.element(page.getByText("This is not an email address.")).toBeVisible();
  const field = page.getByRole("textbox", { name: "Another email address" });
  await expect.element(field).toHaveValue("not one");
  await expect.element(field).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(field).not.toBeInTheDocument();
  expect(p.records.needing()).toEqual([]);
  await expect.element(change("email")).toHaveFocus();
});

it("links another company and says what the contact does there", async () => {
  const p = await open({
    ...{ companies: [{ id: "berg", job_title: "CEO" }], main_company: "berg" },
    columns: ["main_company"],
  });
  await expect.poll(() => text(line("company"))).toContain("Berg");
  await page.getByRole("button", { name: "More about company" }).click();
  await page.getByRole("button", { name: "Add another company" }).click();
  // One that is linked already is not offered again.
  await expect.element(page.getByRole("option", { name: "Lind Studio" })).toBeVisible();
  expect(page.getByRole("option", { name: "Berg" }).query()).toBeNull();
  await userEvent.keyboard("lind");
  // Once the answer is there, a new one with this name is offered as well.
  await expect
    .element(page.getByRole("option", { name: "Lind Studio" }))
    .toHaveAttribute("data-highlighted");
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => last(p)).toEqual([["companies", { id: "lind" }]]);
  await change("job title at Lind Studio").click();
  await userEvent.keyboard("Adviser{Enter}");
  expect(last(p)).toEqual([["companies", { id: "lind", job_title: "Adviser" }]]);
});

it("never links a company that does not fit what somebody typed", async () => {
  const p = await open({ companies: [], columns: ["main_company"] });
  await change("company").click();
  await expect.element(page.getByRole("option", { name: "Berg" })).toBeVisible();
  // They are quicker than the answer, and the first of all companies still stood there.
  await userEvent.keyboard("lind{Enter}");
  await expect
    .poll(() => last(p))
    .toEqual([
      ["companies", { id: "lind" }],
      ["main_company", "lind"],
    ]);
});

it("adds a company that nobody has, once the server said that nobody has it", async () => {
  const p = await open({ companies: [], columns: ["main_company", "companies.job_title"] });
  const offered = page.getByRole("option", { name: /^New company/ });
  await change("company").click();
  await expect.element(page.getByRole("option", { name: "Berg" })).toBeVisible();
  expect(offered.query()).toBeNull();
  const answer = p.hold();
  await userEvent.keyboard("Fjelpost{Enter}");
  await expect.element(page.getByText("Searching…")).toBeVisible();
  // Longer than the pause before it is looked for.
  await new Promise((go) => setTimeout(go, 400));
  await userEvent.keyboard("{Enter}");
  expect(offered.query()).toBeNull();
  answer();
  await expect.element(offered).toHaveTextContent("New company “Fjelpost”");
  await expect.element(offered).toHaveAttribute("data-highlighted");
  expect(p.sent).toEqual([]);
  await userEvent.keyboard("{Enter}");
  // What waits for it is about the one that was added.
  p.records.set({ kind: "contact", id: "ada", column: "companies.job_title" }, "Buyer");
  await expect.poll(said).toContain("Fjelpost");
  await expect
    .poll(() => p.sent.map((all) => all.map(({ want }) => want)))
    .toEqual([[{ new: "Fjelpost" }, { new: "Fjelpost" }], [{ id: "fresh", job_title: "Buyer" }]]);
  expect(p.sent[1]![0]!.saw).toEqual({ id: "fresh" });
  await expect.poll(said).toMatch(/Fjelpost.*Buyer/);
  expect(p.records.needing()).toEqual([]);
});

it("keeps the space of a name that somebody types before the search has the keyboard", async () => {
  const p = await open({ companies: [], columns: ["main_company"] });
  await change("company").click();
  await expect.element(page.getByRole("option", { name: "Berg" })).toBeVisible();
  // The button of the list, which has the keyboard until its search is there.
  const button = document.querySelector("dd [aria-expanded=true]")!;
  for (const key of "Quay North") {
    button.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    await Promise.resolve();
  }
  const offered = page.getByRole("option", { name: "New company “Quay North”" });
  await expect.element(offered).toBeVisible();
  expect(p.sent).toEqual([]);
});

it("offers no second company with a name that is there", async () => {
  const p = await open({
    ...{ companies: [{ id: "berg" }], main_company: "berg", columns: ["main_company"] },
  });
  const offered = page.getByRole("option", { name: /^New company/ });
  await change("company").click();
  await userEvent.keyboard("lind studio");
  await expect.element(page.getByRole("option", { name: "Lind Studio" })).toBeVisible();
  expect(offered.query()).toBeNull();
  // Behind those that come close.
  await userEvent.keyboard("{Backspace}{Backspace}");
  await expect.element(offered).toBeVisible();
  const names = page.getByRole("option").elements();
  expect(names.map((one) => one.textContent)).toEqual([
    expect.stringContaining("Lind Studio"),
    "New company “lind stud”",
  ]);
  await userEvent.keyboard("{Escape}{Escape}");
  // One that is linked already is not in the list, and still it is there.
  await page.getByRole("button", { name: "More about company" }).click();
  await page.getByRole("button", { name: "Add another company" }).click();
  await userEvent.keyboard("berg");
  await expect.element(page.getByText("No matches")).toBeVisible();
  expect(offered.query()).toBeNull();
  await userEvent.keyboard("holm");
  await expect.element(offered).toHaveAttribute("data-highlighted");
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => last(p)).toEqual([["companies", { new: "bergholm" }]]);
  await expect.element(page.getByText("bergholm is added")).toBeVisible();
});

it("does not show a company in the trash, and keeps the link to it", async () => {
  const p = await open({
    ...{ companies: [{ id: "old", job_title: "CEO" }, { id: "berg" }], main_company: "old" },
    columns: ["main_company"],
  });
  await expect.poll(said).toMatch(/^Add(?!.*(Old|CEO)).*Berg/);
  await change("company").click();
  await page.getByRole("option", { name: "Lind Studio" }).click();
  await expect
    .poll(() => p.sent.flat().map(({ field, want }) => [field, want]))
    .toEqual([
      ["companies", { id: "lind" }],
      ["main_company", "lind"],
    ]);
  await expect.poll(said).toMatch(/^L?Lind Studio(?!.*Old).*Berg/);
});

it("changes a choice and every address in a cell, and goes on to the next one", async () => {
  const p = await open({
    ...{ emails: ["ada@one.example", "ada@two.example"], main_email: "ada@one.example" },
    columns: ["main_email", "status"],
  });
  const grid = page.getByRole("grid");
  const cell = (at: number) => grid.getByRole(at ? "gridcell" : "rowheader");
  await expect.poll(() => text(cell(0))).toContain("ada@one.example+1");
  await cell(0).click();
  await userEvent.keyboard(`{Enter}{ArrowDown}{Enter}${all}ada@new.example{Enter}`);
  expect(last(p)).toEqual([
    ["emails", null],
    ["emails", "ada@new.example"],
  ]);
  await expect.poll(() => text(cell(0))).toContain("ada@new.example");
  await userEvent.keyboard("{Escape}");
  await expect.element(grid).toHaveFocus();
  // The letter that opens a choice looks for it already.
  await userEvent.keyboard("{ArrowRight}u");
  await expect
    .element(page.getByRole("option", { name: "Customer" }))
    .toHaveAttribute("data-highlighted");
  await userEvent.keyboard("{Enter}");
  expect(last(p)).toEqual([["status", "c"]]);
  await expect.poll(() => text(cell(1))).toContain("Customer");
  await expect.element(grid).toHaveFocus();
  // Tab from an open list goes on, and chooses nothing.
  await userEvent.keyboard("{ArrowLeft}{Enter}{Tab}{Enter}");
  await expect.element(page.getByRole("combobox", { name: "Search status" })).toHaveFocus();
});

it("asks in the cell when somebody else made another address the main one", async () => {
  const p = await open({
    ...{ emails: ["ada@one.example", "ada@two.example"], main_email: "ada@one.example" },
    columns: ["main_email"],
  });
  const cell = page.getByRole("rowheader");
  await cell.click();
  await userEvent.keyboard("mine@one.example");
  // Another address of the same contact is no conflict.
  p.other([{ field: "emails", saw: null, want: "third@one.example" }]);
  await expect.poll(() => text(cell)).toContain("third@one.example");
  expect(text(cell)).not.toContain("changed");
  p.other([{ field: "main_email", saw: "ada@one.example", want: "ada@two.example" }]);
  await expect.poll(() => text(cell)).toContain("This was changed to ada@two.example");
  await cell.getByRole("button", { name: "Keep mine" }).click();
  await expect.element(cell.getByRole("textbox")).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  // It takes the place of the one that they have seen by now.
  expect(last(p)).toEqual([
    ["emails", null],
    ["emails", "mine@one.example"],
    ["main_email", "mine@one.example"],
  ]);
});

it("offers nothing to change to whoever may only read, and says who left", async () => {
  await open({
    canEdit: false,
    owner: "gone",
    emails: ["a@b.example"],
    main_email: "a@b.example",
    columns: ["owner", "main_email", "location"],
  });
  const lines = page.getByRole("definition");
  await expect.poll(() => text(lines.nth(0))).toMatch(/Otto.*left/);
  await expect.poll(() => text(lines.nth(2))).toContain("None");
  expect(lines.getByRole("button", { name: /^(Change|Add)/ }).query()).toBeNull();
});

it("shows the status of the company on the page of a contact, and does not change it there", async () => {
  const p = await open({
    ...{ companies: [{ id: "berg", job_title: "CEO" }], main_company: "berg", columns: [] },
    hasPage: true,
  });
  // Their own one is another, and nobody sees it.
  const about = page.getByRole("button", { name: "More about status" });
  const status = page.getByRole("definition").filter({ has: about });
  await expect.poll(() => text(status)).toBe("Customer");
  expect(change("status").query()).toBeNull();
  await about.click();
  await expect.element(page.getByText("The status of the company")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await page.getByRole("link", { name: "Berg" }).first().click();
  expect(p.opened).toEqual([{ place: "record-company-berg" }]);
  // Without a company it is theirs.
  await change("company").click();
  p.other([
    { field: "companies", saw: { id: "berg" }, want: null },
    { field: "main_company", saw: "berg", want: null },
  ]);
  await userEvent.keyboard("{Escape}");
  await change("status").click();
  await expect.element(page.getByRole("combobox", { name: "Search status" })).toHaveFocus();
});

it("shows the empty fields when somebody asks, and keeps one that they filled in", async () => {
  await open({ columns: [], hasPage: true });
  await expect.element(change("notes")).not.toBeInTheDocument();
  await page.getByRole("button", { name: /^\d+ empty fields$/ }).click();
  await change("notes").click();
  await userEvent.keyboard("First{Enter}{Control>}{Enter}{/Control}");
  await page.getByRole("button", { name: "Hide empty fields" }).click();
  await expect.element(change("notes")).toBeVisible();
  await expect.element(change("location")).not.toBeInTheDocument();
});

/** A cell of the table, after the head of its row. */
const cellAt = (index: number) => page.getByRole("gridcell").nth(index);

it("reads what somebody types into a field of the team, and keeps what it cannot read", async () => {
  const p = await open({
    columns: ["own.number", "own.money"],
    table: ["name", "own.number", "own.money"],
  });
  await cellAt(0).click();
  // Typing starts the editor, and Tab goes on to the next cell.
  await userEvent.keyboard("1,250.5{Tab}");
  expect(last(p)).toEqual([["own.number", 1250.5]]);
  await userEvent.keyboard("$18k{Enter}");
  const wrong = page.getByRole("alert").filter({ hasText: "This workspace has amounts in EUR." });
  await expect.element(wrong).toBeVisible();
  const field = page.getByRole("textbox", { name: "money" });
  await expect.element(field).toHaveValue("$18k");
  await expect.element(field).toHaveFocus();
  expect(p.sent).toHaveLength(1);
  await userEvent.keyboard(`${all}18k{Enter}`);
  await expect.element(wrong).not.toBeInTheDocument();
  expect(last(p)).toEqual([["own.money", { once: "18000", currency: "EUR" }]]);
});

it("turns a yes or no with one press, and with the keyboard", async () => {
  const p = await open({ columns: ["own.yes_no"], table: ["name", "own.yes_no"] });
  const box = page.getByRole("checkbox", { name: "yes_no" });
  await box.click();
  expect(last(p)).toEqual([["own.yes_no", true]]);
  await expect.element(box).toBeChecked();
  // In the table the first press of a quick two chooses the cell, and the second turns it once.
  await cellAt(0).dblClick();
  await expect.element(box).not.toBeChecked();
  await userEvent.keyboard("{Enter}");
  await expect.element(box).toBeChecked();
  // A letter that says neither changes nothing.
  const before = p.sent.length;
  await userEvent.keyboard("z");
  expect(p.sent).toHaveLength(before);
});

it("lets somebody who only reads see a yes or no, and not turn it", async () => {
  const p = await open({
    ...{ canEdit: false, "own.yes_no": true },
    ...{ columns: ["own.yes_no"], table: ["name", "own.yes_no"] },
  });
  const box = page.getByRole("checkbox", { name: "yes_no" });
  await expect.element(box).toBeChecked();
  await expect.element(box).toBeDisabled();
  await cellAt(0).click();
  await userEvent.keyboard("{Enter}");
  expect(p.sent).toEqual([]);
});

it("chooses several one after another, and a rating by its stars", async () => {
  const p = await open({ columns: ["own.several", "own.rating"] });
  await change("several").click();
  await page.getByRole("option", { name: "South" }).click();
  await page.getByRole("option", { name: "North" }).click();
  await expect.element(page.getByRole("option", { name: "West" })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => text(line("several"))).toContain("NorthSouth");
  expect(p.sent.flat().map(({ want }) => want)).toEqual(["south", "north"]);
  await change("rating").click();
  await userEvent.keyboard("4{Enter}");
  expect(last(p)).toEqual([["own.rating", 4]]);
  await expect.element(page.getByRole("img", { name: "4 of 5" }).first()).toBeVisible();
});

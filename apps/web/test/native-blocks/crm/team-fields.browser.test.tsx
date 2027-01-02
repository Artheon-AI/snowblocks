import { useState } from "react";
import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { Details } from "@/features/native-blocks/crm/details";
import { kinds } from "@/features/native-blocks/crm/kinds";
import { FieldsSettings } from "@/features/native-blocks/crm/settings/fields";
import { AddColumn, ColumnsButton } from "@/features/records/table/columns";
import type { Shown } from "@/features/records/table/layout";
import { createRecords } from "@/sync/records/records";
import type {
  Field,
  FieldChange,
  Option,
  OptionRow,
  Problem,
  Requests,
} from "@/sync/records/types";
import { useFields } from "@/sync/records/use-records";
import "@/styles/globals.css";
import { own } from "../../own-fields";
import { InCrm } from "./in-crm";

const builtIn = (field: string, name: string) =>
  ({
    ...{ field, name, needed: false, made: false, operators: [] },
    ...{ type: "text", longest: 200, lines: false },
  }) as Field;
const acme = { kind: "company", id: "acme", version: 1, name: "Acme", location: "Oslo" };

/** A server with one company, which has the fields of the team that somebody adds. */
async function open({ canEdit = true, fields = [] as Field[] } = {}) {
  let revision = 1;
  const all: Record<string, Field[]> = {
    company: [builtIn("name", "Name"), builtIn("location", "Location"), ...fields],
    deal: [
      builtIn("name", "Name"),
      {
        ...{ ...builtIn("company", "Company"), type: "link", kind: "company" },
        path: { name: "company", kind: "company" },
      } as Field,
    ],
    contact: [builtIn("first_name", "First name")],
  };
  const asked: { operation: string; change: FieldChange }[] = [];
  const counted: string[] = [];
  const now = {
    isOffline: false,
    refuses: undefined as Problem | undefined,
    /** How many companies have each option, and how many of them are in the trash. */
    uses: {} as Record<string, [there: number, trashed: number]>,
  };
  const done = new Map<string, string>();
  const point = () => ({ revision, mark: `at ${String(revision)}` });
  const around = () => ({ ...point(), linked: [], people: [] });
  const nothing = () => Promise.resolve(undefined);
  const requests = new Proxy(
    {
      trashedFields: () => Promise.resolve([]),
      countedFields(kind) {
        counted.push(kind);
        const filled = Object.fromEntries(all[kind]!.map(({ field }) => [field, 1]));
        return Promise.resolve({ records: 3, filled });
      },
      fields: (kind) => Promise.resolve([...(all[kind] ?? [])]),
      list({ where = [], trash, group }) {
        const [there, trashed] = now.uses[where[0]?.value as string] ?? [0, 0];
        const groups = Object.entries(now.uses).map(([value, [count]]) => ({
          ...{ value, count, name: value, sums: {} },
        }));
        return Promise.resolve({
          ...{ ...around(), records: [], depends_on: ["company"] },
          count: trash ? trashed : there,
          ...(group && { groups }),
        });
      },
      read: () => Promise.resolve({ ...around(), records: [acme] }),
      field(operation, change) {
        asked.push({ operation, change });
        if (now.refuses) return Promise.resolve({ problem: now.refuses });
        if (!done.has(operation)) {
          revision++;
          const list = all[change.kind]!;
          if ("add" in change) {
            const made = own(change.add.type, change.add.name);
            list.push(made);
            done.set(operation, made.field);
          } else if ("edit" in change) {
            const at = list.findIndex(({ id }) => id === change.id);
            const { options, ...says } = change.edit;
            list[at] = {
              ...{ ...list[at]!, ...says },
              ...(options && { options: options.filter((one) => !("remove" in one)) }),
            } as Field;
            done.set(operation, list[at].field);
          }
        }
        // It is saved, and the answer gets lost on its way.
        if (now.isOffline) return nothing();
        return Promise.resolve({ field: done.get(operation)!, ...point() });
      },
    } as Partial<Requests>,
    { get: (its, name) => its[name as keyof Requests] ?? nothing },
  ) as Requests;
  const records = createRecords(kinds, requests, { restored: () => {}, unsaved: () => {} });
  await Promise.all(["company", "deal", "contact"].map(records.learn));
  records.show(["acme"]);
  await expect.poll(() => records.seen("acme")).toBeTruthy();
  await page.viewport(900, 800);

  function Table({ kind }: { kind: string }) {
    const [columns, setColumns] = useState<Shown[]>([{ name: "name", width: 200 }]);
    const { fields } = useFields(records, kind);
    const its = {
      ...{ kind, columns, widthOf: () => 100 },
      arrange: (change: { columns?: Shown[] | undefined }) => setColumns(change.columns ?? []),
    };
    const labels = columns.map(({ name }) => records.column({ kind, column: name }));
    return (
      <>
        <p aria-label="Headings">{fields && labels.map((one) => one?.label).join(", ")}</p>
        <ColumnsButton {...its} />
        <AddColumn {...its} />
      </>
    );
  }
  function Record() {
    const { fields } = useFields(records, "company");
    return fields && <Details kind="company" id="acme" fields={fields} />;
  }
  const show = (what: "settings" | "table" | "record", kind = "company") =>
    render(
      <InCrm {...{ records, canEdit }}>
        {what === "settings" && <FieldsSettings locked={!canEdit} />}
        {what === "table" && <Table kind={kind} />}
        {what === "record" && <Record />}
      </InCrm>,
    );
  /** Somebody else gives a choice other options, and the page hears of it. */
  async function others(options: Option[]) {
    const at = all.company!.findIndex((one) => one.type === "choice");
    all.company![at] = { ...all.company![at]!, options } as Field;
    await records.learnAnew("company");
  }
  return { asked, counted, now, records, show, others };
}
const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
const name = page.getByRole("textbox", { name: "Name", exact: true });

it("adds a choice with its options in the settings and stays on deals", async () => {
  const p = await open();
  await p.show("settings");
  await expect.element(page.getByText("Companies have no fields of your own yet.")).toBeVisible();
  await page.getByRole("radio", { name: "Deals" }).click({ force: true });
  await button("New field").click();
  await button("Choice").click();
  await button("Add field").click();
  await expect.element(page.getByText("Give it a name.")).toBeVisible();
  await name.fill("Tier");
  await expect.element(page.getByText("Give it a name.")).not.toBeInTheDocument();
  await page.getByRole("textbox", { name: "Option 1", exact: true }).fill("Gold");
  await userEvent.keyboard("{Enter}Silver");
  await button("Add field").click();

  const list = page.getByRole("list", { name: "Your own fields of deals" });
  await expect.element(list).toHaveTextContent("TierChoice, filled in on 1 of 3");
  expect(p.asked.map(({ change }) => change)).toEqual([
    {
      kind: "deal",
      add: {
        ...{ name: "Tier", type: "choice", ask: false },
        options: [
          { name: "Gold", colour: "slate" },
          { name: "Silver", colour: "blue" },
        ],
      },
    },
  ]);
});

it("asks once how much is filled in, and renames a field under its line", async () => {
  const p = await open({ fields: [own("yes_no", "Strategic"), own("rating", "Fit")] });
  await p.show("settings");
  await expect.element(page.getByText("Yes or no, filled in on 1 of 3")).toBeVisible();
  await expect.element(page.getByText("Rating, filled in on 1 of 3")).toBeVisible();
  expect(p.counted).toEqual(["company"]);

  await button("More for Fit").click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await name.fill("strategic");
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByText("A field has this name already.")).toBeVisible();
  expect(p.asked).toEqual([]);
  await name.fill("Match");
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByText("Match", { exact: true })).toBeVisible();
  await expect.element(button("More for Match")).toHaveFocus();
  expect(p.asked[0]!.change).toEqual({
    ...{ kind: "company", id: "id-rating", edit: { name: "Match" }, saw: { name: "Fit" } },
  });
});

/** Opens the form of the only field, which is a choice of North, South and West. */
async function editing(canEdit = true) {
  const p = await open({ canEdit, fields: [own("choice", "Region")] });
  p.now.uses = { north: [3, 1], west: [0, 0] };
  await p.show("settings");
  await button("More for Region").click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await expect.element(option(1)).toHaveValue("North");
  const sent = () => {
    const { change } = p.asked.at(-1)!;
    return "edit" in change ? change : undefined;
  };
  return { ...p, sent };
}
const option = (at: number) =>
  page.getByRole("textbox", { name: `Option ${String(at)}`, exact: true });
const row = (id: string, name: string, colour: string) => ({ id, name, colour });
const saw = [
  row("north", "North", "blue"),
  row("south", "South", "green"),
  row("west", "West", "amber"),
];

it("saves the name and every option of a field as one change", async () => {
  const p = await editing();
  await expect
    .element(page.getByRole("list", { name: "Options", exact: true }))
    .toHaveTextContent("3");
  await name.fill("Area");
  await userEvent.fill(option(2), "  Far  south ");
  await userEvent.keyboard("{Enter}East");
  await button("Remove West").click();
  await expect.element(button("Remove West")).not.toBeInTheDocument();
  await button("Remove North").click();
  const asks = page.getByRole("alertdialog", { name: "Remove North?" });
  await expect
    .element(asks.getByText("4 companies have it now, 1 of them in the trash."))
    .toBeVisible();
  await asks.getByRole("combobox").click();
  await page.getByRole("option", { name: "East" }).click();
  await asks.getByRole("button", { name: "Remove" }).click();
  expect(p.asked).toEqual([]);

  await button("Save").click();
  await expect.element(page.getByText("Area", { exact: true })).toBeVisible();
  const { edit, saw: seen } = p.sent()!;
  const east = edit.options?.[1] as OptionRow;
  expect(edit).toEqual({
    name: "Area",
    options: [
      row("south", "Far south", "green"),
      { id: east.id, name: "East", colour: "amber", new: true },
      { ...saw[2], remove: {} },
      { ...saw[0], remove: { to: east.id } },
    ],
  });
  expect(seen).toEqual({ name: "Region", options: saw });
});

it("takes in what others do to the options, and keeps what is typed", async () => {
  const p = await editing();
  await userEvent.fill(option(1), "Mine");
  await p.others([...saw.slice(1).toReversed(), { ...saw[0]!, name: "Theirs" }] as Option[]);
  await expect.element(option(3)).toHaveValue("Mine");
  await expect.element(option(1)).toHaveValue("West");
  await expect.element(page.getByText("Somebody changed this to Theirs meanwhile.")).toBeVisible();
  await p.others([saw[1]] as Option[]);
  await expect.element(option(2)).toHaveValue("Mine");
  await expect.element(page.getByText(/^Somebody removed it meanwhile/)).toBeVisible();
  await button("Save").click();
  await expect.poll(() => p.sent()?.saw.options).toEqual([saw[1]]);
  expect(p.sent()!.edit.options).toMatchObject([saw[1], { name: "Mine", new: true }]);
});

it("says under a line that its name is taken before anything is sent", async () => {
  const p = await editing();
  await userEvent.fill(option(3), "nórth");
  await expect.element(page.getByText(/^There is an option called/)).not.toBeInTheDocument();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByText("There is an option called nórth already.")).toBeVisible();
  await button("Save").click();
  await expect.element(page.getByText("Two options have the same name.")).toBeVisible();
  expect(p.asked).toEqual([]);
});

it("asks what the records get when only the server knows that there are some", async () => {
  const p = await editing();
  await button("Remove West").click();
  await expect.element(button("Remove West")).not.toBeInTheDocument();
  p.now.uses = { west: [0, 2] };
  p.now.refuses = "option_used";
  await button("Save").click();
  const asks = page.getByRole("alertdialog", { name: "Remove West?" });
  await expect.element(asks.getByText("2 companies in the trash have it.")).toBeVisible();
  await asks.getByRole("button", { name: "Remove" }).click();
  p.now.refuses = undefined;
  await button("Save").click();
  await expect.element(button("More for Region")).toHaveFocus();
  expect(p.sent()!.edit.options!.at(-1)).toEqual({ ...saw[2], remove: { to: "north" } });
});

it("keeps what was written until it is known to be saved, and adds it once", async () => {
  const p = await open();
  await p.show("table");
  p.now.isOffline = true;
  await button("Add a column").click();
  await page.getByRole("combobox", { name: "Find a field" }).fill("Fit");
  await userEvent.keyboard("{Enter}");
  await expect.element(name).toHaveValue("Fit");
  await button("Rating").click();
  await button("Add field").click();
  await expect.element(page.getByText(/^Could not confirm/)).toBeVisible();
  await userEvent.click(page.getByLabelText("Headings"), { force: true });
  await expect.element(name).toHaveValue("Fit");

  p.now.isOffline = false;
  await button("Try again").click();
  await expect.element(page.getByLabelText("Headings")).toHaveTextContent("Company, Fit");
  expect(p.asked[1]).toEqual(p.asked[0]);
  expect(p.records.fields("company")!.filter((one) => one.name === "Fit")).toHaveLength(1);
});

it("adds a field from the columns and goes back to them", async () => {
  const p = await open();
  await p.show("table");
  await button("Columns").click();
  await button("Add a column").last().click();
  await button("New field").click();
  await button("Cancel").click();
  await button("New field").click();
  await name.fill("Nickname");
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("list", { name: "Shown" })).toHaveTextContent("Nickname");
});

it("adds a field on a record, where it stays in sight while it is empty", async () => {
  const p = await open();
  await p.show("record");
  await button("New field").click();
  await name.fill("Nickname");
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByText("Nickname", { exact: true })).toBeVisible();
});

it("offers a Viewer no form, in no place", async () => {
  const p = await open({ canEdit: false, fields: [own("rating", "Fit")] });
  const settings = await p.show("settings");
  await expect.element(page.getByText("Rating, filled in on 1 of 3")).toBeVisible();
  await expect.element(button("New field")).not.toBeInTheDocument();
  await expect.element(button(/^More for/)).not.toBeInTheDocument();
  await settings.unmount();
  const table = await p.show("table");
  await button("Add a column").click();
  await expect.element(page.getByRole("option", { name: "Fit" })).toBeVisible();
  await page.getByRole("combobox", { name: "Find a field" }).fill("Else");
  await expect.element(page.getByText("Nothing found")).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByText(/^New field/)).not.toBeInTheDocument();
  await expect.element(name).not.toBeInTheDocument();
  await table.unmount();
  await p.show("record");
  await expect.element(page.getByText("Oslo")).toBeVisible();
  await expect.element(button("New field")).not.toBeInTheDocument();
});

it("keeps what the company says behind one line, and finds it by typing", async () => {
  const p = await open({ fields: [own("rating", "Fit")] });
  await p.show("table", "deal");
  await button("Add a column").click();
  const option = (name: string) => page.getByRole("option", { name, exact: true });
  await expect.element(option("Location")).not.toBeInTheDocument();
  await option("More about the company").click();
  await expect.element(option("Location")).toBeVisible();
  await expect.element(option("Fit")).toBeVisible();
  // The cell that leads there says the name already, and a new field would be one of the deals.
  await expect.element(option("Name")).not.toBeInTheDocument();
  await expect.element(button("New field")).not.toBeInTheDocument();
  await expect.element(page.getByPlaceholder("Find in Company")).toHaveFocus();
  await userEvent.keyboard("{Backspace}");
  await expect.element(page.getByPlaceholder("Find a field")).toHaveFocus();
  await option("More about the company").click();
  await option("Company").click();
  await page.getByRole("combobox", { name: "Find a field" }).fill("fit");
  await option("Company › Fit").click();
  await expect.element(page.getByLabelText("Headings")).toHaveTextContent("Deal, Company › Fit");
  // One that is a column already is offered no more.
  await button("Add a column").click();
  await option("More about the company").click();
  await expect.element(option("Location")).toBeVisible();
  await expect.element(option("Fit")).not.toBeInTheDocument();
});

it("sends an option that is on its way out as it is, and offers it to nobody", async () => {
  const p = await editing();
  await p.others([saw[0]!, { ...saw[1]!, removing: true }, saw[2]!] as Option[]);
  await expect.element(page.getByText("Being removed")).toBeVisible();
  await expect.element(option(2)).not.toBeInTheDocument();
  await button("Remove North").click();
  const asks = page.getByRole("alertdialog", { name: "Remove North?" });
  await asks.getByRole("combobox").click();
  await expect.element(page.getByRole("option", { name: "West" })).toBeVisible();
  await expect.element(page.getByRole("option", { name: "South" })).not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}{Escape}");
  await userEvent.fill(option(3), "Wild west");
  await button("Save").click();
  await expect
    .poll(() => p.sent()?.edit.options)
    .toEqual([saw[0], saw[1], { ...saw[2], name: "Wild west" }]);
});

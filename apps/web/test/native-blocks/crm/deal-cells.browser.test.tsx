import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { kinds } from "@/features/native-blocks/crm/kinds";
import { RecordsPage } from "@/features/native-blocks/crm/records-page";
import { addDays, todayIn } from "@/lib/days";
import { createRecords } from "@/sync/records/records";
import type { EditField, Field, News, RecordData } from "@/sync/records/types";
import "@/styles/globals.css";
import { InCrm } from "./in-crm";

const about = (field: string, name: string, more: Partial<Field> = {}) => ({
  ...{ field, name, needed: false, made: false, operators: [] },
  ...more,
});
const option = (id: string, name: string, means?: "won" | "lost") => ({
  ...{ id, name, colour: "blue" as const },
  ...(means && { means }),
});
const stage = (...open: ReturnType<typeof option>[]): Field => ({
  ...{ ...about("stage", "Stage", { needed: true }), type: "choice" },
  options: [...open, option("won", "Won", "won"), option("lost", "Lost", "lost")],
});
const stages = [option("new", "New"), option("talk", "Meeting")];
const fields: Field[] = [
  { ...about("name", "Name", { needed: true }), type: "text", longest: 200, lines: false },
  stage(...stages),
  { ...about("value", "Value"), type: "money", currencies: ["EUR", "GBP"] },
  { ...about("expected_close", "Expected close"), type: "date" },
  { ...about("contacts", "Contacts"), type: "link", kind: "contact", most: 50 },
  { ...about("owner", "Owner"), type: "person", edits: false },
  { ...about("days_in_stage", "Days in stage", { made: true }), type: "days" },
  { ...about("lost_because", "Lost because"), type: "choice", options: [option("price", "Price")] },
  { ...about("paused_until", "Paused until"), type: "date" },
  { ...about("closed", "Closed"), type: "date", operators: ["in_last"] },
];
/** Beside the name of a contact stands where they work. */
const ofContacts: Field[] = [
  { ...about("companies", "Companies"), type: "link", kind: "company", most: 50 },
  { ...about("main_company", "Main company"), type: "main", of: "companies" },
];
type Deal = RecordData & Record<string, unknown>;
const contact = (id: string, name: string) => ({ kind: "contact", id, version: 1, name });
const people = [contact("ada", "Ada Holm"), contact("bea", "Bea Lind")];
const idOf = (value: unknown) => (value as { id?: string } | null)?.id ?? value;

/** The open deals in a table, and a server that saves what it is sent. */
async function open({
  canEdit = true,
  columns = ["name", "stage", "value", "expected_close"],
} = {}) {
  let [revision, now] = [1, fields];
  const deals = new Map<string, Deal>(
    [
      { id: "holm", name: "Holm, pilot", stage: "new", contacts: [{ id: "ada" }] },
      { id: "lind", name: "Lind, drivers", stage: "new" },
      {
        id: "vik",
        name: "Vik, cranes",
        stage: "lost",
        lost_because: "price",
        closed: "2026-01-03",
      },
    ].map((deal) => [deal.id, { ...deal, kind: "deal", version: 1 }]),
  );
  const point = () => ({ revision, mark: `at-${String(revision)}` });
  const nobody = { linked: [], people: [] };
  const nothing = () => Promise.resolve(undefined);
  /** What each change did, as the edits that take it back. */
  const back = new Map<string, () => void>();
  function put(id: string, edits: EditField[]) {
    const deal = { ...deals.get(id)! };
    for (const { field, saw, want } of edits) {
      const of = now.find((one) => one.field === field);
      const others = [deal[field] ?? []].flat().filter((one) => idOf(one) !== idOf(saw));
      deal[field] = of?.most ? [...others, ...(want ? [want] : [])] : (want ?? undefined);
    }
    deals.set(id, { ...deal, version: deal.version + 1 });
  }
  function save(all: { id: string; edit: EditField[] }[]) {
    const before = new Map(deals);
    all.forEach(({ id, edit }) => put(id, edit));
    revision++;
    back.set(point().mark, () => {
      for (const { id } of all)
        deals.set(id, { ...before.get(id)!, version: deals.get(id)!.version + 1 });
    });
    return point();
  }
  const changes: string[][] = [];
  const records = createRecords(
    kinds,
    {
      ...{
        ids: nothing,
        hits: nothing,
        history: nothing,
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
        put: (_, all) => {
          const point = save(all);
          return Promise.resolve({
            ...point,
            records: all.map(({ id }) => ({ id, version: deals.get(id)!.version })),
          });
        },
        move: nothing,
      },
      ...{ board: nothing, column: nothing },
      add: nothing,
      list({ kind, search = "" }) {
        const all = kind === "deal" ? [...deals.values()] : kind === "contact" ? people : [];
        const found = all.filter(({ name }) => name!.toLowerCase().includes(search.toLowerCase()));
        const list = { depends_on: [kind], next: null, count: found.length, records: found };
        return Promise.resolve({ ...point(), ...nobody, linked: people, ...list });
      },
      read: (ids) =>
        Promise.resolve({
          ...{ ...point(), ...nobody, linked: people },
          records: [...deals.values(), ...people].filter(({ id }) => ids.includes(id)),
        }),
      similar: () => Promise.resolve({ similar: [], links_to: null }),
      fields: (kind) =>
        Promise.resolve(kind === "deal" ? now : kind === "contact" ? ofContacts : []),
      save(_, __, id, edit) {
        const point = save([{ id, edit }]);
        return Promise.resolve({ ...point, version: deals.get(id)!.version });
      },
      change(_, all) {
        changes.push(all.map(({ id }) => id));
        return Promise.resolve(save(all));
      },
      undo(undo, id) {
        back.get(id)!();
        revision++;
        const count = { changes: 1, records: 1, left: 0, stayed: [], stayed_count: 0 };
        return Promise.resolve({ undo, ...count, ...nobody, ...point() });
      },
    },
    { restored: () => {}, unsaved: () => {} },
  );
  await Promise.all(["deal", "company", "contact"].map(records.learn));
  await page.viewport(1300, 700);
  await render(
    <InCrm
      {...{ records, canEdit }}
      place="crm-deals"
      members={[{ account_id: "nora", username: "nora", name: "Nora Berg", role: "admin" }]}
    >
      <div className="flex h-150 w-300">
        <RecordsPage
          kind="deal"
          layout={{ columns: columns.map((name) => ({ name, width: 160 })) }}
          asked={{ search: "", only: false, filters: [] }}
          {...{ arrange: () => {}, ask: () => {}, leave: () => {}, trash: () => {} }}
          {...{ start: undefined, opened: undefined, closePeek: undefined, showView: () => {} }}
        />
      </div>
    </InCrm>,
  );
  await expect.element(page.getByRole("row", { name: /Holm/ })).toBeVisible();
  return {
    ...{ records, changes },
    deal: (id: string) => deals.get(id)!,
    /** The team changes what there is to choose. */
    async offers(...open: ReturnType<typeof option>[]) {
      now = fields.map((one) => (one.field === "stage" ? stage(...open) : one));
      revision++;
      const news: News = { ...point(), known: true, changed: [], many: [], options: true };
      records.hear(records.point(), news);
      await expect.poll(() => records.fields("deal")).toBe(now);
    },
    /** Paste a text from elsewhere into the selected cell. */
    paste(text: string) {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", text);
      document.dispatchEvent(new ClipboardEvent("paste", { clipboardData, cancelable: true }));
    },
  };
}
const today = todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone);
const cells = (row: string) =>
  [...document.querySelectorAll("[role=row]")]
    .find((one) => one.textContent?.includes(row))!
    .querySelectorAll<HTMLElement>("[role=gridcell]");
/** Select a cell beside what stands in it, which can lead somewhere. */
async function select(row: string, at: number) {
  await userEvent.click(cells(row)[at]!, { position: { x: 154, y: 4 } });
}
const said = (text: string | RegExp) =>
  expect.element(page.getByText(text, { exact: false })).toBeVisible();

it("changes a stage, a value, a day and contacts with the keys alone, and goes on from there", async () => {
  const p = await open({
    columns: ["name", "stage", "value", "expected_close", "contacts", "owner"],
  });
  await select("Holm", 1);
  await userEvent.keyboard("meet{Enter}{ArrowUp}{ArrowRight}");
  await expect.poll(() => p.deal("holm")["stage"]).toBe("talk");
  // Typed over it, an amount means the same as in a form.
  await userEvent.keyboard("600 a month{Enter}{ArrowUp}");
  await expect
    .poll(() => p.deal("holm")["value"])
    .toMatchObject({ currency: "EUR", monthly: "600", months: 12 });
  // The fields of it begin at the part that there is.
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("textbox", { name: "Monthly" })).toHaveFocus();
  await userEvent.keyboard("{Tab}24{Enter}{ArrowUp}{ArrowRight}");
  await expect.poll(() => p.deal("holm")["value"]).toMatchObject({ monthly: "600", months: 24 });
  await userEvent.keyboard("in 2 weeks{Enter}{ArrowUp}{ArrowRight}");
  await expect.poll(() => p.deal("holm")["expected_close"]).toBe(addDays(today, 14));
  // Tab goes on to the next cell from a list as well, with what is ticked by then.
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("option", { name: /Bea Lind/ })).toBeVisible();
  await userEvent.keyboard("bea");
  await expect.element(page.getByRole("option", { name: /Ada Holm/ })).not.toBeInTheDocument();
  await userEvent.keyboard("{Enter}{Tab}");
  await expect.poll(() => p.deal("holm")["contacts"]).toEqual([{ id: "ada" }, { id: "bea" }]);
  await expect.element(page.getByRole("grid")).toHaveFocus();
  await expect.poll(() => cells("Holm")[4]!.textContent).toContain("+1");
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("option", { name: "Nora Berg" })).toBeVisible();
});

it("gives up a value or a day with Escape, and keeps a day only once it is understood", async () => {
  const p = await open();
  await select("Holm", 2);
  await userEvent.keyboard("{Enter}500{Escape}");
  await expect.poll(() => cells("Holm")[2]!.textContent).not.toContain("500");
  await userEvent.keyboard("{ArrowRight}someday");
  const day = page.getByRole("textbox", { name: "Expected close" });
  await expect.element(day).toHaveAttribute("aria-invalid", "true");
  await userEvent.keyboard("{Enter}");
  await expect.element(day).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Tomorrow" }));
  await expect.poll(() => p.deal("holm")["expected_close"]).toBe(addDays(today, 1));
  expect(p.deal("holm")["value"]).toBeUndefined();
});

it("offers what a deal can say only while it can say it, and never takes away what it needs", async () => {
  const p = await open({ columns: ["name", "lost_because", "closed", "paused_until"] });
  const pop = () => document.querySelectorAll("[data-in-cell], [role=listbox]").length;
  await select("Holm", 1);
  await userEvent.keyboard("{Enter}");
  expect(pop()).toBe(0);
  p.paste("Price");
  await said("Only a lost deal says this.");
  await select("Vik", 3);
  await userEvent.keyboard("{Enter}");
  expect(pop()).toBe(0);
  p.paste("tomorrow");
  await said("Only an open deal can be paused.");
  // A closed deal has a day on which it closed, and no later one than today.
  await userEvent.keyboard("{ArrowLeft}{Backspace}{Enter}");
  await expect.element(page.getByRole("button", { name: "Yesterday" })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "No date" })).not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  p.paste("in 2 weeks");
  await said("Closed cannot be a day that lies ahead.");
  expect(p.deal("vik")["closed"]).toBe("2026-01-03");
  // Nobody pauses a deal until today.
  await select("Holm", 3);
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("button", { name: "Today", exact: true })).toBeDisabled();
});

it("pastes what a spreadsheet has, or says why nothing was pasted", async () => {
  const p = await open();
  await select("Holm", 2);
  p.paste("£1,200 + 450 a month for 6 months\r\n");
  await said("1 cell pasted");
  await expect.poll(() => p.deal("holm")["value"]).toMatchObject({ currency: "GBP", months: 6 });
  await userEvent.click(page.getByRole("button", { name: "Undo" }));
  await expect.poll(() => p.deal("holm")["value"]).toBeUndefined();
  await select("Lind", 2);
  p.paste("100 CHF");
  await said("Nothing was pasted");
  await said("“100 CHF”: This workspace has amounts in EUR and GBP.");
  await userEvent.keyboard("{ArrowLeft}");
  p.paste("Meeting");
  await said("Lind, drivers moved to Meeting");
  await expect.poll(() => p.deal("lind")["stage"]).toBe("talk");
  // Why it was lost is asked wherever that is said, and a win says who said yes.
  p.paste("Lost");
  await said("Why was Lind, drivers lost?");
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("dialog", { name: /^Why/ })).not.toBeInTheDocument();
  expect(p.deal("lind")["stage"]).toBe("talk");
  await expect.element(page.getByRole("grid")).toHaveFocus();
  p.paste("Won");
  await said("Lind, drivers said yes");
  await expect.poll(() => p.deal("lind")["stage"]).toBe("won");
  expect(p.deal("lind")["value"]).toBeUndefined();
});

it("changes one field of several deals as one, and takes it back as one", async () => {
  const p = await open();
  for (const name of ["Select Holm, pilot", "Select Lind, drivers"])
    await userEvent.click(page.getByRole("checkbox", { name }));
  await userEvent.click(page.getByRole("button", { name: "Edit a field" }));
  // Everything that somebody can change on one of them, and nothing that the server works out.
  await expect
    .poll(() =>
      page
        .getByRole("option")
        .elements()
        .map((one) => one.textContent.replace(/\W+$/, "")),
    )
    .toEqual([
      ...["Stage", "Value", "Expected close", "Contacts", "Owner", "Lost because"],
      ...["Paused until", "Closed"],
    ]);
  await userEvent.keyboard("exp{Enter}");
  await said("Expected close of 2 deals");
  await userEvent.keyboard("tomorrow{Enter}");
  await said("Expected close changed for 2 deals");
  expect(p.changes).toEqual([["holm", "lind"]]);
  const days = () => ["holm", "lind"].map((id) => p.deal(id)["expected_close"]);
  expect(days()).toEqual([addDays(today, 1), addDays(today, 1)]);
  await userEvent.click(page.getByRole("button", { name: "Undo" }));
  await said("Undone: expected close changed for 2 deals");
  expect(days()).toEqual([undefined, undefined]);
  // They are still ticked.
  await userEvent.click(page.getByRole("button", { name: "Assign" }));
  await userEvent.click(page.getByRole("option", { name: "Nora Berg" }));
  await said("2 deals assigned");
  expect(p.deal("lind")["owner"]).toBe("nora");
});

it("shows another name of a stage in a list that is open, and offers a removed one no more", async () => {
  const p = await open();
  const offered = () =>
    page
      .getByRole("option")
      .elements()
      .map((one) => one.textContent.replace(/\W+$/, ""));
  await select("Holm", 1);
  await userEvent.keyboard("{Enter}");
  await expect.poll(offered).toEqual(["New", "Meeting", "Won", "Lost"]);
  await p.offers(option("talk", "First talk"), option("new", "New"));
  await expect.poll(offered).toEqual(["First talk", "New", "Won", "Lost"]);
  await userEvent.keyboard("{Escape}");
  await userEvent.click(page.getByRole("checkbox", { name: "Select Holm, pilot" }));
  await userEvent.click(page.getByRole("button", { name: "Edit a field" }));
  await userEvent.keyboard("sta{Enter}");
  await expect.poll(offered).toEqual(["First talk", "New", "Won", "Lost"]);
  await p.offers(option("new", "New"));
  await expect.poll(offered).toEqual(["New", "Won", "Lost"]);
});

it("gives a Viewer the values to look at and to copy, and nothing to change", async () => {
  const p = await open({ canEdit: false });
  expect(page.getByRole("checkbox").elements()).toEqual([]);
  await select("Holm", 2);
  await userEvent.keyboard("{Enter}700{Enter}");
  expect(document.querySelectorAll("[role=dialog], input").length).toBe(0);
  p.paste("700");
  await said("Viewers can look at records, and not change them.");
  expect(p.deal("holm").version).toBe(1);
});

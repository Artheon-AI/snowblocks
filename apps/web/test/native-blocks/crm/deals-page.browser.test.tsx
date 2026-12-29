import { useState } from "react";
import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { CrmPage } from "@/features/native-blocks/crm/crm-page";
import { kinds } from "@/features/native-blocks/crm/kinds";
import type { TableLayout } from "@/features/records/table/layout";
import { createViews } from "@/features/records/table/views";
import {
  activeTab,
  lastOf,
  move,
  newTab,
  updateTab,
  visit,
  type Tabs,
} from "@/features/tabs/model";
import type { Navigation } from "@/features/tabs/use-navigation";
import type { Place } from "@/lib/place";
import { createRecords } from "@/sync/records/records";
import type { Field, Query } from "@/sync/records/types";
import "@/styles/globals.css";
import { InCrm } from "./in-crm";

const about = (field: string, name: string, more: Partial<Field> = {}) => ({
  ...{ field, name, needed: false, made: false, operators: [] },
  ...more,
});
const option = (id: string, name: string, more: object = {}) => ({
  ...{ id, name, colour: "blue" as const },
  ...more,
});
const fields: Field[] = [
  {
    ...{ ...about("name", "Name"), type: "text", longest: 200, lines: false, needed: true },
    operators: ["contains"],
  },
  {
    ...{ ...about("stage", "Stage"), type: "choice", needed: true, operators: ["is", "is_not"] },
    options: [
      option("new", "New", { most_days: 7 }),
      option("won", "Signed", { means: "won" }),
      option("lost", "Lost", { means: "lost" }),
    ],
  },
  { ...about("value", "Value"), type: "money", currencies: ["EUR", "GBP"] },
  { ...about("expected_close", "Expected close"), type: "date" },
  { ...about("owner", "Owner"), type: "person" },
  { ...about("company", "Company"), type: "link", kind: "company" },
  {
    ...{ ...about("type", "Type"), type: "choice", operators: ["is", "is_not"] },
    options: [option("fresh", "New business"), option("again", "Extension", { means: "renewal" })],
  },
  { ...about("days_in_stage", "Days in stage", { made: true }), type: "days" },
  { ...about("lost_because", "Lost because"), type: "choice", options: [option("price", "Price")] },
  {
    ...{ ...about("lost_in", "Lost in", { made: true }), type: "choice" },
    options: [option("new", "New")],
  },
  { ...about("try_again_on", "Try again on"), type: "date" },
  { ...about("closed", "Closed"), type: "date" },
];
const ago = (days: number) => new Date(Date.now() - days * 24 * 3600_000).toISOString();
const id = (at: number) => `0000000${String(at)}-0000-4000-8000-000000000000`;
const pounds = { currency: "GBP", once: "1200", monthly: "450", months: 12 };
const all = [
  {
    ...{ name: "Holm, pilot", stage: "new", type: "fresh", expected_close: "2020-01-15" },
    ...{ value: pounds, days_in_stage: { since: ago(9) } },
  },
  {
    ...{ name: "Lind, second year", stage: "new", type: "again", expected_close: "2090-03-01" },
    ...{ value: { currency: "EUR", once: "900" }, days_in_stage: { since: ago(2) } },
  },
  {
    ...{ name: "Berg, starter", stage: "won", type: "fresh", closed: "2026-01-02" },
    ...{ value: { currency: "EUR", once: "100" }, days_in_stage: { since: ago(400) } },
  },
  {
    ...{ name: "Vik, drivers", stage: "lost", type: "fresh", closed: "2026-01-03" },
    ...{ lost_because: "price", lost_in: "new", expected_close: "2020-01-15" },
  },
].map((deal, at) => ({ ...deal, kind: "deal", id: id(at), version: 1 }));

/** Whether a deal fits, by the few ways in which these tests ask. */
function fits(deal: object, { field, is, value }: NonNullable<Query["where"]>[number]) {
  const has = String((deal as Record<string, unknown>)[field]);
  if (is === "contains") return has.toLowerCase().includes(String(value).toLowerCase());
  return [value].flat().includes(has) === (is === "is");
}

/** The page of the deals in one tab, which goes its way as in the app. */
async function open({ place = "crm-deals" as Place, canEdit = true, deals = all } = {}) {
  const point = { revision: 1, mark: "one" };
  const nobody = { linked: [], people: [] };
  const nothing = () => Promise.resolve(undefined);
  /** The last list with an order of its own, which is that of the table. */
  let query: Query | undefined;
  const records = createRecords(
    kinds,
    {
      ...{
        ids: nothing,
        hits: nothing,
        board: nothing,
        column: nothing,
        undo: nothing,
        erase: nothing,
        similar: nothing,
      },
      ...{ add: nothing, save: nothing, move: nothing },
      list(asked) {
        if (asked.sort) query = asked;
        const found = deals.filter(
          (deal) =>
            asked.kind === "deal" &&
            (asked.where ?? []).every((one) => fits(deal, one)) &&
            (!asked.any || asked.any.some((one) => fits(deal, one))),
        );
        return Promise.resolve({
          ...{ ...point, ...nobody, depends_on: ["deal"], next: null },
          ...{ count: found.length, records: found, worth: { [id(0)]: "7590" } },
          sums: {
            currency: "EUR",
            total: `${String(found.length)}000.4`,
            expected: "0",
            without_rate: 0,
          },
        });
      },
      read: (ids) =>
        Promise.resolve({
          ...{ ...point, ...nobody, worth: { [id(0)]: "7590" } },
          records: deals.filter((deal) => ids.includes(deal.id)),
        }),
      history: () => Promise.resolve({ entries: [], ...nobody }),
      fields: () => Promise.resolve(fields),
    },
    { restored: () => {}, unsaved: () => {} },
  );
  await Promise.all(["deal", "company", "contact"].map(records.learn));
  const views = createViews();
  const start = newTab(place);
  const now: { place?: Place; tables?: Record<string, TableLayout> } = {};
  function Page() {
    const [layout, show] = useState<Tabs>({ tabs: [start], active: start.id });
    const [tables, setTables] = useState<Record<string, TableLayout>>({});
    const [headEnd, setHeadEnd] = useState<HTMLElement | null>(null);
    const [side, setSide] = useState<HTMLElement | null>(null);
    const tab = activeTab(layout);
    Object.assign(now, { place: tab.place, tables });
    const to = (next: Tabs) => {
      show(next);
      return activeTab(next);
    };
    const nav = {
      ...{ ...layout, tab, tables },
      arrange: (key: string, change: TableLayout) =>
        setTables((all) => ({ ...all, [key]: { ...all[key], ...change } })),
      go: (page: Place) => to(visit(layout, { place: lastOf(tab, page), isOpened: true })),
      beside: (peek: Place, over = tab.place) => to(visit(layout, { place: over, peek })),
      closePeek: () => void to(visit(layout, { place: tab.place })),
      leave: () => void to(updateTab(layout, move(tab, "back", 1))),
    } as unknown as Navigation;
    const shown = { nav, records, views, headEnd, side, covered: false, trash: () => {} };
    return (
      <InCrm {...{ records, nav, views, canEdit }}>
        <header ref={setHeadEnd} />
        <button onClick={() => nav.go("crm-deals")}>Deals</button>
        <div className="flex h-150 w-300">
          <div className="flex min-w-0 flex-1 flex-col">
            <CrmPage {...shown} />
          </div>
          <div ref={setSide} className="contents" />
        </div>
      </InCrm>
    );
  }
  await page.viewport(1300, 700);
  await render(<Page />);
  return { now, asked: () => query };
}
const grid = page.getByRole("grid");
const tab = (name: string) =>
  page.getByRole("navigation", { name: "Views" }).getByRole("button", { name });
/** The first lines of the table, from its headings on. */
const says = (...lines: string[]) =>
  expect
    .poll(() =>
      [...document.querySelectorAll("[role=row]")].map((row) =>
        [...row.children]
          .map((cell) => cell.textContent)
          .filter(Boolean)
          .join(" | "),
      ),
    )
    .toEqual(lines);

it("shows the deals of each tab with its own columns, order and sum", async () => {
  const p = await open();
  await says(
    "Deal | Stage | Value | Expected close | Owner | Days in stage | Type",
    "Holm, pilot | New | £6,600 | 15 Jan 2020 | 9 | New business",
    "Lind, second year | New | €900 | 1 Mar 2090 | 2 | Extension",
  );
  // A sum is said short, and in full to whoever points at it.
  await expect.element(grid.getByTitle("€2,000.40")).toHaveTextContent("€2,000");
  await tab("Renewals").click();
  await says(
    "Deal | Stage | Value | Expected close | Owner | Days in stage | Type",
    "Lind, second year | New | €900 | 1 Mar 2090 | 2 | Extension",
  );
  await tab("Won").click();
  // A team calls the stage as it likes, and it is still the one that means won.
  await expect.element(page.getByRole("group", { name: "Stage is Signed" })).toBeVisible();
  await says(
    "Deal | Value | Closed | Company | Owner | Type",
    "Berg, starter | €100 | 2 Jan 2026 | New business",
  );
  expect(p.asked()?.sort).toEqual([{ field: "closed", descending: true }]);
  await tab("Lost").click();
  await says(
    "Deal | Lost because | Lost in | Value | Closed | Try again on | Owner",
    "Vik, drivers | Price | New | 3 Jan 2026",
  );
  expect(p.now.place).toBe("crm-deals-lost");
  // Nobody adds a deal here yet.
  expect(page.getByRole("button", { name: "New deal" }).query()).toBeNull();
});

it("marks what is late and what takes too long, only while a deal is open", async () => {
  await open();
  const hint = "Longer than the 7 days meant for this stage";
  const days = grid.getByRole("row").getByText(/^\d$/);
  await expect.element(days.nth(0)).toHaveAttribute("title", hint);
  await expect.element(days.nth(1)).not.toHaveAttribute("title");
  await expect.element(grid.getByText("15 Jan 2020")).toHaveClass("text-destructive");
  await expect.element(grid.getByText("1 Mar 2090")).not.toHaveClass("text-destructive");
  await expect
    .element(grid.getByText("£6,600"))
    .toHaveAttribute("title", "£450 a month for 12 months, £1,200 one-off, €7,590 for us");
  await tab("Lost").click();
  await page.getByRole("button", { name: "Add a column" }).click();
  await page.getByRole("option", { name: "Expected close" }).click();
  await expect.element(grid.getByText("15 Jan 2020")).not.toHaveClass("text-destructive");
});

it("keeps what the view asks for, whatever somebody adds to it", async () => {
  const p = await open();
  for (const name of ["pilot", "starter"]) {
    await page.getByRole("button", { name: "Filter", exact: true }).click();
    await userEvent.keyboard(name);
    await page.getByRole("option", { name: `Name contains “${name}”` }).click();
    await expect.element(page.getByRole("group", { name: `Deal contains ${name}` })).toBeVisible();
  }
  const ofView = { field: "stage", is: "is_not", value: ["won", "lost"] };
  const own = ["pilot", "starter"].map((value) => ({ field: "name", is: "contains", value }));
  await expect.poll(() => p.asked()?.where).toEqual([ofView, ...own]);
  await expect.element(page.getByText("No deals fit this view.")).toBeVisible();
  await page.getByRole("button", { name: "And: all of these count. Change to or" }).click();
  await expect.poll(() => p.asked()).toMatchObject({ where: [ofView], any: own });
  // A deal that is won stays out, although its name would be enough.
  await expect
    .element(grid.getByRole("button", { name: "Holm, pilot", exact: true }))
    .toBeVisible();
  expect(page.getByText("Berg, starter").query()).toBeNull();
  await page.getByRole("button", { name: "Remove the filter Deal" }).first().click();
  await page.getByRole("button", { name: "Remove the filters" }).click();
  await expect
    .element(page.getByRole("group", { name: "Stage is not Signed or Lost" }))
    .toBeVisible();
  expect(page.getByRole("group", { name: "Deal contains" }).query()).toBeNull();
  await expect
    .element(grid.getByRole("button", { name: "Lind, second year", exact: true }))
    .toBeVisible();
  // Without that condition too, all deals are there.
  await page.getByRole("button", { name: "Remove the filter Stage" }).click();
  await expect
    .element(grid.getByRole("button", { name: "Berg, starter", exact: true }))
    .toBeVisible();
});

it("leads back to the tab in which somebody was, and keeps how they arranged each", async () => {
  const p = await open({ place: "crm-deals-won" });
  await grid.getByRole("button", { name: "Berg, starter", exact: true }).click();
  await expect.element(grid).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Deals", exact: true }).first().click();
  expect(p.now.place).toBe("crm-deals-won");
  await expect.element(tab("Won")).toHaveAttribute("aria-current", "true");
  await page.getByRole("button", { name: "Columns" }).click();
  await page.getByRole("button", { name: "Hide Company" }).click();
  expect(Object.keys(p.now.tables!)).toEqual(["deal/won"]);
  await userEvent.keyboard("{Escape}");
  // The arrows go through the tabs.
  (tab("Won").element() as HTMLElement).focus();
  await userEvent.keyboard("{ArrowLeft}{Enter}");
  await expect.element(tab("Renewals")).toHaveAttribute("aria-current", "true");
  expect(p.now.place).toBe("crm-deals-renewals");
});

it("says which view the deal beside it is in, and keeps it open in the next tab", async () => {
  const p = await open();
  await grid.getByRole("button", { name: "Holm, pilot", exact: true }).hover();
  await grid.getByRole("button", { name: "Open Holm, pilot beside" }).click();
  await expect.element(page.getByText("1 of 2 in Open deals")).toBeVisible();
  await tab("Lost").click();
  await expect.element(page.getByRole("complementary", { name: "Holm, pilot" })).toBeVisible();
  expect(p.now.place).toBe("crm-deals-lost");
  // It is not in this one, so it stands among all of them.
  await expect.element(page.getByText("1 of 4 in Deals")).toBeVisible();
});

it("says what a deal is while there are none, and offers nothing that does not work", async () => {
  await open({ deals: [] });
  await expect.element(page.getByRole("heading", { name: "No deals yet" })).toBeVisible();
  await expect.element(tab("Won")).toBeVisible();
  expect(page.getByRole("button", { name: /^New|Remove the filters/ }).query()).toBeNull();
});
it("only says that nothing fits where the other tabs have some", async () => {
  await open({ deals: all.slice(0, 1), place: "crm-deals-won" });
  await expect.element(page.getByText("No deals fit this view.")).toBeVisible();
  expect(page.getByRole("button", { name: "Remove the filters" }).query()).toBeNull();
});

it("lists all tabs in a menu where they do not fit beside each other", async () => {
  const p = await open();
  expect(page.getByRole("button", { name: "All 4 views" }).query()).toBeNull();
  await page.viewport(1300, 700);
  document.querySelector<HTMLElement>("nav[aria-label=Views]")!.style.maxWidth = "150px";
  await page.getByRole("button", { name: "All 4 views" }).click();
  await page.getByRole("menuitem", { name: "Lost" }).click();
  await expect.poll(() => p.now.place).toBe("crm-deals-lost");
  // The one that is open comes into sight.
  await expect.element(tab("Lost")).toBeInViewport();
});

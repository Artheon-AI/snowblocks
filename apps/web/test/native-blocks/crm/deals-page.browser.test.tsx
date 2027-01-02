import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";

import { all, open } from "./deals-around";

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
  const p = await open({ place: "crm-deals-open" });
  await says(
    "Deal | Stage | Value | Next step | Expected close | Owner | Days in stage | Type",
    "Holm, pilot | New | £6,600 | No next step | 15 Jan 2020 | 9 | New business",
    "Lind, second year | New | €900 | No next step | 1 Mar 2090 | 2 | Extension",
  );
  // A sum is said short, and in full to whoever points at it.
  await expect.element(grid.getByTitle("€2,000.40")).toHaveTextContent("€2,000");
  await tab("Renewals").click();
  await says(
    "Deal | Stage | Value | Next step | Expected close | Owner | Days in stage | Type",
    "Lind, second year | New | €900 | No next step | 1 Mar 2090 | 2 | Extension",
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
  await expect.element(page.getByRole("button", { name: "New deal" })).toBeVisible();
});

it("marks what is late and what takes too long, only while a deal is open", async () => {
  await open({ place: "crm-deals-open" });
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
  const p = await open({ place: "crm-deals-open" });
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
  const p = await open({ place: "crm-deals-open" });
  await grid.getByRole("button", { name: "Holm, pilot", exact: true }).hover();
  await grid.getByRole("button", { name: "Open Holm, pilot beside" }).click();
  await expect.element(page.getByText("1 of 2 in Open deals")).toBeVisible();
  await tab("Lost").click();
  await expect.element(page.getByRole("complementary", { name: "Holm, pilot" })).toBeVisible();
  expect(p.now.place).toBe("crm-deals-lost");
  // It is not in this one, so it stands among those that are open.
  await expect.element(page.getByText("1 of 2 in Open deals")).toBeVisible();
  await grid.getByRole("button", { name: "Vik, drivers", exact: true }).hover();
  await grid.getByRole("button", { name: "Open Vik, drivers beside" }).click();
  await expect.element(page.getByRole("complementary", { name: "Vik, drivers" })).toBeVisible();
  await tab("Open deals").click();
  // And one that is over is among all.
  await expect.element(page.getByText("4 of 4 in Deals")).toBeVisible();
});

it("says what a deal is while there are none, in place of the whole page", async () => {
  await open({ deals: [], place: "crm-deals-open" });
  await expect.element(page.getByRole("heading", { name: "No deals yet" })).toBeVisible();
  // There is nothing to look at in another way.
  await expect.element(tab("Won")).not.toBeInTheDocument();
  await page.getByRole("button", { name: "New deal" }).click();
  await expect.element(page.getByRole("dialog", { name: "New deal" })).toBeVisible();
});
it("only says that nothing fits where the other tabs have some", async () => {
  await open({ deals: all.slice(0, 1), place: "crm-deals-won" });
  await expect.element(page.getByText("No deals fit this view.")).toBeVisible();
  expect(page.getByRole("button", { name: "Remove the filters" }).query()).toBeNull();
});

it("lists all tabs in a menu where they do not fit beside each other", async () => {
  const p = await open({ place: "crm-deals-open" });
  expect(page.getByRole("button", { name: "All 5 views" }).query()).toBeNull();
  await page.viewport(1300, 700);
  document.querySelector<HTMLElement>("nav[aria-label=Views]")!.style.maxWidth = "150px";
  await page.getByRole("button", { name: "All 5 views" }).click();
  await page.getByRole("menuitem", { name: "Lost" }).click();
  await expect.poll(() => p.now.place).toBe("crm-deals-lost");
  // The one that is open comes into sight.
  await expect.element(tab("Lost")).toBeInViewport();
});

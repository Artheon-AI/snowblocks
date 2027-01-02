import { StrictMode } from "react";
import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { partsOfRecord } from "@/features/shell/joined";
import { addDays, today } from "@/lib/days";
import type { Place } from "@/lib/place";
import type { RecordData } from "@/sync/records/types";
import "@/styles/globals.css";
import { DealsOfRecord } from "@/features/native-blocks/crm/deals/deals-of-record";
import { tasksOn, type Task } from "../../records/tasks";
import { companyFields, fields } from "./deals-around";
import { InCrm } from "./in-crm";
import { OneTab, type Seen } from "./one-tab";

const day = (by: number) => addDays(today(), by);
const uuid = (at: number) => `${String(at).padStart(8, "0")}-0000-4000-8000-000000000000`;
const record = (kind: string, at: number, name: string, more: object = {}) =>
  ({ kind, id: uuid(at), version: 1, name, ...more }) as RecordData;
const [halden, pilot, second, , resting, waiting] = [1, 2, 3, 4, 5, 6].map(uuid) as string[];
const deal = { stage: "new", owner: "felix", company: { id: halden } };
const allRecords = () => [
  record("company", 1, "Halden"),
  record("deal", 2, "Pilot", deal),
  record("deal", 3, "Second", deal),
  record("deal", 4, "First year", { ...deal, stage: "won", closed: "2026-01-02" }),
  record("deal", 5, "Resting", { ...deal, stage: "talks", paused_until: day(9) }),
  record("deal", 6, "Waiting", { ...deal, stage: "talks", paused_until: day(9) }),
];
const task = (id: string, title: string, deals: string[], more: Partial<Task> = {}): Task => ({
  ...{ id, title, owner: "nora", due: day(0) },
  about: deals.map((id) => ({ kind: "deal", id })),
  ...more,
});
const contract = task("contract", "Send the contract", [pilot!]);
const members = [
  { account_id: "nora", name: "Nora Berg", username: "nora", role: "admin" },
  { account_id: "felix", name: "Félix Moreau", username: "felix", role: "editor" },
];
const parts = partsOfRecord.filter(({ name }) => name === "Tasks");

async function open(
  tasks: Task[],
  { canEdit = true, wide = 1300, place = "crm-deals-open", others = allRecords() } = {},
) {
  await page.viewport(wide, 750);
  const p = tasksOn(today(), tasks, { others, fields: { deal: fields, company: companyFields } });
  const seen: Seen = {};
  await render(
    <StrictMode>
      <OneTab
        {...{ records: p.records, canEdit, members, seen }}
        place={place as Place}
        more={parts}
        width={Math.min(wide, 1200)}
      />
    </StrictMode>,
  );
  return p;
}
const grid = page.getByRole("grid");
const cell = (id: string | undefined) => page.elementLocator(document.getElementById(at(id))!);
const at = (id: string | undefined) => `cell-${id!}-next_step`;
const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
const line = page.getByRole("textbox", { name: "Next step" });
const press = (keys: string) => userEvent.keyboard(keys);
const says = (id: string | undefined) =>
  expect.poll(() => document.getElementById(at(id))?.textContent);
const names = () =>
  [...document.querySelectorAll("[role=rowheader]")].map((one) => one.textContent);
/** One press selects the cell, as every other one. */
async function select(id: string | undefined) {
  await says(id).toBeDefined();
  await cell(id).click();
}

it("says the step with its day, or that an open deal has none", async () => {
  await open([contract, task("after", "Pick it up again", [resting!], { due: day(9) })]);
  await expect.element(page.getByRole("columnheader", { name: /^Next step/ })).toBeVisible();
  await says(pilot).toContain("Send the contractToday");
  await says(second).toBe("No next step");
  await says(resting).toContain("Pick it up again");
  await says(waiting).toBe("");
});

it("finishes from the cell, keeps the rows and the keyboard, and asks nothing", async () => {
  const p = await open([contract, task("call", "Call Beth", [second!], { due: day(3) })]);
  await page
    .getByRole("columnheader", { name: /^Next step/ })
    .getByRole("button")
    .click();
  await page.getByRole("menuitem", { name: "Due soonest first" }).click();
  await expect.poll(() => names()[0]).toContain("Pilot");
  const before = names();
  await button("Finish Send the contract").dblClick();
  await says(pilot).toBe("No next step");
  p.news();
  expect(p.asked.filter((one) => one === "done")).toHaveLength(1);
  expect(names()).toEqual(before);
  expect(document.querySelector("input:not([type=checkbox])[aria-label='Next step']")).toBeNull();
  await expect.element(grid).toHaveFocus();
});

it("changes the step in place, and goes on as in every other cell", async () => {
  const p = await open([contract]);
  await select(pilot);
  await press("{Enter}");
  await expect.element(line).toHaveValue("Send the contract, Today");
  await press("Send the terms, tomorrow{Tab}");
  await says(pilot).toContain("Send the termsTomorrow");
  await expect.element(line).not.toBeInTheDocument();
  expect(grid.element().getAttribute("aria-activedescendant")).toBe(
    `cell-${pilot!}-expected_close`,
  );
  await expect
    .poll(() => p.all.get("contract"))
    .toMatchObject({ title: "Send the terms", due: day(1) });
  // Escape leaves it as it is.
  await press("{ArrowLeft}{Enter}Something else{Escape}");
  await says(pilot).toContain("Send the termsTomorrow");
  expect(p.edits).toHaveLength(1);
});

it("begins a new text for the same task with a letter, which has no day unless it says one", async () => {
  const p = await open([contract]);
  await select(pilot);
  await press("Call Beth");
  await expect.element(line).toHaveValue("Call Beth");
  // Nothing is saved while they type.
  expect(p.edits).toEqual([]);
  await press("{Enter}");
  await says(pilot).toBe("Call Beth");
  await expect.poll(() => p.all.get("contract")?.title).toBe("Call Beth");
  expect(p.all.get("contract")?.due).toBeUndefined();
  expect(p.all.size).toBe(1);
});

it("adds a step for the owner of the deal, without a message", async () => {
  const p = await open([]);
  await select(second);
  await press("{Enter}");
  await expect.element(line).toHaveAttribute("placeholder", "Send proposal, Friday");
  await press("Call Beth, tomorrow{Enter}");
  await says(second).toContain("Call BethTomorrow");
  p.news();
  expect(p.adds.map(({ all }) => all[0]!.add)).toEqual([
    { title: "Call Beth", due: day(1), owner: "felix", about: [{ kind: "deal", id: second }] },
  ]);
  await expect.element(button("Finish Call Beth")).toBeVisible();
  expect(page.getByText(/is added/).query()).toBeNull();
});

it("keeps the words for the task that stood there when somebody finishes it meanwhile", async () => {
  const p = await open([contract, task("call", "Call Beth", [pilot!], { due: day(3) })]);
  await select(pilot);
  await press("{Enter}Send the terms");
  p.other("contract", { finished_at: "2026-01-02T00:00:00Z" });
  p.news();
  // The row says the other step by now, also to this line.
  await expect.poll(() => p.records.seen(pilot!)).toMatchObject({ next_step: { id: "call" } });
  await expect.element(line).toHaveValue("Send the terms");
  await press(" again{Enter}");
  await expect.poll(() => p.all.get("contract")?.title).toBe("Send the terms again");
  p.news();
  expect(p.all.get("call")?.title).toBe("Call Beth");
  await says(pilot).toContain("Call Beth");
});

it("adds what somebody typed also when they press elsewhere", async () => {
  const p = await open([]);
  await select(second);
  await press("Call Beth");
  await cell(pilot).click();
  await says(second).toBe("Call Beth");
  await expect.poll(() => p.adds.length).toBe(1);
  await expect.element(line).not.toBeInTheDocument();
});

it("says at the cell what was not added, with its words", async () => {
  const p = await open([]);
  p.refuseNew({ problem: "forbidden", problems: [] } as never);
  await select(second);
  await press("Call Beth{Enter}{ArrowUp}");
  await expect.element(page.getByText(/^This was not accepted/)).toBeVisible();
  await button("Edit").click();
  await expect.element(line).toHaveValue("Call Beth");
});

it("is neither emptied nor pasted into, and is copied as its title", async () => {
  const p = await open([contract]);
  await select(pilot);
  await press("{Delete}");
  await expect.element(page.getByText(/A next step is not emptied/)).toBeVisible();
  const data = new DataTransfer();
  document.dispatchEvent(new ClipboardEvent("copy", { clipboardData: data, bubbles: true }));
  expect(data.getData("text/plain")).toBe("Send the contract");
  document.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true }));
  await expect.element(page.getByText("A next step is typed, not pasted.")).toBeVisible();
  expect(p.edits).toEqual([]);
  expect(p.adds).toEqual([]);
});

it("keeps the rows where they are after somebody adds a step", async () => {
  const p = await open([task("call", "Call Beth", [second!], { due: day(3) })]);
  await page
    .getByRole("columnheader", { name: /^Next step/ })
    .getByRole("button")
    .click();
  await page.getByRole("menuitem", { name: "Due soonest first" }).click();
  await expect.poll(() => names()[0]).toContain("Second");
  const before = names();
  await select(pilot);
  await press("Send the terms, today{Enter}");
  await says(pilot).toContain("Send the terms");
  p.news();
  // They go elsewhere, and find the row where it was.
  await button("Filter").click();
  await press("{Escape}");
  await expect.element(button("Filter")).toHaveFocus();
  await expect.element(button("Update rows")).toBeVisible();
  expect(names()).toEqual(before);
  await button("Update rows").click();
  await expect.poll(() => names()[0]).toContain("Pilot");
});

it("offers nothing to a Viewer, and nothing on a deal that has ended", async () => {
  await open([contract], { canEdit: false });
  await says(pilot).toContain("Send the contract");
  expect(cell(pilot).getByRole("button").query()).toBeNull();
  await select(pilot);
  await press("{Enter}x");
  expect(line.query()).toBeNull();
});

it("has a third row on a phone with the step alone", async () => {
  await open([contract], { wide: 390 });
  const row = (id: string | undefined) => document.getElementById(`line-${id!}`)!;
  await expect.poll(() => row(pilot)?.textContent).toMatch(/Send the contract$/);
  expect(row(second).textContent).toMatch(/No next step$/);
  expect(row(pilot).closest("li")!.offsetHeight).toBe(84);
});

it("stands after the stage in the deals of a company, for the open ones", async () => {
  const tasks = [contract, task("after", "Pick it up again", [resting!], { due: day(9) })];
  const p = tasksOn(today(), tasks, {
    others: allRecords(),
    fields: { deal: fields, company: companyFields },
  });
  await render(
    <InCrm records={p.records} members={members} place="crm-companies">
      <div className="page-scroll">
        <DealsOfRecord kind="company" id={halden!} />
      </div>
    </InCrm>,
  );
  const row = (name: string) => page.getByRole("link", { name: new RegExp(name) });
  await expect.element(row("Pilot")).toMatchTextContent(/NewSend the contract/);
  await expect.element(row("Resting")).toMatchTextContent(/Pick it up again/);
  await expect.element(row("Second")).not.toMatchTextContent(/next step/i);
});

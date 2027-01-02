import { StrictMode } from "react";
import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { partsOfRecord } from "@/features/shell/joined";
import { addDays, today } from "@/lib/days";
import type { Place } from "@/lib/place";
import type { RecordData } from "@/sync/records/types";
import "@/styles/globals.css";
import { tasksOn, type Task } from "../../records/tasks";
import { companyFields, fields } from "./deals-around";
import { OneTab, type Seen } from "./one-tab";

const day = (by: number) => addDays(today(), by);
const uuid = (at: number) => `${String(at).padStart(8, "0")}-0000-4000-8000-000000000000`;
const record = (kind: string, at: number, name: string, more: object = {}) =>
  ({ kind, id: uuid(at), version: 1, name, ...more }) as RecordData;
const [halden, beth, pilot, second, over] = [1, 2, 3, 4, 5].map(uuid) as [
  string,
  string,
  string,
  string,
  string,
];
const deal = { stage: "new", owner: "felix", company: { id: halden } };
const allRecords = () => [
  record("company", 1, "Halden"),
  record("contact", 2, "Beth Ashby", { first_name: "Beth", companies: [{ id: halden }] }),
  record("deal", 3, "Halden, pilot", deal),
  record("deal", 4, "Halden, second site", deal),
  record("deal", 5, "Halden, first year", { ...deal, stage: "won", closed: "2026-01-02" }),
];
const kindOf = new Map(allRecords().map(({ id, kind }) => [id, kind]));
const task = (id: string, title: string, about: string[], more: Partial<Task> = {}): Task => ({
  ...{ id, title, owner: "nora", due: day(0) },
  about: about.map((id) => ({ kind: kindOf.get(id)!, id })),
  ...more,
});
const contract = task("contract", "Send the contract", [pilot]);
const members = [
  { account_id: "nora", name: "Nora Berg", username: "nora", role: "admin" },
  { account_id: "felix", name: "Félix Moreau", username: "felix", role: "editor" },
];
const parts = partsOfRecord.filter(({ name }) => name === "Tasks");

async function open(
  place: string,
  tasks: Task[],
  { canEdit = true, wide = 1300, others = allRecords() } = {},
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
  await expect.element(page.getByRole("tab", { name: "Overview" })).toBeVisible();
  /** The server has the new one, and the page hears of it. */
  async function isAdded(title: string) {
    await expect.poll(() => [...p.all.values()].some((one) => one.title === title)).toBe(true);
    p.news();
  }
  return { ...p, isAdded, go: (to: string) => seen.nav!.go(to as Place), nav: () => seen.nav! };
}
const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
const line = (name: string) => page.getByRole("listitem", { name, exact: true });
const tab = (name: RegExp) => page.getByRole("tab", { name });
const adding = page.getByRole("textbox", { name: "Add the next step" });
const addingTask = page.getByRole("textbox", { name: "Add a task" });
const text = (says: string) => page.getByText(says, { exact: true });
const press = (keys: string) => userEvent.keyboard(keys);
const lines = () =>
  [...document.querySelectorAll("[data-task]")].map((one) => one.getAttribute("aria-label"));
const asks = async (does = true) =>
  await expect
    .element(adding)
    .toHaveAttribute("placeholder", does ? "What comes next?" : "Send proposal, Friday");

it("finishes the next step of a deal and types the next one, again and again, by the keys alone", async () => {
  const p = await open(`record-deal-${pilot}`, [contract]);
  await expect.element(page.getByRole("region", { name: "Next steps" })).toBeVisible();
  await expect.element(line("Send the contract")).toBeVisible();
  await asks(false);
  await press("t");
  await expect.element(adding).toHaveFocus();
  for (const [done, next] of [
    ["Send the contract", "Call Beth"],
    ["Call Beth", "Send the invoice"],
  ] as const) {
    await press("{Shift>}{Tab}{/Shift}d");
    await expect.element(line(done)).not.toBeInTheDocument();
    await asks();
    await expect.element(adding).toHaveFocus();
    await press(`${next}, tomorrow{Enter}`);
    await p.isAdded(next);
    await expect.element(line(next)).toBeVisible();
    await asks(false);
    await expect.element(adding).toHaveFocus();
  }
  // Each of them is for whoever has the deal.
  expect(p.adds.map(({ all }) => all[0]!.add)).toEqual(
    ["Call Beth", "Send the invoice"].map((title) => ({
      ...{ title, due: day(1), owner: "felix", about: [{ kind: "deal", id: pilot }] },
    })),
  );
});

it("takes the question back with the finish, and asks again once that counts again", async () => {
  const p = await open(`record-deal-${pilot}`, [contract]);
  await button("Finish Send the contract").click();
  await asks();
  await expect.element(adding).toHaveFocus();
  await press("{Control>}z{/Control}");
  await expect.element(line("Send the contract")).toBeVisible();
  await asks(false);
  const undo = p.records.acts().at(-1)!;
  p.records.undo(undo.change!, undo.what);
  await asks();
  // Whoever leaves the line without an answer can come back to it.
  await press("{Escape}");
  await expect.element(adding).not.toHaveFocus();
  await asks();
});

it("stops asking when a colleague says the next step, and leaves what was typed", async () => {
  const p = await open(`record-deal-${pilot}`, [contract]);
  await button("Finish Send the contract").click();
  await asks();
  await press("Send pro");
  p.add(task("theirs", "Theirs", [pilot]));
  p.news();
  await expect.element(line("Theirs")).toBeVisible();
  await asks(false);
  await expect.element(adding).toHaveValue("Send pro");
  await expect.element(adding).toHaveFocus();
  // Nobody asks again once that one is done elsewhere.
  p.other("theirs", { finished_at: "2026-01-06T10:00:00Z", finished_by: "felix" });
  p.news();
  await expect.element(line("Theirs")).not.toBeInTheDocument();
  await asks(false);
});

it("asks only for an open deal without another step, and never where the finish was elsewhere", async () => {
  const p = await open(`record-company-${halden}`, [
    contract,
    task("one", "First of two", [second]),
    task("two", "Second of two", [second]),
    task("won", "Send the last invoice", [over]),
  ]);
  // From the last line up, so that none moves under the pointer in between.
  for (const name of ["Send the last invoice", "First of two", "Send the contract"]) {
    await button(`Finish ${name}`).click();
    await expect.element(line(name)).not.toBeInTheDocument();
  }
  await expect
    .element(addingTask)
    .toHaveAttribute("placeholder", expect.stringContaining("Send proposal"));
  await expect.element(addingTask).not.toHaveFocus();
  for (const [id, name, does] of [
    [second, "Halden, second site", false],
    [over, "Halden, first year", false],
    [pilot, "Halden, pilot", true],
  ] as const) {
    p.go(`record-deal-${id}`);
    await expect.element(page.getByRole("heading", { name: `Change name ${name}` })).toBeVisible();
    await tab(/^Tasks/).click();
    // Now it is known what the deal has.
    await expect.element(page.getByText(/^(\d open, )?1 done$/)).toBeVisible();
    await tab(/^Overview/).click();
    await asks(does);
  }
  p.go(`record-deal-${second}`);
  await expect.element(page.getByRole("heading", { name: /second site/ })).toBeVisible();
  p.go(`record-deal-${pilot}`);
  // It waited for this page.
  await expect.element(adding).toHaveFocus();
  await press("Call Beth{Enter}");
  await p.isAdded("Call Beth");
  await asks(false);
  p.go(`record-deal-${second}`);
  p.go(`record-deal-${pilot}`);
  await expect.element(line("Call Beth")).toBeVisible();
  await asks(false);
});

it("leaves the cursor of somebody who types elsewhere, and asks all the same", async () => {
  const p = await open(`record-deal-${pilot}`, [contract]);
  // What is asked for from here on waits, and the tasks are here by then.
  await expect.element(line("Send the contract")).toBeVisible();
  p.hold();
  await button("Finish Send the contract").click();
  await button("Change name").click();
  await expect.poll(() => document.activeElement?.matches("input, textarea")).toBe(true);
  const field = document.activeElement;
  p.release();
  await asks();
  expect(document.activeElement).toBe(field);
});

it("has the tasks of its contacts and deals on a company, each once and with its record", async () => {
  const p = await open(`record-company-${halden}`, [
    task("all", "About all", [halden, beth, pilot], { due: day(-1) }),
    task("deal", "About the pilot", [pilot]),
    task("beth", "About Beth", [beth], { due: day(1) }),
    task("own", "Their own", [halden], { due: day(2) }),
    task("later", "Later", [beth], { due: day(3) }),
    task("last", "Last", [second], { due: day(4) }),
    task("done", "Done before", [beth], { finished_at: "2026-01-06T10:00:00Z" }),
  ]);
  await expect.element(page.getByRole("region", { name: "To do" })).toBeVisible();
  await expect.poll(lines).toEqual(["About all", "About the pilot", "About Beth", "Their own"]);
  await expect.element(tab(/^Tasks/)).toHaveTextContent("Tasks6");
  const linkIn = (name: string) => line(name).getByRole("link");
  await expect.element(linkIn("About the pilot")).toHaveTextContent("Halden, pilot");
  await expect.element(linkIn("About Beth")).toHaveTextContent("BBeth Ashby");
  await expect.element(linkIn("Their own")).not.toBeInTheDocument();
  await expect.element(linkIn("About all")).not.toBeInTheDocument();
  // The next one comes up at once.
  await button("Finish About all").click();
  await expect.poll(lines).toEqual(["About the pilot", "About Beth", "Their own", "Later"]);
  await button("All 5 tasks").click();
  await expect.element(text("5 open, 2 done")).toBeVisible();
  await expect
    .poll(lines)
    .toEqual([
      ...["About the pilot", "About Beth", "Their own", "Later", "Last"],
      ...["About all", "Done before"],
    ]);
  // Beth goes to another company, and hers go along.
  p.otherRecord(beth, { companies: [] });
  p.news();
  await expect.element(text("3 open, 1 done")).toBeVisible();
  await expect.element(tab(/^Tasks/)).toHaveTextContent("Tasks3");
});

it("goes to the line with T from every part, and the button says so", async () => {
  const p = await open(`record-contact-${beth}`, [task("one", "Call her", [beth, pilot])]);
  await expect.element(line("Call her")).toBeVisible();
  // It is about more than her, and she is the page.
  await expect.element(line("Call her").getByRole("link")).not.toBeInTheDocument();
  const start = button("Task");
  await expect.element(start).toHaveAttribute("title", "Task  T");
  await start.click();
  await expect.element(addingTask).toHaveFocus();
  await expect.element(tab(/^Overview/)).toHaveAttribute("aria-selected", "true");
  await tab(/^Activity/).click();
  await press("t");
  await expect.element(tab(/^Tasks/)).toHaveAttribute("aria-selected", "true");
  await expect.element(addingTask).toHaveFocus();
  await press("Ask her for the plan{Enter}");
  await p.isAdded("Ask her for the plan");
  await expect.element(line("Ask her for the plan")).toBeVisible();
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
});

it("works on the record in the side view, and asks there", async () => {
  const p = await open(`record-company-${halden}`, [
    contract,
    task("beth", "About Beth", [beth], { due: day(1) }),
  ]);
  await expect.element(line("About Beth")).toBeVisible();
  p.nav().beside(`record-deal-${pilot}` as Place);
  const peek = page.getByRole("complementary", { name: "Halden, pilot" });
  await expect.element(peek).toBeVisible();
  const step = peek.getByRole("textbox", { name: "Add the next step" });
  await expect.element(step).toBeVisible();
  await press("t");
  await expect.element(step).toHaveFocus();
  await peek.getByRole("button", { name: "Finish Send the contract" }).click();
  await expect.element(step).toHaveAttribute("placeholder", "What comes next?");
  await expect.element(step).toHaveFocus();
  await expect.element(peek.getByRole("link", { name: "Beth Ashby" })).not.toBeInTheDocument();
});

it("asks without the cursor where the page below finished the step", async () => {
  const p = await open(`record-company-${halden}`, [contract]);
  await expect.element(line("Send the contract")).toBeVisible();
  p.nav().beside(`record-deal-${pilot}` as Place);
  const peek = page.getByRole("complementary", { name: "Halden, pilot" });
  const step = peek.getByRole("textbox", { name: "Add the next step" });
  await expect.element(step).toBeVisible();
  await page.getByRole("button", { name: "Finish Send the contract" }).first().click();
  await expect.element(step).toHaveAttribute("placeholder", "What comes next?");
  await expect.element(step).not.toHaveFocus();
});

it("shows a Viewer the tasks and nothing to change, and leaves out what is empty", async () => {
  const p = await open(`record-deal-${pilot}`, [contract], { canEdit: false });
  await expect.element(line("Send the contract")).toBeVisible();
  await expect.element(button(/^(Finish|Task$|Delete)/)).not.toBeInTheDocument();
  await expect.element(adding).not.toBeInTheDocument();
  (line("Send the contract").element() as HTMLElement).focus();
  await press("dt");
  await expect.element(line("Send the contract")).toBeVisible();
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  p.go(`record-deal-${second}`);
  await expect.element(page.getByRole("region", { name: "Recent activity" })).toBeVisible();
  await expect.element(page.getByRole("region", { name: "Next steps" })).not.toBeInTheDocument();
  await tab(/^Tasks/).click();
  await expect.element(text("No tasks yet")).toBeVisible();
});

it("shows the tasks of a record in the trash, and changes none of them", async () => {
  const others = allRecords().map((one) =>
    one.id === pilot ? { ...one, trashed_at: "2026-01-06T10:00:00Z" } : one,
  );
  await open(`record-deal-${pilot}`, [contract], { others });
  await expect.element(line("Send the contract")).toBeVisible();
  await expect.element(button(/^(Finish|Task$)/)).not.toBeInTheDocument();
  await tab(/^Tasks/).click();
  await expect.element(text("1 open")).toBeVisible();
  await expect.element(adding).not.toBeInTheDocument();
});

it("draws and reads only a few of very many", async () => {
  const many = Array.from({ length: 2000 }, (_, at) =>
    task(`t${String(at).padStart(4, "0")}`, `Task ${String(at)}`, [at % 2 ? beth : pilot]),
  );
  const p = await open(`record-company-${halden}`, many);
  await expect.element(button("All 2,000 tasks")).toBeVisible();
  expect(p.asked.filter((one) => one === "list")).toHaveLength(1);
  expect(p.asked).not.toContain("ids");
  await button("All 2,000 tasks").click();
  await expect.element(text("2,000 open")).toBeVisible();
  expect(lines().length).toBeLessThan(100);
  await press("t");
  await expect.element(addingTask).toHaveFocus();
  await expect.element(line("Task 1999")).toBeVisible();
});

it("keeps what somebody types in a task that a colleague deletes", async () => {
  const p = await open(`record-deal-${pilot}`, [contract, task("other", "Another", [pilot])]);
  await button("Send the contract").click();
  const field = page.getByRole("textbox", { name: "Task", exact: true });
  await field.fill("Send the contract to Beth");
  // The pointer is not about to press there any more.
  await tab(/^Overview/).hover();
  const lists = () => p.asked.filter((one) => one === "list").length;
  const before = lists();
  p.other("contract", { trashed_at: "2026-01-06T10:00:00Z" });
  p.news();
  await expect.poll(lists).toBeGreaterThan(before);
  await new Promise((go) => setTimeout(go, 100));
  // It waits as long as the cursor is in it.
  await expect.element(field).toHaveFocus();
  await press("{Enter}");
  await expect.element(page.getByRole("list", { name: "Not saved" })).toBeVisible();
  await expect.element(text("Send the contract to Beth")).toBeVisible();
});

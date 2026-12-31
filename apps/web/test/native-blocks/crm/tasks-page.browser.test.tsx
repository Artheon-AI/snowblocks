import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { TasksPage } from "@/features/native-blocks/crm/tasks/tasks-page";
import { addDays, today } from "@/lib/days";
import type { RecordData } from "@/sync/records/types";
import "@/styles/globals.css";
import { tasksOn, type Task } from "../../records/tasks";
import { InCrm, type Opened } from "./in-crm";

const day = (by: number) => addDays(today(), by);
const halden = { kind: "company", id: "halden", version: 1, name: "Halden" } as RecordData;
const mine = (id: string, title: string, more: Partial<Task> = {}): Task => ({
  ...{ id, title, owner: "nora" },
  ...more,
});
const some = [
  mine("contract", "Send the contract", { due: day(-3), about: [halden] }),
  mine("call", "Call Beth", { due: day(0) }),
  mine("demo", "Prepare the demo", { due: day(0) }),
  mine("train", "Book the train", { due: day(9) }),
  mine("prices", "Tidy up the prices"),
  { id: "port", title: "Write to the port", owner: "felix", due: day(-1) },
  { id: "free", title: "Nobody has this one", due: day(0) },
  mine("badges", "Order the badges", { due: day(-2), finished_at: "2026-01-05T10:00:00Z" }),
];

async function open({
  tasks = some,
  canEdit = true,
  isBeside = false,
  hold = false,
}: { tasks?: Task[]; canEdit?: boolean; isBeside?: boolean; hold?: boolean } = {}) {
  await page.viewport(1100, 800);
  const p = tasksOn(today(), tasks, {
    others: [halden],
    people: [{ account_id: "felix", name: "Félix", username: "felix", left: true }],
  });
  const opened: Opened[] = [];
  if (hold) p.hold();
  await render(
    <InCrm {...{ records: p.records, canEdit, opened }} place="crm-tasks">
      <div tabIndex={-1} data-holds="" className="flex h-175 flex-col">
        <TasksPage isBeside={isBeside} />
      </div>
    </InCrm>,
  );
  return { ...p, opened };
}
const line = (name: string) => page.getByRole("listitem", { name, exact: true });
const button = (name: string) => page.getByRole("button", { name, exact: true });
const group = (name: string) => page.getByRole("region", { name, exact: true });
/** Every group with its lines, in their order. */
const shown = () =>
  Object.fromEntries(
    [...document.querySelectorAll("section")].map((part) => [
      part.getAttribute("aria-label"),
      [...part.querySelectorAll("[data-task]")].map((one) => one.getAttribute("data-task")),
    ]),
  );
const own = {
  Overdue: ["contract"],
  Today: ["call", "demo"],
  Upcoming: ["train"],
  "No date": ["prices"],
  Done: [],
};

it("shows your tasks by their day, and those of everyone when asked", async () => {
  const p = await open();
  await expect.element(line("Call Beth")).toBeVisible();
  expect(shown()).toEqual(own);
  // One request has every group, and the other one only counts what is done.
  expect(p.asked).toEqual(["list", "count"]);
  await button("Show done").click();
  await expect.element(line("Order the badges")).toBeVisible();
  await page.getByText("Everyone’s").click();
  await expect.element(line("Write to the port")).toBeVisible();
  expect(shown()).toMatchObject({ Overdue: ["contract", "port"], Today: ["call", "demo", "free"] });
  await expect.element(line("Write to the port").getByTitle("Félix (left)")).toBeVisible();
  await expect.element(line("Nobody has this one").getByTitle("Nobody")).toBeVisible();
});

it("finishes a task at once, says so and takes it back", async () => {
  const p = await open();
  await expect.element(line("Call Beth")).toBeVisible();
  p.hold();
  await button("Finish Call Beth").click();
  await expect.element(line("Call Beth")).not.toBeInTheDocument();
  // The keyboard goes on with the one that took its place.
  await expect.element(line("Prepare the demo")).toHaveFocus();
  p.release();
  await expect.element(page.getByText("Done: Call Beth")).toBeVisible();
  await expect.element(group("Done")).toHaveTextContent("Show done2");
  await button("Undo").click();
  await expect.element(page.getByText("Undone: finished a task")).toBeVisible();
  await expect.element(line("Call Beth")).toBeVisible();
  expect(shown()).toEqual(own);
  await line("Book the train").hover();
  await button("Delete Book the train").click();
  await expect.element(page.getByText("Book the train is deleted")).toBeVisible();
  await expect.element(group("Upcoming")).not.toBeInTheDocument();
});

it("brings a line back that the server refused, and says so of an answer that is lost", async () => {
  const p = await open();
  await expect.element(line("Call Beth")).toBeVisible();
  p.refuse("forbidden");
  await button("Finish Call Beth").click();
  await expect.element(page.getByText("You can no longer change records.")).toBeVisible();
  await expect.element(line("Call Beth")).toBeVisible();
  p.refuse();
  p.deaf(true);
  await button("Finish Prepare the demo").click();
  await expect
    .element(page.getByText("Could not confirm that Prepare the demo is done"))
    .toBeVisible();
  p.deaf(false);
  await button("Try again").click();
  await expect.element(page.getByText("Done: Prepare the demo")).toBeVisible();
  expect(shown()).toMatchObject({ Today: ["call"] });
});

it("goes from line to line with the keys, ticks a stretch and opens the record", async () => {
  const p = await open();
  await expect.element(line("Call Beth")).toBeVisible();
  await userEvent.keyboard("j");
  await expect.element(line("Send the contract")).toHaveFocus();
  await userEvent.keyboard("x{ArrowDown}j{Shift>}x{/Shift}");
  await expect.element(line("Prepare the demo")).toHaveFocus();
  await expect
    .element(page.getByRole("toolbar", { name: "Selected tasks" }))
    .toHaveTextContent("3 selected");
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("toolbar")).not.toBeInTheDocument();
  // This one is about nothing.
  await userEvent.keyboard("{Enter} ");
  expect(p.opened).toEqual([]);
  await userEvent.keyboard("kk {Enter}");
  expect(p.opened).toEqual([
    { place: "record-company-halden", isBeside: true },
    { place: "record-company-halden" },
  ]);
  // No key finishes a task.
  await userEvent.keyboard("d");
  expect(p.all.get("contract")).not.toHaveProperty("finished_at");
});

it("moves nothing under a pointer that is about to press, and catches up once it rests", async () => {
  const p = await open();
  await expect.element(line("Call Beth")).toBeVisible();
  await line("Prepare the demo").hover();
  p.other("call", { finished_at: "2026-01-06T10:00:00Z" });
  p.add(mine("new", "From Félix", { due: day(-9) }));
  p.news();
  // The answer is here, and waits.
  await expect.poll(() => p.asked.filter((one) => one === "list").length).toBe(2);
  await new Promise((go) => setTimeout(go, 200));
  expect(shown()).toEqual(own);
  await expect.element(line("From Félix")).toBeVisible();
  expect(shown()).toMatchObject({ Overdue: ["new", "contract"], Today: ["demo"] });
});

it("shows a Viewer everything and nothing to press in vain", async () => {
  await open({ canEdit: false });
  await expect.element(line("Call Beth")).toBeVisible();
  await line("Send the contract").hover();
  const names = [...document.querySelectorAll("section button, section input")];
  expect(names.map((one) => one.textContent)).toEqual(["Show done"]);
  await expect.element(page.getByRole("link", { name: "Halden" })).toBeVisible();
  await userEvent.keyboard("jx");
  await expect.element(page.getByRole("toolbar")).not.toBeInTheDocument();
});

it("draws only the lines in sight of a long list, and gets to its end", async () => {
  const many = Array.from({ length: 2000 }, (_, at) =>
    mine(`t${String(at).padStart(4, "0")}`, `Task ${String(at)}`, { due: day(1 + at) }),
  );
  await open({ tasks: many });
  await expect.element(line("Task 0")).toBeVisible();
  await expect.element(page.getByRole("heading", { name: "Upcoming 2,000" })).toBeVisible();
  expect(document.querySelectorAll("[data-task]").length).toBeLessThan(80);
  const box = document.querySelector('[data-keeps="tasks"]')!;
  await expect.poll(() => box.scrollHeight).toBeGreaterThan(79_000);
  box.scrollTop = box.scrollHeight;
  await expect.element(line("Task 1999")).toBeVisible();
  expect(document.querySelectorAll("[data-task]").length).toBeLessThan(80);
});

it("says that there is nothing to do, also over what is done", async () => {
  await open({ tasks: some.slice(-1) });
  await expect.element(page.getByText(/^Nothing to do. Type a task above/)).toBeVisible();
  await expect.element(button("Show done")).toBeVisible();
});

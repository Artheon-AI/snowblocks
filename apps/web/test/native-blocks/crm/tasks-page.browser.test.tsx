import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { TasksPage } from "@/features/native-blocks/crm/tasks/tasks-page";
import { addDays, today } from "@/lib/days";
import type { RecordData } from "@/sync/records/types";
import "@/styles/globals.css";
import { tasksOn, type Task } from "../../records/tasks";
import { alone, InCrm, type Opened } from "./in-crm";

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
  members = [],
}: {
  tasks?: Task[];
  canEdit?: boolean;
  isBeside?: boolean;
  hold?: boolean;
  members?: object[];
} = {}) {
  await page.viewport(1100, 800);
  const p = tasksOn(today(), tasks, {
    others: [halden],
    people: [{ account_id: "felix", name: "Félix", username: "felix", left: true }],
  });
  const opened: Opened[] = [];
  if (hold) p.hold();
  await render(
    <InCrm {...{ records: p.records, canEdit, opened, members }} place="crm-tasks">
      <div tabIndex={-1} data-holds="" className="flex h-175 flex-col">
        <TasksPage {...alone} isBeside={isBeside} />
      </div>
    </InCrm>,
  );
  return { ...p, opened };
}
const line = (name: string) => page.getByRole("listitem", { name, exact: true });
const button = (name: string) => page.getByRole("button", { name, exact: true });
const group = (name: string) => page.getByRole("region", { name, exact: true });
const bar = page.getByRole("toolbar", { name: "Selected tasks" });
const count = bar.getByRole("status").first();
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
  await expect
    .element(line("Write to the port").getByTitle("Assign, now Félix (left)"))
    .toBeVisible();
  await expect.element(line("Nobody has this one").getByTitle("Assign, now Nobody")).toBeVisible();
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

it("finishes one task with a double click, and not the one that moves under the pointer", async () => {
  const p = await open();
  await button("Finish Call Beth").dblClick();
  await expect.element(line("Call Beth")).not.toBeInTheDocument();
  await expect.element(line("Prepare the demo")).toBeVisible();
  await expect.poll(() => p.all.get("call")!.finished_at).toBeDefined();
  expect(p.all.get("demo")!.finished_at).toBeUndefined();
  // Somebody who looks first finishes that one as well.
  await new Promise((done) => setTimeout(done, 750));
  await button("Finish Prepare the demo").click();
  await expect.element(line("Prepare the demo")).not.toBeInTheDocument();
});

/** A press on the round box of a task, as a mouse or a finger does it. */
function press(title: string, pointerType: "mouse" | "touch" = "mouse") {
  const box = button(`Finish ${title}`).element();
  const { x, y, width, height } = box.getBoundingClientRect();
  const at = { clientX: x + width / 2, clientY: y + height / 2 };
  box.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType, ...at }));
  // One browser calls the click of a finger that of a mouse.
  const click = { bubbles: true, detail: 1, pointerType: "mouse", ...at };
  box.dispatchEvent(new PointerEvent("click", click));
}
const rest = (ms: number) => new Promise((done) => setTimeout(done, ms));

it("finishes nothing that moved under the pointer, whatever the browser calls the press", async () => {
  const p = await open();
  await expect.element(line("Call Beth")).toBeVisible();
  const isOpen = (id: string) => p.all.get(id)!.finished_at === undefined;
  press("Call Beth");
  await expect.element(line("Call Beth")).not.toBeInTheDocument();
  press("Prepare the demo");
  // What stands above did not move, so that was meant.
  press("Send the contract");
  await expect.element(line("Send the contract")).not.toBeInTheDocument();
  expect([isOpen("call"), isOpen("demo"), isOpen("contract")]).toEqual([false, true, false]);
  // Nobody has to wait long for the next one.
  await rest(550);
  press("Prepare the demo");
  await expect.poll(() => isOpen("demo")).toBe(false);
});

it("gives a finger longer to see what moved, and counts from when it did", async () => {
  const day0 = { due: day(0) };
  const tasks = ["One", "Two", "Three", "Four"].map((title) => mine(title, title, day0));
  const p = await open({ tasks });
  await expect.element(line("Four")).toBeVisible();
  const isOpen = (id: string) => p.all.get(id)!.finished_at === undefined;
  press("One", "touch");
  await expect.element(line("One")).not.toBeInTheDocument();
  await rest(600);
  press("Two", "touch");
  expect(isOpen("Two")).toBe(true);
  // The list can move long after the press, here because somebody else finished one.
  await rest(900);
  p.other("Two", { finished_at: "2026-01-05T10:00:00Z" });
  p.news();
  await expect.element(line("Two")).not.toBeInTheDocument();
  await rest(300);
  press("Three");
  expect(isOpen("Three")).toBe(true);
  await rest(550);
  press("Three");
  await expect.poll(() => isOpen("Three")).toBe(false);
});

it("finishes none of several pressed where they stood before, until somebody looks", async () => {
  const titles = ["One", "Two", "Three", "Four", "Five"];
  const p = await open({ tasks: titles.map((title) => mine(title, title, { due: day(0) })) });
  await expect.element(line("Five")).toBeVisible();
  const done = () => titles.filter((id) => p.all.get(id)!.finished_at !== undefined);
  press("One", "touch");
  await expect.element(line("One")).not.toBeInTheDocument();
  // Where the third one stood, and then where the fourth one did.
  await rest(500);
  press("Four", "touch");
  await rest(500);
  press("Five", "touch");
  expect(done()).toEqual(["One"]);
  await rest(750);
  press("Five", "touch");
  await expect.poll(done).toEqual(["One", "Five"]);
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
  await expect.element(count).toHaveTextContent("3 selected");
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
  await userEvent.keyboard("d");
  await expect.element(page.getByText("Done: Send the contract")).toBeVisible();
  // The keyboard is with the next line, and one that is done stays done.
  await expect.element(line("Call Beth")).toHaveFocus();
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

const tick = (name: string) => page.getByRole("checkbox", { name: `Select ${name}`, exact: true });

it("changes the ticked tasks as one change each, and says how many that were", async () => {
  const p = await open();
  await button("Show done").click();
  await tick("Call Beth").click();
  await tick("Prepare the demo").click();
  await tick("Order the badges").click();
  await bar.getByRole("button", { name: "Done" }).click();
  // The one that was done before keeps its day, and is not counted.
  await expect.element(page.getByText("2 tasks done", { exact: true })).toBeVisible();
  await expect.element(bar).not.toBeInTheDocument();
  expect(p.all.get("badges")!.finished_at).toBe("2026-01-05T10:00:00Z");
  await button("Undo").click();
  await expect.element(page.getByText("Undone: finished 2 tasks")).toBeVisible();
  await expect.element(group("Today").getByRole("listitem").first()).toBeVisible();
  await tick("Call Beth").click();
  await bar.getByRole("button", { name: "Postpone" }).click();
  // Several get a day, and none loses it.
  await expect.element(button("No date")).not.toBeInTheDocument();
  await page.getByRole("dialog").getByRole("button", { name: "Tomorrow" }).click();
  await expect.element(page.getByText("One task moved to Tomorrow")).toBeVisible();
  expect(p.all.get("call")!.due).toBe(day(1));
  await tick("Send the contract").click();
  await tick("Book the train").click();
  // Also in a wide window a message covers no button of the bar, which is at the foot of the page.
  await page.viewport(1400, 700);
  const messages = page.getByRole("region", { name: "Notifications" }).element();
  const top = bar.element().getBoundingClientRect().top;
  expect(messages.getBoundingClientRect().bottom).toBeLessThan(top);
  await bar.getByRole("button", { name: "Delete" }).click();
  await expect.element(page.getByText("2 tasks deleted")).toBeVisible();
  expect(p.all.get("contract")!.trashed_at).toBeDefined();
  expect(p.asked.filter((one) => ["done", "change", "trash"].includes(one))).toEqual([
    "done",
    "change",
    "trash",
  ]);
});

it("gives a task only to those who can edit, and still shows the Viewer who has one", async () => {
  const person = (id: string, name: string, role: string) => ({
    ...{ account_id: id, name, username: id, role },
  });
  const p = await open({
    tasks: [mine("call", "Call Beth"), { id: "chart", title: "Draw the chart", owner: "mia" }],
    members: [
      person("nora", "Nora Berg", "admin"),
      person("felix", "Félix Moreau", "editor"),
      person("mia", "Mia Lind", "viewer"),
    ],
  });
  const names = ["Félix Moreau", "Mia Lind", "Nora Berg"];
  /** Whom the open list has. The picture of each says a letter as well. */
  const offered = () =>
    [...document.querySelectorAll('[role="option"]')].map((one) =>
      names.find((name) => one.textContent.includes(name)),
    );
  await page.getByText("Everyone’s").click();
  await line("Call Beth").getByRole("button", { name: "Assign" }).click();
  await expect.poll(offered).toEqual(["Félix Moreau", "Nora Berg"]);
  await userEvent.keyboard("{Escape}");
  await expect.poll(offered).toEqual([]);
  await line("Draw the chart").getByTitle("Assign, now Mia Lind").click();
  await expect.poll(offered).toEqual(names);
  await userEvent.keyboard("{Escape}");
  await expect.poll(offered).toEqual([]);
  await tick("Call Beth").click();
  await bar.getByRole("button", { name: "Assign" }).click();
  await expect.poll(offered).toEqual(["Félix Moreau", "Nora Berg"]);
  // He became a Viewer a moment ago.
  p.refuse("only_reads");
  await page.getByRole("option", { name: "Félix Moreau" }).click();
  const why = /A Viewer cannot be given this\. Choose somebody who can edit\./;
  await expect.element(page.getByText(why)).toBeVisible();
  p.refuse();
  await bar.getByRole("button", { name: "Assign" }).click();
  await page.getByRole("option", { name: "Félix Moreau" }).click();
  await expect.poll(() => p.all.get("call")!.owner).toBe("felix");
});

it("counts no ticked task that a colleague finishes or gives away, and ticks again what was refused", async () => {
  const p = await open();
  await page.getByText("Everyone’s").click();
  await button("Show done").click();
  for (const name of ["Call Beth", "Prepare the demo", "Book the train"]) await tick(name).click();
  await expect.element(count).toHaveTextContent("3 selected");
  p.other("call", { finished_at: "2026-01-06T10:00:00Z", finished_by: "felix" });
  p.other("train", { owner: "felix" });
  p.news();
  await expect.element(count).toHaveTextContent("1 selected");
  await expect.element(tick("Prepare the demo")).toBeChecked();
  await expect.element(tick("Call Beth")).not.toBeChecked();
  p.refuse("missing");
  await bar.getByRole("button", { name: "Done" }).click();
  await expect
    .element(page.getByText("Nothing was finished. One of them is not there any more."))
    .toBeVisible();
  await expect.element(tick("Prepare the demo")).toBeChecked();
});

it("says at which number it stops, and takes a stretch over lines that nobody read yet", async () => {
  const many = Array.from({ length: 1200 }, (_, at) =>
    mine(`t${String(at).padStart(4, "0")}`, `Task ${String(at)}`, { due: day(1 + at) }),
  );
  await open({ tasks: [...many, some.at(-1)!] });
  await expect.element(line("Task 0")).toBeVisible();
  await button("Show done").click();
  const box = document.querySelector('[data-keeps="tasks"]')!;
  box.scrollTop = 0;
  await tick("Task 0").click();
  await expect.poll(() => box.scrollHeight).toBeGreaterThan(47_000);
  box.scrollTop = box.scrollHeight;
  await expect.element(line("Order the badges")).toBeInViewport();
  await tick("Order the badges").click({ modifiers: ["Shift"] });
  await expect.element(count).toHaveTextContent("1,201 selected");
  await expect.element(page.getByText("Up to 500 can be changed at once")).toBeVisible();
  await expect
    .element(bar.getByRole("button", { name: "Done" }))
    .toHaveAttribute("aria-disabled", "true");
});

it("has boxes on a phone only once somebody selects several", async () => {
  await open();
  await page.viewport(390, 844);
  await expect.element(line("Call Beth")).toBeVisible();
  await expect.element(tick("Call Beth")).not.toBeInTheDocument();
  await button("Select several").click();
  await expect.element(button("Select several")).toHaveAttribute("aria-pressed", "true");
  await tick("Call Beth").click();
  await expect.element(bar.getByRole("button", { name: "Postpone" })).toBeVisible();
  await button("Select several").click();
  await expect.element(bar).not.toBeInTheDocument();
});

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { TasksPage } from "@/features/native-blocks/crm/tasks/tasks-page";
import { PickDay } from "@/features/records/pick-day";
import { handsHere } from "@/lib/hands";
import "@/styles/globals.css";
import { tasksOn, type Task } from "../../records/tasks";
import { alone, InCrm } from "./in-crm";

/** An evening in Prague before the night in which the clocks go forward. */
const evening = Date.parse("2027-03-27T21:30:00Z");
const morning = Date.parse("2027-03-28T05:30:00Z");
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: evening }));
afterEach(() => void vi.useRealTimers());

const zone = "Europe/Prague";
const mine = (id: string, title: string, due: string): Task => ({ id, title, owner: "nora", due });
const some = [
  mine("contract", "Send the contract", "2027-03-20"),
  mine("call", "Call Beth", "2027-03-27"),
  mine("demo", "Prepare the demo", "2027-03-28"),
  mine("train", "Book the train", "2027-04-20"),
];
const before = { Overdue: ["contract"], Today: ["call"], Upcoming: ["demo", "train"] };
const after = { Overdue: ["contract", "call"], Today: ["demo"], Upcoming: ["train"] };
const shown = () =>
  Object.fromEntries(
    [...document.querySelectorAll("section")]
      .map((part) => [
        part.getAttribute("aria-label"),
        [...part.querySelectorAll("[data-task]")].map((one) => one.getAttribute("data-task")),
      ])
      .filter(([name]) => name !== "Done"),
  );
const says = (id: string) => document.querySelector(`[data-task="${id}"]`)?.textContent;
const line = (name: string) => page.getByRole("listitem", { name, exact: true });

async function open() {
  await page.viewport(1100, 800);
  const p = tasksOn("2027-03-27", some, { hands: handsHere() });
  await render(
    <InCrm records={p.records} place="crm-tasks" zone={zone}>
      <div tabIndex={-1} data-holds="" className="flex h-175 flex-col">
        <TasksPage {...alone} />
      </div>
    </InCrm>,
  );
  await expect.element(line("Call Beth")).toBeVisible();
  expect(shown()).toEqual(before);
  p.dayIs("2027-03-28");
  return p;
}
/** The machine slept, and somebody opens it. */
function wake() {
  vi.setSystemTime(morning);
  window.dispatchEvent(new Event("focus"));
}

it("shows the tasks of the new day after a night, and the keyboard stays on its task", async () => {
  const p = await open();
  await userEvent.keyboard("jj");
  await expect.element(line("Call Beth")).toHaveFocus();
  wake();
  await expect.poll(shown).toEqual(after);
  await expect.poll(() => says("call")).toContain("Yesterday");
  await expect.poll(() => says("demo")).toContain("Today");
  await expect.element(line("Call Beth")).toHaveFocus();
  await expect.poll(() => p.asked).toEqual(["list", "count", "list"]);
});

it("moves no task at midnight under a pointer that is about to press", async () => {
  await open();
  await line("Call Beth").hover();
  vi.setSystemTime(Date.parse("2027-03-27T23:00:01Z"));
  window.dispatchEvent(new Event("focus"));
  // The words are right already, and the lines stand still.
  await expect.poll(() => says("call")).toContain("Yesterday");
  expect(shown()).toEqual(before);
  // Then the pointer rests.
  await expect.poll(shown).toEqual(after);
});

it("reads a day as it was meant when somebody typed it, also after midnight", async () => {
  const p = tasksOn("2027-03-27", []);
  const picked: string[] = [];
  const pick = (day: string) => void picked.push(day);
  await render(
    <InCrm records={p.records} place="crm-tasks" zone={zone}>
      <PickDay label="Due" value="" pick={pick} />
    </InCrm>,
  );
  const typing = page.getByRole("textbox", { name: "Due" });
  await typing.fill("tomorrow");
  wake();
  await userEvent.keyboard("{Enter}");
  await page.getByRole("button", { name: "Tomorrow" }).click();
  expect(picked).toEqual(["2027-03-28", "2027-03-29"]);
});

it("keeps the day that somebody typed for a task, also when they press Enter after midnight", async () => {
  const p = await open();
  await page.getByRole("textbox", { name: "Add a task" }).click();
  await userEvent.keyboard("Tidy up, tomorrow");
  await page.getByRole("button", { name: "Call Beth", exact: true }).click();
  await userEvent.keyboard("Call Bo, tomorrow");
  wake();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => p.all.get("call")).toMatchObject({ title: "Call Bo", due: "2027-03-28" });
  await page.getByRole("textbox", { name: "Add a task" }).click();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => p.adds[0]?.all[0]!.add).toEqual({ title: "Tidy up", due: "2027-03-28" });
});

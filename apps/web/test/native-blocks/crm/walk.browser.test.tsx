import { useState } from "react";
import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { TasksPage } from "@/features/native-blocks/crm/tasks/tasks-page";
import { addDays, today } from "@/lib/days";
import type { RecordData } from "@/sync/records/types";
import "@/styles/globals.css";
import { tasksOn, type Task } from "../../records/tasks";
import { companyFields, fields } from "./deals-around";
import { alone, InCrm } from "./in-crm";

const day = (by: number) => addDays(today(), by);
const record = (kind: string, id: string, name: string) =>
  ({ kind, id, version: 1, name }) as RecordData;
const [halden, granite, harbour] = [
  record("company", "halden", "Halden"),
  record("deal", "granite", "Granite, pilot"),
  record("deal", "harbour", "Harbour, second site"),
];
const mine = (id: string, title: string, more: Partial<Task> = {}): Task => ({
  ...{ id, title, owner: "nora", due: day(0) },
  ...more,
});
const some = [
  mine("contract", "Send the contract", { due: day(-2), about: [granite] }),
  mine("call", "Call Beth", { due: day(-1), about: [halden] }),
  mine("demo", "Prepare the demo", { about: [harbour] }),
  mine("terms", "Read the terms"),
  mine("train", "Book the train", { due: day(9) }),
];
const felix = { account_id: "felix", name: "Félix", username: "felix", left: true };
const byFelix = { finished_at: "2026-01-06T10:00:00Z", finished_by: "felix" };

/** The page of all tasks, with a button that leads elsewhere and back. */
function Around() {
  const [isHere, setHere] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setHere(!isHere)}>
        Elsewhere
      </button>
      <div tabIndex={-1} data-holds="" className="flex h-175 flex-col">
        {isHere && <TasksPage {...alone} />}
      </div>
    </>
  );
}
async function begin({
  tasks = some,
  wide = 1100,
  members = [],
  ofEveryone = false,
}: { tasks?: Task[]; wide?: number; members?: object[]; ofEveryone?: boolean } = {}) {
  await page.viewport(wide, 800);
  const p = tasksOn(today(), tasks, {
    others: [halden, granite, harbour],
    people: [felix],
    fields: { deal: fields, company: companyFields },
  });
  await render(
    <InCrm {...{ records: p.records, members }} place="crm-tasks">
      <Around />
    </InCrm>,
  );
  if (ofEveryone) await page.getByText("Everyone’s").click();
  await page.getByRole("button", { name: /^Go through/ }).click();
  await expect.element(title).toHaveValue("Send the contract");
  return p;
}
const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
const title = page.getByRole("textbox", { name: "Task", exact: true });
const step = page.getByRole("textbox", { name: "Next step" });
const text = (says: string) => page.getByText(says, { exact: true });
const press = (keys: string) => userEvent.keyboard(keys);

it("goes through a day with the keys alone", async () => {
  const p = await begin();
  await expect.element(text("1 of 4")).toBeVisible();
  await expect.element(button("Previous task")).toHaveAttribute("aria-disabled", "true");
  await expect.element(page.getByRole("heading", { name: /Granite, pilot/ })).toBeVisible();
  await press("d");
  // Its deal has nothing left to do, so that is asked before the next one.
  await expect.element(step).toHaveFocus();
  await expect.element(text("Done: Send the contract")).toBeVisible();
  await press("Send proposal, Friday{Enter}");
  await expect.element(title).toHaveValue("Call Beth");
  expect(p.adds.at(-1)!.all[0]!.add).toMatchObject({
    ...{ title: "Send proposal", owner: "nora" },
    about: [{ kind: "deal", id: "granite" }],
  });
  await press("d");
  // Nobody asks for the next step of a company.
  await expect.element(title).toHaveValue("Prepare the demo");
  await press("k");
  await expect.element(button("Done and next")).toBeVisible();
  await press("d");
  await expect.element(title).toHaveValue("Prepare the demo");
  await press("j");
  await expect.element(text("Not linked to a record yet.")).toBeVisible();
  await button("Tomorrow").click();
  await expect.element(text("Read the terms moved to Tomorrow")).toBeVisible();
  await expect.element(page.getByRole("heading", { name: "All done" })).toBeVisible();
  await expect.element(text("2 done, 1 moved to later, 1 still open")).toBeVisible();
  await button("Back to open tasks").click();
  await expect.element(title).toHaveValue("Prepare the demo");
  await press("{Escape}");
  p.news();
  await expect.element(button("Go through it")).toBeVisible();
});

it("gives what comes after the task of a Viewer to whoever goes through them", async () => {
  const p = await begin({
    tasks: [mine("contract", "Send the contract", { owner: "mia", about: [granite] })],
    members: [
      { account_id: "nora", name: "Nora Berg", username: "nora", role: "admin" },
      { account_id: "mia", name: "Mia Lind", username: "mia", role: "viewer" },
    ],
    ofEveryone: true,
  });
  await press("d");
  await expect.element(step).toHaveFocus();
  await press("Send proposal{Enter}");
  await expect.poll(() => p.adds.at(-1)?.all[0]!.add["owner"]).toBe("nora");
});

it("brings a finished task back into the count, with its question, when that is undone", async () => {
  await begin();
  await press("d");
  await expect.element(step).toHaveFocus();
  // The cursor is in an empty line, so there is nothing else to take back.
  await press("{Control>}z{/Control}");
  await expect.element(step).not.toBeInTheDocument();
  await expect.element(button("Done")).toBeVisible();
  await expect.element(text("1 of 4")).toBeVisible();
  await press("jjjj");
  await expect.element(text("4 still open")).toBeVisible();
});

it("passes over what a colleague finished, deleted, moved or gave away, and says who it was", async () => {
  const p = await begin();
  p.other("call", byFelix);
  p.other("demo", { trashed_at: "2026-01-06T10:00:00Z" }, felix);
  p.news();
  await expect.element(page.getByRole("listitem").getByText("Deleted")).toBeVisible();
  await press("j");
  await expect.element(title).toHaveValue("Read the terms");
  await expect.element(text("Félix finished Call Beth")).toBeVisible();
  await expect.element(page.getByText("Félix deleted Prepare the demo")).toBeVisible();
  // They can look at it all the same, and nothing there finishes it again.
  await page.getByRole("button", { name: /^Call Beth/ }).click();
  await expect.element(text("Félix finished this task")).toBeVisible();
  await press("d");
  expect(p.all.get("call")!.finished_by).toBe("felix");
  await expect.element(title).toHaveValue("Read the terms");
  p.other("terms", { owner: "felix" }, felix);
  p.news();
  await expect.element(page.getByText("Félix took this task over")).toBeVisible();
  await press("j");
  await expect.element(text("1 done, 1 still open, 1 with somebody else, 1 deleted")).toBeVisible();
});

it("says who was first when two finish the same task in one moment", async () => {
  const p = await begin();
  p.other("contract", byFelix);
  await press("d");
  await expect.element(page.getByText("Félix finished Send the contract already")).toBeVisible();
  expect(p.all.get("contract")!.finished_by).toBe("felix");
  // The first one was asked for the next step.
  await expect.element(title).toHaveValue("Call Beth");
});

it("counts nothing as done that nobody knows to be saved, and says so at the end", async () => {
  const p = await begin();
  await press("j");
  p.deaf(true);
  await press("d");
  await expect.element(title).toHaveValue("Prepare the demo");
  await press("jj");
  await expect
    .element(page.getByRole("heading", { name: "Not everything is saved" }))
    .toBeVisible();
  await expect.element(text("3 still open, 1 not saved")).toBeVisible();
  const lost = page.getByRole("list", { name: "Not saved" });
  await expect.element(lost.getByText("Call Beth")).toBeVisible();
  await expect.element(lost.getByText("Could not confirm that this was saved.")).toBeVisible();
  p.deaf(false);
  await lost.getByRole("button", { name: "Try again" }).click();
  await expect.element(text("1 done, 3 still open")).toBeVisible();
});

it("saves a title that was typed over, without reading a day in it", async () => {
  const p = await begin();
  await title.fill("Send the contract tomorrow");
  await press("{Enter}");
  await expect.poll(() => p.all.get("contract")!.title).toBe("Send the contract tomorrow");
  expect(p.all.get("contract")!.due).toBe(day(-2));
  await title.fill("Something else");
  await press("{Escape}");
  await expect.element(title).toHaveValue("Send the contract tomorrow");
  await title.fill("");
  await press("{Enter}");
  await expect.element(title).toHaveValue("Send the contract tomorrow");
  // Whoever goes on while they type loses nothing.
  await title.fill("Send it");
  await button("Next task").click();
  await expect.poll(() => p.all.get("contract")!.title).toBe("Send it");
  expect(p.edits).toHaveLength(2);
});

it("keeps the words that somebody typed into a task while a colleague deleted it", async () => {
  const p = await begin();
  await title.fill("Send the contract and the price");
  p.other("contract", { trashed_at: "2026-01-06T10:00:00Z" }, felix);
  p.news();
  await expect.element(text("Félix deleted this task")).toBeVisible();
  await expect.element(text("Send the contract and the price")).toBeVisible();
  await expect.element(button("Discard")).toBeVisible();
});

it("asks for the next step also when the first answer was lost", async () => {
  const p = await begin();
  p.deaf(true);
  await press("d");
  await expect.element(text("Could not confirm that this was saved.")).toBeVisible();
  p.deaf(false);
  await button("Try again").first().click();
  await expect.element(step).toHaveFocus();
  await expect.element(text("1 of 4")).toBeVisible();
});

it("is where it was for whoever goes elsewhere and comes back", async () => {
  await begin();
  await press("jj");
  await expect.element(title).toHaveValue("Prepare the demo");
  await button("Elsewhere").click();
  await expect.element(title).not.toBeInTheDocument();
  await button("Elsewhere").click();
  await expect.element(title).toHaveValue("Prepare the demo");
  await expect.element(text("3 of 4")).toBeVisible();
  // Going back to all of them begins anew.
  await button("All tasks").click();
  await page.getByRole("button", { name: /^Go through/ }).click();
  await expect.element(text("1 of 4")).toBeVisible();
});

it("has no list on a phone, and its buttons above the record", async () => {
  await begin({ wide: 390 });
  await expect.element(button("Tomorrow")).toBeVisible();
  await expect.element(page.getByRole("heading", { name: /Granite, pilot/ })).toBeVisible();
  await expect
    .element(page.getByRole("list", { name: "Tasks to go through" }))
    .not.toBeInTheDocument();
  await expect.element(button(/^Take off/)).not.toBeInTheDocument();
});

import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { TasksPage } from "@/features/native-blocks/crm/tasks/tasks-page";
import { useUndoKey } from "@/features/records/use-keys";
import { useUndoLast } from "@/features/records/messages";
import { addDays, today } from "@/lib/days";
import type { RecordData } from "@/sync/records/types";
import "@/styles/globals.css";
import { tasksOn, type Task } from "../../records/tasks";
import { alone, InCrm } from "./in-crm";

const day = (by: number) => addDays(today(), by);
const record = (kind: string, id: string, name: string) =>
  ({ kind, id, version: 1, name }) as RecordData;
const others = [
  { ...record("company", "halden", "Halden"), open_deals: "100" } as RecordData,
  record("contact", "beth", "Beth Ashby"),
  record("deal", "pilot", "Halden, pilot"),
];
const people = ["nora", "felix"].map((id) => ({
  ...{ account_id: id, name: id, username: id },
  role: "editor",
}));
const contract: Task = {
  ...{ id: "contract", title: "Send the contract", owner: "nora", due: day(1) },
  about: [{ kind: "company", id: "halden" }],
};
const slides: Task = { id: "slides", title: "Prepare slides", owner: "nora" };

/** ⌘Z, as the page around it hears it. */
function Undoes() {
  useUndoKey(useUndoLast());
  return null;
}
async function open(tasks: Task[] = [contract, slides], canEdit = true) {
  await page.viewport(1100, 800);
  const p = tasksOn(today(), tasks, { others, people });
  await render(
    <InCrm {...{ records: p.records, canEdit }} members={people} place="crm-tasks">
      <div tabIndex={-1} data-holds="" className="flex h-175 flex-col">
        <TasksPage {...alone} />
        {canEdit && <Undoes />}
      </div>
    </InCrm>,
  );
  await expect.element(page.getByText("Yours")).toBeVisible();
  if (tasks.length) await expect.element(line(tasks[0]!.title)).toBeVisible();
  return p;
}
const line = (name: string) => page.getByRole("listitem", { name, exact: true });
const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
const adding = page.getByRole("textbox", { name: "Add a task" });
const editing = page.getByRole("textbox", { name: "Task", exact: true });
const picker = page.getByRole("combobox", { name: "Add a contact, company or deal" });
const press = (keys: string) => userEvent.keyboard(keys);
/** What was sent for each new one. */
const added = (p: Awaited<ReturnType<typeof open>>) =>
  p.adds.map(({ all }) => {
    const { title, due, about = [], owner } = all[0]!.add as unknown as Task;
    return [title, due, about.map(({ id }) => id).join(), owner];
  });

it("adds five in a row by the keys alone, each with its record and its day", async () => {
  const p = await open([]);
  await press("n");
  await expect.element(adding).toHaveFocus();
  // Nobody waits for the search or for the server.
  await press("Send proposal to Halden, tomorrow{Enter}Call Beth, today{Enter}");
  await press("Tidy up{Enter}{Enter}Halden pilot: next step{Enter}Write to Beth Ashby{Enter}");
  await expect.element(adding).toHaveValue("");
  await expect.element(adding).toHaveFocus();
  await expect.poll(() => p.adds.length).toBe(5);
  expect(added(p).toSorted(([a], [b]) => a!.localeCompare(b!))).toEqual([
    ["Call Beth", day(0), "beth", undefined],
    ["Halden pilot: next step", undefined, "pilot", undefined],
    ["Send proposal to Halden", day(1), "halden", undefined],
    ["Tidy up", undefined, "", undefined],
    ["Write to Beth Ashby", undefined, "beth", undefined],
  ]);
  await expect.element(page.getByText("Undo")).not.toBeInTheDocument();
});

it("shows what it understood, and what somebody chooses wins over the words", async () => {
  const p = await open([]);
  await adding.click();
  await expect.element(picker).not.toBeInTheDocument();
  await press("Ask Halden, tomorrow");
  await expect.element(button("Not about Halden")).toBeVisible();
  await expect.element(page.getByText("Tomorrow", { exact: true })).toBeVisible();
  // Taken off, the day stays in the words.
  await button("No date").click();
  await button("Not about Halden").click();
  await expect.element(adding).toHaveFocus();
  await expect.element(adding).toHaveValue("Ask Halden, tomorrow");
  await picker.click();
  await press("beth");
  await expect.element(page.getByRole("option", { name: /Beth Ashby/ })).toBeVisible();
  // A colleague changes her at this moment, and the page forgets her until it reads her again.
  p.add({ id: "theirs", title: "Another one", owner: "felix" });
  p.news();
  await press("{Enter}");
  await expect.element(button("Not about Beth Ashby")).toBeVisible();
  await expect.element(adding).toHaveFocus();
  await button("Add a date").click();
  await press("in 2 weeks{Enter}");
  await expect.element(adding).toHaveFocus();
  await press("{Enter}");
  await expect.poll(() => added(p)).toEqual([["Ask Halden", day(14), "beth", undefined]]);
  // The next one is read by its words again.
  await press("Ask Halden");
  await expect.element(button("Not about Halden")).toBeVisible();
  await press("{Escape}");
  await expect.element(adding).toHaveValue("");
  await expect.element(adding).not.toHaveFocus();
});

it("never guesses whom a task is about, and says so when nobody could look", async () => {
  const p = await open([]);
  p.mute(true);
  await adding.click();
  await press("Call Beth, today{Enter}Something else");
  const alert = page.getByRole("alert");
  await expect.element(alert).toMatchTextContent(/Call Beth Could not find out what it is about\./);
  expect(p.adds).toEqual([]);
  // It does not take the place of what they type now.
  await expect.element(alert.getByRole("button", { name: "Edit" })).not.toBeInTheDocument();
  p.mute(false);
  await alert.getByRole("button", { name: "Try again" }).click();
  await expect.element(alert).not.toBeInTheDocument();
  expect(added(p)).toEqual([["Call Beth", day(0), "beth", undefined]]);
  await expect.element(adding).toHaveValue("Something else");
});

it("adds one once whose answer was lost, and gives a refused one back to change", async () => {
  const p = await open([]);
  await adding.click();
  p.deaf(true);
  await press("tidy up{Enter}");
  const alert = page.getByRole("alert");
  await expect.element(alert).toMatchTextContent(/Could not confirm that this was saved\./);
  p.deaf(false);
  await button("Try again").click();
  await expect.element(alert).not.toBeInTheDocument();
  p.news();
  await expect.element(line("tidy up")).toBeVisible();
  expect(p.all.size).toBe(1);
  expect(new Set(p.adds.map(({ operation }) => operation)).size).toBe(1);
  const problem = { at: 0, kind: "task", field: "title", reason: "invalid" as const };
  p.refuseNew({ problem: "invalid", problems: [problem] });
  await adding.click();
  await press("too long, tomorrow{Enter}");
  await expect.element(alert).toMatchTextContent(/400 characters are the most/);
  p.refuseNew();
  await button("Edit").click();
  await expect.element(adding).toHaveValue("too long, tomorrow");
  await expect.element(adding).toHaveFocus();
});

it("leaves Enter to whoever composes a word", async () => {
  const p = await open([]);
  await adding.click();
  await press("Tidy up");
  const enter = { key: "Enter", bubbles: true, cancelable: true };
  adding.element().dispatchEvent(new KeyboardEvent("keydown", { ...enter, isComposing: true }));
  await expect.element(adding).toHaveValue("Tidy up");
  expect(p.adds).toEqual([]);
});

it("changes the title and the day of a line in one save, which one undo takes back", async () => {
  const p = await open();
  await button("Send the contract").click();
  await expect.element(editing).toHaveValue("Send the contract, Tomorrow");
  const { selectionStart, selectionEnd } = editing.element() as HTMLInputElement;
  expect([selectionStart, selectionEnd]).toEqual([0, 27]);
  await expect.element(page.getByRole("link", { name: "Halden" })).not.toBeInTheDocument();
  await press("{Enter}");
  await expect.element(button("Send the contract")).toHaveFocus();
  await press("{Enter}Something else{Escape}");
  await expect.element(button("Send the contract")).toHaveFocus();
  await press("{Enter}{Backspace}{Enter}");
  await expect.element(button("Send the contract")).toHaveFocus();
  expect(p.edits).toEqual([]);
  await press("{Enter}Send both, today{Enter}");
  await expect.element(line("Send both")).toMatchTextContent(/Today/);
  expect(p.edits).toHaveLength(1);
  await press("{Control>}z{/Control}");
  await expect.element(page.getByText("Undone: changed a task")).toBeVisible();
  p.news();
  await expect.element(line("Send the contract")).toMatchTextContent(/Tomorrow/);
  // Without its day it has none, and words that lean on a day stay as they are.
  await button("Prepare slides").click();
  await press("Prepare slides for Friday{Enter}");
  await expect.element(line("Prepare slides for Friday")).toBeVisible();
  await button("Send the contract").click();
  await press("Send the contract");
  await page.getByText("Yours").click();
  await expect.element(line("Send the contract")).toMatchTextContent(/No date/);
});

it("sends only what differs, so a colleague's new day stays", async () => {
  const p = await open();
  await button("Send the contract").click();
  await press("Send both contracts, tomorrow");
  p.other("contract", { due: day(5) });
  p.news();
  await expect.poll(() => p.asked.at(-1)).toBe("read");
  await press("{Enter}");
  await expect
    .poll(() => p.all.get("contract"))
    .toMatchObject({
      ...{ title: "Send both contracts", due: day(5) },
    });
  expect(p.edits.flatMap(({ edit }) => edit.map(({ field }) => field))).toEqual(["title"]);
});

it("asks whose words count when a colleague changed the same title", async () => {
  const p = await open();
  await button("Send the contract").click();
  await press("Send mine");
  p.other("contract", { title: "Send theirs" });
  await press("{Enter}");
  await expect.element(page.getByText(/changed (?:this )?to Send theirs/)).toBeVisible();
  await expect.element(button("Send mine")).toBeVisible();
  await button("Keep mine").click();
  await expect.poll(() => p.all.get("contract")!.title).toBe("Send mine");
});

it("keeps the words for a task that a colleague deleted meanwhile", async () => {
  const p = await open();
  await button("Send the contract").click();
  await press("Send mine, today");
  p.other("contract", { trashed_at: "2026-01-05T10:00:00Z" });
  await press("{Enter}");
  // It says so in its line, and still does once the line is gone.
  await expect.element(line("Send mine")).toMatchTextContent(/This is in the trash\./);
  p.news();
  const lost = page.getByRole("list", { name: "Not saved" });
  await expect.element(lost).toMatchTextContent(/Send mineThis is in the trash\./);
  await lost.getByRole("button", { name: "Discard" }).click();
  await expect.element(lost).not.toBeInTheDocument();
});

it("changes the day, the owner and the record of a line at a press", async () => {
  const p = await open();
  await button("Add a date").click();
  const typing = page.getByRole("textbox", { name: "Day", exact: true });
  await expect.element(typing).toHaveFocus();
  await expect.element(button("No date")).not.toBeInTheDocument();
  await press("nonsense{Enter}");
  await expect.element(typing).toHaveAttribute("aria-invalid", "true");
  expect(p.edits).toEqual([]);
  await typing.fill("tomorrow");
  await press("{Enter}");
  await expect.element(line("Prepare slides")).toMatchTextContent(/Tomorrow/);
  await line("Prepare slides").getByRole("button", { name: /^Due / }).click();
  await button("No date").click();
  await expect.element(line("Prepare slides")).toMatchTextContent(/No date/);
  await line("Prepare slides").hover();
  await line("Prepare slides").getByRole("combobox").click();
  await press("beth");
  await expect.element(page.getByRole("option", { name: /Beth Ashby/ })).toBeVisible();
  await press("{Enter}");
  await expect.element(line("Prepare slides").getByText("Beth Ashby")).toBeVisible();
  await expect.element(button("Prepare slides")).toHaveFocus();
  // A line has one record, and no way to take it off.
  await expect.element(line("Prepare slides").getByRole("combobox")).not.toBeInTheDocument();
  await line("Prepare slides").getByRole("button", { name: "Assign" }).click();
  await expect.element(page.getByRole("option", { name: "nora", selected: true })).toBeVisible();
  await page.getByRole("option", { name: "felix" }).click();
  await expect.poll(() => p.all.get("slides")!.owner).toBe("felix");
  p.news();
  await expect.element(line("Prepare slides")).not.toBeInTheDocument();
});

it("says whom a task cannot be given to, when they became a Viewer meanwhile", async () => {
  const p = await open();
  p.refuse("only_reads");
  await line("Prepare slides").getByRole("button", { name: "Assign" }).click();
  await page.getByRole("option", { name: "felix" }).click();
  const why = "A Viewer cannot be given this. Choose somebody who can edit.";
  await expect.element(page.getByText(why)).toBeVisible();
  expect(p.all.get("slides")!.owner).toBe("nora");
  await button("Discard").click();
  await expect.element(page.getByText(why)).not.toBeInTheDocument();
  const problem = { at: 0, kind: "task", field: "owner", reason: "only_reads" };
  p.refuseNew({ problem: "only_reads", problems: [problem] } as never);
  await adding.click();
  await press("Call Beth{Enter}");
  await expect.element(page.getByRole("alert").getByText(why)).toBeVisible();
});

it("hears its keys after somebody chose whose tasks they see", async () => {
  await open();
  await page.getByText("Everyone’s").click();
  await press("n");
  await expect.element(adding).toHaveFocus();
  await press("{Escape}");
});
it("has no line and nothing to change for a Viewer", async () => {
  await open([contract], false);
  await page.getByText("Everyone’s").click();
  await press("nt");
  await expect.element(page.getByRole("textbox")).not.toBeInTheDocument();
  await expect.element(button("Send the contract")).not.toBeInTheDocument();
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
});

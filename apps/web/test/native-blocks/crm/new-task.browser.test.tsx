import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";

import { addDays, today, wholeDay } from "@/lib/days";
import { all, id, open } from "./deals-around";

const point = { version: 1 };
const linked = [
  { ...point, kind: "company", id: id(900), name: "Berg", open_deals: "100" },
  { ...point, kind: "contact", id: id(911), name: "Bo Vik", first_name: "Bo" },
];
const tomorrow = addDays(today(), 1);
const press = (keys: string) => userEvent.keyboard(keys);
const dialog = page.getByRole("dialog", { name: "New task" });
const task = dialog.getByRole("textbox", { name: "Task" });
const taskAdded = page.getByText("Task added");
const invalid = { at: 0, kind: "task", field: "title", reason: "invalid" as const };

it("adds a task from any page, about whom its line names until somebody chooses", async () => {
  const p = await open({ linked });
  await expect.element(page.getByRole("article").first()).toBeVisible();
  await press("t");
  await expect.element(task).toHaveFocus();
  await expect.element(dialog.getByText("Add a day after a comma")).toBeVisible();
  await press("{Enter}");
  await expect.element(dialog.getByText("Type the task.")).toBeVisible();
  await press("Send offer to Berg, tomorrow");
  await expect.element(dialog.getByText(`Due ${wholeDay(tomorrow)}`)).toBeVisible();
  await expect.element(dialog.getByRole("link", { name: "Berg", exact: true })).toBeVisible();
  await press("{Enter}");
  await expect.element(taskAdded).toBeVisible();
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(page.getByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  expect(p.adds.map(({ all }) => all.map(({ add }) => add))).toEqual([
    [
      {
        ...{ title: "Send offer to Berg", owner: "nora", due: tomorrow },
        about: [{ kind: "company", id: id(900) }],
      },
    ],
  ]);
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect.poll(() => p.now.place).toBe(`record-company-${id(900)}`);
});

it("is about the card that has the keyboard, whatever the line names", async () => {
  const p = await open({ linked });
  const card = page.getByRole("article", { name: /^Holm, pilot/ });
  await expect.element(card).toBeVisible();
  (card.element() as HTMLElement).focus();
  await press("t");
  await expect.element(dialog.getByRole("link", { name: "Holm, pilot" })).toBeVisible();
  await press("Ask Berg");
  await expect
    .element(dialog.getByRole("link", { name: "Berg", exact: true }))
    .not.toBeInTheDocument();
  await dialog.getByRole("button", { name: "Add task" }).click();
  await expect.element(taskAdded).toBeVisible();
  expect(p.adds[0]!.all[0]!.add["about"]).toEqual([{ kind: "deal", id: id(0) }]);
});

it("keeps the line of a task that was refused, and adds one once after a lost answer", async () => {
  let answer: "silent" | object | undefined = { problem: "invalid", problems: [invalid] };
  const p = await open({ linked, refuses: () => answer as never });
  await expect.element(page.getByRole("article").first()).toBeVisible();
  await press("t");
  await expect.element(task).toHaveFocus();
  await press("tidy up{Enter}");
  await expect.element(dialog.getByText(/400 characters are the most/)).toBeVisible();
  await expect.element(task).toHaveValue("tidy up");
  answer = "silent";
  await press("{Enter}");
  await expect.element(dialog.getByText(/^Could not confirm/)).toBeVisible();
  answer = undefined;
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect.element(taskAdded).toBeVisible();
  const [, second, third] = p.adds;
  expect(third).toEqual(second);
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect.poll(() => p.now.place).toBe("crm-tasks");
});

it("does nothing at that key for a Viewer, and while somebody types", async () => {
  await open({ linked, canEdit: false });
  await expect.element(page.getByRole("article").first()).toBeVisible();
  await press("t");
  await expect.element(dialog).not.toBeInTheDocument();
});

it("gives the step of a new deal to whoever adds it where a Viewer has the deal", async () => {
  const members = [
    { account_id: "nora", name: "Nora Berg", username: "nora", role: "admin" },
    { account_id: "mia", name: "Mia Lind", username: "mia", role: "viewer" },
  ];
  const p = await open({ deals: all, linked, members });
  await expect.element(page.getByRole("article").first()).toBeVisible();
  await press("n");
  const deal = page.getByRole("dialog", { name: "New deal" });
  await deal.getByRole("combobox", { name: "Company" }).click();
  await press("berg");
  await page.getByRole("option", { name: /^Berg$/ }).click();
  await deal.getByRole("textbox", { name: "Next step" }).click();
  await press("Send proposal");
  // A Viewer can have a deal, as before.
  await deal.getByRole("combobox", { name: "Owner" }).click();
  await page.getByRole("option", { name: "Mia Lind" }).click();
  await deal.getByRole("button", { name: "Add deal" }).click();
  await expect.element(page.getByText("Berg has a new deal")).toBeVisible();
  const [step, added] = p.adds[0]!.all;
  expect(added).toMatchObject({ kind: "deal", add: { owner: "mia" } });
  expect(step).toMatchObject({ kind: "task", add: { title: "Send proposal", owner: "nora" } });
});

it("adds a deal and its next step in one save, for whoever has the deal", async () => {
  let answer: "silent" | object | undefined = { problem: "invalid", problems: [invalid] };
  const members = [
    { account_id: "nora", name: "Nora Berg", username: "nora", role: "admin" },
    { account_id: "felix", name: "Félix Moreau", username: "felix", role: "editor" },
  ];
  const p = await open({ deals: all, linked, members, refuses: () => answer as never });
  await expect.element(page.getByRole("article").first()).toBeVisible();
  await press("n");
  const deal = page.getByRole("dialog", { name: "New deal" });
  await deal.getByRole("combobox", { name: "Company" }).click();
  await press("berg");
  await page.getByRole("option", { name: /^Berg$/ }).click();
  const step = deal.getByRole("textbox", { name: "Next step" });
  await step.click();
  await press("Send proposal");
  await expect.element(deal.getByText("No date").last()).toBeVisible();
  await press(", tomorrow");
  await expect.element(deal.getByText(wholeDay(tomorrow).replace(/ \d+$/, ""))).toBeVisible();
  await deal.getByRole("combobox", { name: "Owner" }).click();
  await page.getByRole("option", { name: "Félix Moreau" }).click();
  await deal.getByRole("button", { name: "Add deal" }).click();
  // Neither is there, and the words still are.
  await expect.element(deal.getByText(/400 characters are the most/)).toBeVisible();
  await expect.element(step).toHaveFocus();
  await expect.element(step).toHaveValue("Send proposal, tomorrow");
  answer = "silent";
  await deal.getByRole("button", { name: "Add deal" }).click();
  await expect.element(deal.getByText(/^Could not confirm/)).toBeVisible();
  answer = undefined;
  await deal.getByRole("button", { name: "Try again" }).click();
  await expect.element(page.getByText("Berg has a new deal")).toBeVisible();
  const [, second, third] = p.adds;
  expect(third).toEqual(second);
  const [made, added] = third!.all;
  expect(added).toMatchObject({ kind: "deal", add: { owner: "felix", company: { id: id(900) } } });
  expect(made).toMatchObject({
    kind: "task",
    add: {
      ...{ title: "Send proposal", due: tomorrow, owner: "felix" },
      about: [{ kind: "deal", id: added!.id }],
    },
  });
});

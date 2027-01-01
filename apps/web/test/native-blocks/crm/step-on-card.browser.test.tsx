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
const [halden, pilot, second] = [1, 2, 3].map(uuid) as [string, string, string];
const deal = { stage: "new", owner: "felix", company: { id: halden } };
const allRecords = () => [
  record("company", 1, "Halden"),
  record("deal", 2, "Pilot", deal),
  record("deal", 3, "Second", deal),
  record("deal", 4, "First year", { ...deal, stage: "won", closed: "2026-01-02" }),
  record("deal", 5, "Resting", { ...deal, stage: "talks", paused_until: day(9) }),
];
const task = (id: string, title: string, deals: string[], more: Partial<Task> = {}): Task => ({
  ...{ id, title, owner: "nora", due: day(0) },
  about: deals.map((id) => ({ kind: "deal", id })),
  ...more,
});
const members = [
  { account_id: "nora", name: "Nora Berg", username: "nora", role: "admin" },
  { account_id: "felix", name: "Félix Moreau", username: "felix", role: "editor" },
  { account_id: "mia", name: "Mia Lind", username: "mia", role: "viewer" },
];
const parts = partsOfRecord.filter(({ name }) => name === "Tasks");

async function open(tasks: Task[], { canEdit = true, others = allRecords(), wide = 1300 } = {}) {
  await page.viewport(wide, 750);
  const p = tasksOn(today(), tasks, { others, fields: { deal: fields, company: companyFields } });
  const seen: Seen = {};
  await render(
    <StrictMode>
      <OneTab
        {...{ records: p.records, canEdit, members, seen }}
        place={"crm-deals" as Place}
        more={parts}
        width={Math.min(wide, 1200)}
      />
    </StrictMode>,
  );
  await expect.element(card("Pilot")).toBeVisible();
  return { ...p, seen, titles: () => [...p.all.values()].map(({ title }) => title) };
}
const card = (name: string) => page.getByRole("article", { name: new RegExp(`^${name}, `) });
const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
const line = (name: string) => page.getByRole("textbox", { name: `Next step for ${name}` });
const asked = (name: string) => page.getByRole("textbox", { name: `What comes next for ${name}` });
const none = (name: string) =>
  card(name).getByRole("button", { name: "No next step", exact: true });
const press = (keys: string) => userEvent.keyboard(keys);
const contract = task("contract", "Send the contract", [pilot]);

it("finishes the last step on a card, asks what comes next and takes the answer for its owner", async () => {
  const p = await open([contract]);
  await button("Finish Send the contract").click();
  await expect.element(asked("Pilot")).toHaveFocus();
  await expect.element(asked("Pilot")).toHaveAttribute("placeholder", "What comes next?");
  await press("Call Beth, tomorrow");
  await expect.element(card("Pilot").getByText("No date")).not.toBeInTheDocument();
  await press("{Enter}");
  await expect.element(card("Pilot").getByText("Call Beth")).toBeVisible();
  await expect.element(card("Pilot").getByText("No next step")).not.toBeInTheDocument();
  await expect.element(card("Pilot")).toHaveFocus();
  expect(p.adds.map(({ all }) => all[0]!.add)).toEqual([
    { title: "Call Beth", due: day(1), owner: "felix", about: [{ kind: "deal", id: pilot }] },
  ]);
  await expect.element(button("Finish Call Beth")).toBeVisible();
  // The page of the deal has nothing to ask any more.
  expect(p.seen.place).toBe("crm-deals");
});

it("gives the next step of a deal of a Viewer to whoever adds it", async () => {
  const others = allRecords().map((one) => (one.id === pilot ? { ...one, owner: "mia" } : one));
  const p = await open([], { others });
  await none("Pilot").click();
  await press("Call Beth{Enter}");
  await expect.element(card("Pilot").getByText("Call Beth")).toBeVisible();
  expect(p.adds[0]!.all[0]!.add).toMatchObject({ title: "Call Beth", owner: "nora" });
});

it("leaves the question to the page of the deal where nobody answers it", async () => {
  await open([contract]);
  await button("Finish Send the contract").click();
  await expect.element(asked("Pilot")).toHaveFocus();
  await press("{Escape}");
  await expect.element(none("Pilot")).toBeVisible();
  await expect.element(card("Pilot")).toHaveFocus();
  await press("{Enter}");
  await expect
    .element(page.getByRole("textbox", { name: "Add the next step" }))
    .toHaveAttribute("placeholder", "What comes next?");
});

it("shows the next one of several without a question, and a quick second press finishes nothing", async () => {
  const p = await open([contract, task("call", "Call Beth", [pilot], { due: day(3) })]);
  await button("Finish Send the contract").dblClick();
  await expect.element(button("Finish Call Beth")).toBeVisible();
  await expect.element(asked("Pilot")).not.toBeInTheDocument();
  expect(p.asked.filter((one) => one === "done")).toHaveLength(1);
  expect(p.all.get("call")!.finished_at).toBeUndefined();
});

it("changes the words and the day of a step, and drops them with Escape", async () => {
  const p = await open([contract]);
  await button("Send the contract").click();
  await expect.element(line("Pilot")).toHaveValue("Send the contract, Today");
  await userEvent.fill(line("Pilot"), "Send the terms, tomorrow");
  await press("{Escape}");
  await expect.element(button("Send the contract")).toBeVisible();
  expect(p.edits).toEqual([]);
  await button("Send the contract").click();
  await userEvent.fill(line("Pilot"), "Send the terms, Today");
  await press("{Enter}");
  await expect.element(button("Send the terms")).toBeVisible();
  await expect.element(card("Pilot")).toHaveFocus();
  await expect
    .poll(() => p.edits)
    .toEqual([
      {
        id: "contract",
        edit: [{ field: "title", saw: "Send the contract", want: "Send the terms" }],
      },
    ]);
  // Emptied, it stays as it was.
  await button("Send the terms").click();
  await userEvent.fill(line("Pilot"), "");
  await press("{Enter}");
  await expect.element(button("Send the terms")).toBeVisible();
  expect(p.edits).toHaveLength(1);
});

it("saves what was typed when somebody presses another card, and that press counts", async () => {
  const p = await open([contract, task("call", "Call Beth", [second])]);
  await button("Send the contract").click();
  await userEvent.fill(line("Pilot"), "Send the terms");
  await button("Call Beth").click();
  await expect.element(line("Second")).toHaveFocus();
  await expect.element(line("Pilot")).not.toBeInTheDocument();
  await expect.poll(() => p.all.get("contract")!.title).toBe("Send the terms");
  // Nothing of it went into the other one.
  expect(p.all.get("call")!.title).toBe("Call Beth");
  await userEvent.fill(line("Second"), "Call Ruben");
  await card("Pilot").click({ position: { x: 100, y: 14 } });
  await expect.poll(() => p.seen.place).toBe(`record-deal-${pilot}`);
  await expect.poll(() => p.all.get("call")!.title).toBe("Call Ruben");
});

it("keeps the words in the task in which they were typed, whatever a colleague does", async () => {
  const p = await open([contract, task("call", "Call Beth", [pilot], { due: day(3) })]);
  await button("Send the contract").click();
  await userEvent.fill(line("Pilot"), "Send the terms, Today");
  p.other("contract", { finished_at: new Date().toISOString(), finished_by: "felix" });
  p.news();
  await expect.element(line("Pilot")).toHaveValue("Send the terms, Today");
  await expect.element(line("Pilot")).toHaveFocus();
  await press("{Enter}");
  await expect.element(button("Call Beth")).toBeVisible();
  await expect.poll(() => p.all.get("contract")!.title).toBe("Send the terms");
  expect(p.all.get("call")!.title).toBe("Call Beth");
});

it("stops asking when a colleague says the next step, and keeps what is typed", async () => {
  const p = await open([contract]);
  await button("Finish Send the contract").click();
  await expect.element(asked("Pilot")).toHaveFocus();
  p.add(task("theirs", "Theirs", [pilot]));
  p.news();
  await expect.element(button("Theirs")).toBeVisible();
  await expect.element(asked("Pilot")).not.toBeInTheDocument();
  await button("Finish Theirs").click();
  await expect.element(asked("Pilot")).toHaveFocus();
  await press("Mine");
  p.add(task("again", "Theirs again", [pilot]));
  p.news();
  await expect.poll(() => p.asked.filter((one) => one === "read").length).toBeGreaterThan(1);
  await expect.element(page.getByRole("textbox", { name: /for Pilot$/ })).toHaveValue("Mine");
  await press("{Enter}");
  await expect.poll(p.titles).toContain("Mine");
  expect(p.all.get("again")!.title).toBe("Theirs again");
});

it("says why a step was not added, on its card, and gives the words back", async () => {
  const p = await open([]);
  p.refuseNew({ problem: "forbidden", problems: [] } as never);
  await none("Pilot").click();
  await press("Call Beth{Enter}");
  await expect.element(card("Pilot").getByRole("alert")).toBeVisible();
  await expect.element(none("Pilot")).toBeVisible();
  p.refuseNew();
  await card("Pilot").getByRole("button", { name: "Edit" }).click();
  await expect.element(line("Pilot")).toHaveValue("Call Beth");
  await press("{Enter}");
  await expect.element(button("Finish Call Beth")).toBeVisible();
  await expect.element(card("Pilot").getByRole("alert")).not.toBeInTheDocument();
});

it("shows nothing of a step that was not added, once somebody drops it", async () => {
  const p = await open([]);
  p.refuseNew({ problem: "forbidden", problems: [] } as never);
  await none("Pilot").click();
  await press("Call Beth{Enter}");
  await card("Pilot").getByRole("button", { name: "Leave out Call Beth" }).click();
  await expect.element(card("Pilot").getByRole("alert")).not.toBeInTheDocument();
  await expect.element(none("Pilot")).toBeVisible();
  await expect.element(card("Pilot").getByText("Call Beth")).not.toBeInTheDocument();
});

it("opens the line from the menu, also where the cards do not show the field", async () => {
  await open([contract]);
  await button("What a card shows").click();
  const options = page.getByRole("option");
  await expect
    .poll(() =>
      options
        .elements()
        .slice(0, 2)
        .map((one) => one.textContent.replace(/\W+$/, "")),
    )
    .toEqual(["Value", "Next step"]);
  await page.getByRole("option", { name: "Next step" }).click();
  await press("{Escape}");
  await expect.element(card("Pilot").getByText("Send the contract")).not.toBeInTheDocument();
  await button("More for Pilot").click();
  await page.getByRole("menuitem", { name: "Change the next step" }).click();
  await expect.element(line("Pilot")).toHaveFocus();
  await expect.element(line("Pilot")).toHaveValue("Send the contract, Today");
  await press("{Escape}");
  await expect.element(card("Pilot")).toHaveFocus();
  await button("More for Second").click();
  await page.getByRole("menuitem", { name: "Add the next step" }).click();
  await expect.element(line("Second")).toHaveFocus();
  await press("{Escape}");
  await button("More for Resting").click();
  await expect.element(page.getByRole("menuitem", { name: "Resume" })).toBeVisible();
  expect(page.getByRole("menuitem", { name: /next step/ }).elements()).toEqual([]);
});

it("shows a Viewer the steps and offers nothing to change", async () => {
  await open([contract], { canEdit: false });
  await expect.element(card("Pilot").getByText("Send the contract")).toBeVisible();
  await expect.element(card("Second").getByText("No next step")).toBeVisible();
  await expect.element(card("Resting").getByText(/^Paused until/)).toBeVisible();
  expect(page.getByRole("button", { name: /Finish|No next step|Send the/ }).elements()).toEqual([]);
  await card("Pilot").getByText("Send the contract").click();
  await expect
    .element(page.getByRole("textbox", { name: "Add the next step" }))
    .not.toBeInTheDocument();
});

it("keeps the card in its place while somebody types, also when its deal moves away", async () => {
  const p = await open([contract]);
  await button("Send the contract").click();
  await userEvent.fill(line("Pilot"), "Send the terms, Today");
  p.otherRecord(pilot, { stage: "talks" });
  p.other("contract", { due: day(5) });
  p.news();
  await expect.poll(() => p.asked.filter((one) => one === "board").length).toBeGreaterThan(1);
  await expect.element(line("Pilot")).toHaveValue("Send the terms, Today");
  await expect.element(line("Pilot")).toHaveFocus();
  const column = (name: string) => page.getByRole("region", { name });
  await expect.element(column("New").getByRole("article", { name: /^Pilot/ })).toBeVisible();
  await press("{Enter}");
  await expect.element(column("Talks").getByRole("article", { name: /^Pilot/ })).toBeVisible();
  // They changed only the words, and the day of the colleague stays.
  await expect.poll(() => p.all.get("contract")!.title).toBe("Send the terms");
  expect(p.all.get("contract")!.due).toBe(day(5));
});

it("takes the finish back from the empty line that asks, and asks nothing any more", async () => {
  await open([contract]);
  await button("Finish Send the contract").click();
  await expect.element(asked("Pilot")).toHaveFocus();
  await press("{Control>}z{/Control}");
  await expect.element(button("Send the contract")).toBeVisible();
  await expect.element(asked("Pilot")).not.toBeInTheDocument();
  await expect.element(card("Pilot")).toHaveFocus();
});

it("shows a task about two deals on both cards, and changes it for both", async () => {
  await open([task("both", "Compare the terms", [pilot, second])]);
  await card("Second").getByRole("button", { name: "Compare the terms", exact: true }).click();
  await userEvent.fill(line("Second"), "Compare the prices, tomorrow");
  await press("{Enter}");
  await expect.element(card("Pilot").getByText("Compare the prices")).toBeVisible();
  await expect.element(card("Pilot").getByText("Tomorrow")).toBeVisible();
  await card("Pilot")
    .getByRole("button", { name: /^Finish/ })
    .click();
  // Only the card on which somebody finished it asks.
  await expect.element(asked("Pilot")).toHaveFocus();
  await expect.element(none("Second")).toBeVisible();
  expect(asked("Second").query()).toBeNull();
});

it("says on the board what of a step is not saved, with the words that somebody typed", async () => {
  const p = await open([contract]);
  p.refuse("changed");
  await button("Send the contract").click();
  await userEvent.fill(line("Pilot"), "Send the terms, tomorrow");
  p.other("contract", { title: "Send the offer" });
  await press("{Enter}");
  const bar = page.getByRole("region", { name: "Not saved" });
  await expect.poll(() => bar.element().textContent).toContain("Send the terms, Tomorrow");
  // The card keeps them too, with a mark.
  await expect.element(button("Send the terms")).toBeVisible();
  await expect.element(card("Pilot").getByText("Not saved")).toBeInTheDocument();
  expect(p.all.get("contract")!.title).toBe("Send the offer");
});

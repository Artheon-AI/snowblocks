import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { kinds } from "@/features/native-blocks/crm/kinds";
import { PipelineSettings } from "@/features/native-blocks/crm/settings/pipeline";
import { changed } from "@/sync/records/options";
import { createRecords } from "@/sync/records/records";
import type { Field, Option, OptionChange, OptionRefused, Requests } from "@/sync/records/types";
import "@/styles/globals.css";
import { InCrm } from "./in-crm";

const option = (id: string, name: string, more: Partial<Option> = {}): Option => ({
  ...{ id, name, colour: "blue" },
  ...more,
});
const choice = (field: string, options: Option[]) =>
  ({
    ...{ field, name: field, needed: false, made: false, operators: [] },
    ...{ type: "choice", options },
  }) as Field;

/** The settings of a pipeline with three open stages, over a server that does what it is told. */
async function open({ canEdit = true, stages = ["New", "Talks", "Offer"] } = {}) {
  let revision = 1;
  let lists: Record<string, Option[]> = {
    stage: [
      ...stages.map((name) => option(name, name, { numbers: { chance: 10, most_days: 7 } })),
      option("won", "Won", { means: "won" }),
      option("lost", "Lost", { means: "lost" }),
    ],
    lost_because: [option("price", "Price"), option("timing", "Timing")],
  };
  const asked: OptionChange[] = [];
  let answers: ((change: OptionChange) => OptionRefused | { records: number } | undefined)[] = [];
  let held: Promise<void> | undefined;
  const point = () => ({ revision, mark: `at ${String(revision)}` });
  const apply = (change: OptionChange) => {
    lists = { ...lists, [change.list]: changed(lists[change.list]!, change) };
    revision++;
  };
  const nothing = () => Promise.resolve(undefined);
  const requests = new Proxy(
    {
      trashedFields: () => Promise.resolve([]),
      countedFields: () => Promise.resolve({ records: 0, filled: {} }),
      fields: () =>
        Promise.resolve(Object.entries(lists).map(([field, options]) => choice(field, options))),
      async option(_: string, change: OptionChange) {
        asked.push(change);
        await held;
        const answer = answers.shift()?.(change);
        if (answer && "problem" in answer) return answer;
        apply(change);
        return { records: 0, ...answer, ...point() };
      },
    } as Partial<Requests>,
    { get: (own, name) => own[name as keyof Requests] ?? nothing },
  ) as Requests;
  const records = createRecords(kinds, requests, { restored: () => {}, unsaved: () => {} });
  await records.learn("deal");
  await page.viewport(900, 800);
  await render(
    <InCrm {...{ records, canEdit }}>
      <div role="dialog" aria-label="Settings">
        <PipelineSettings locked={!canEdit} />
      </div>
    </InCrm>,
  );
  const names = () =>
    page
      .getByRole("list", { name: "Stages" })
      .getByRole("textbox", { name: "Name of the stage" })
      .elements()
      .map((one) => (one as HTMLInputElement).value);
  return {
    ...{ asked, names },
    name: (at: number) => page.getByRole("textbox", { name: "Name of the stage" }).nth(at),
    /** What the server says to the next changes. */
    says: (...next: typeof answers) => void (answers = next),
    hold() {
      let go = () => {};
      held = new Promise((done) => (go = done));
      return () => ((held = undefined), go());
    },
    /**
     * Somebody else changes a stage, and the page hears of it. It has read no record, as when
     * somebody opens the settings from another place.
     */
    async other(change: OptionChange) {
      apply(change);
      records.hear(records.point(), undefined);
      await Promise.resolve();
    },
  };
}
const button = (name: string) => page.getByRole("button", { name, exact: true });
const message = () => page.getByRole("region", { name: /notif/i });

it("saves a field when somebody leaves it, and an emptied name comes back", async () => {
  const p = await open();
  await userEvent.fill(p.name(1), "Demo");
  expect(p.asked).toEqual([]);
  await userEvent.keyboard("{Tab}");
  await expect.poll(() => p.asked).toHaveLength(1);
  expect(p.asked[0]).toMatchObject({ id: "Talks", edit: { name: "Demo" }, saw: { name: "Talks" } });
  await userEvent.fill(p.name(0), "");
  await userEvent.keyboard("{Enter}");
  await expect.element(p.name(0)).toHaveValue("New");
  const chance = page.getByLabelText("Chance in New");
  await userEvent.fill(chance, "150");
  await userEvent.keyboard("{Enter}");
  await expect.element(chance).toHaveValue("100");
  await userEvent.fill(page.getByLabelText("Days in New at most"), "");
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => p.asked.at(-1)).toMatchObject({ edit: { numbers: { most_days: null } } });
  expect(p.asked).toHaveLength(3);
});

it("keeps what somebody types while others change the same, and lets them choose", async () => {
  const p = await open();
  await userEvent.fill(p.name(1), "Mine");
  await p.other({ list: "stage", id: "Talks", edit: { name: "Theirs" }, saw: {} });
  await expect.element(page.getByLabelText("Chance in Theirs")).toBeVisible();
  await expect.element(p.name(1)).toHaveValue("Mine");
  p.says(() => ({ problem: "option_changed", by: "Félix Moreau", agent: null }));
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByText("Félix Moreau changed this to Theirs")).toBeVisible();
  expect(p.asked[0]).toMatchObject({ saw: { name: "Talks" } });
  await expect.element(p.name(1)).toHaveValue("Mine");
  await button("Keep mine").click();
  await expect.poll(() => p.asked.at(-1)).toMatchObject({ saw: { name: "Theirs" } });
  await expect.poll(p.names).toEqual(["New", "Mine", "Offer"]);
});

it("asks where the deals of a stage go, and removes it once", async () => {
  const p = await open();
  p.says(
    () => ({ problem: "option_used", records: 2, trashed: 0, to: "New" }) as OptionRefused,
    () => ({ records: 2 }),
  );
  await button("Remove Talks").click();
  const asks = page.getByRole("alertdialog", { name: "Remove Talks?" });
  await expect.element(asks.getByText("2 deals have it now.")).toBeVisible();
  await expect.element(asks.getByRole("combobox")).toBeVisible();
  const go = p.hold();
  await asks.getByRole("button", { name: "Remove" }).click();
  await expect.element(asks.getByRole("button", { name: "Removing…" })).toBeDisabled();
  await userEvent.keyboard("{Escape}");
  await expect.element(asks).toBeVisible();
  go();
  await expect
    .poll(() => message().element().textContent)
    .toMatch(/Talks is removed.*2 deals moved to New/);
  expect(p.asked.map((one) => "remove" in one && one.remove)).toEqual([{}, { to: "New" }]);
  await expect.poll(p.names).toEqual(["New", "Offer"]);
  // The keyboard goes on at the line that stands there now.
  await expect.element(button("Remove Offer")).toHaveFocus();
});

it("puts a stage elsewhere with the arrow keys, and says where it is", async () => {
  const p = await open();
  const grip = page.getByRole("button", { name: /^Move New/ });
  await expect.element(grip).toBeVisible();
  (grip.element() as HTMLElement).focus();
  await userEvent.keyboard("{ArrowDown}");
  await expect.poll(p.names).toEqual(["Talks", "New", "Offer"]);
  expect(p.asked[0]).toMatchObject({ id: "New", edit: { place: { below: "Talks" } } });
  await expect.element(page.getByText("New is 2 of 3")).toBeInTheDocument();
  await expect.element(grip).toHaveFocus();
});

it("adds a stage at the end with its name marked, and leaves its chance to the server", async () => {
  const p = await open({ stages: ["New", "New stage"] });
  await button("Add a stage").click();
  await expect.element(p.name(2)).toHaveFocus();
  const field = p.name(2).element() as HTMLInputElement;
  expect(field.value.slice(field.selectionStart!, field.selectionEnd!)).toBe("New stage 2");
  expect((p.asked[0] as { add?: object }).add).toEqual({
    ...{ name: "New stage 2", colour: "violet", place: { below: "New stage" } },
  });
});

it("says at the line why a name was not saved", async () => {
  const p = await open();
  p.says(() => ({ problem: "option_name_taken" }));
  await userEvent.fill(p.name(1), "New");
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByText("There is a stage called New already.")).toBeVisible();
  await expect.element(p.name(1)).toHaveValue("New");
  await button("Discard").click();
  await expect.element(p.name(1)).toHaveValue("Talks");
});

it("keeps the last open stage", async () => {
  await open({ stages: ["New"] });
  await expect.element(button("Remove New")).toBeDisabled();
  await expect.element(button("Remove Price")).toBeEnabled();
});
it("is locked for whoever cannot change it", async () => {
  await open({ canEdit: false });
  await expect.element(page.getByText(/^Only the Owner and Admins/)).toBeVisible();
  const all = page.getByRole("dialog", { name: "Settings" }).element();
  const free = [...all.querySelectorAll("input, button")].filter(
    (one) => !one.matches(":disabled"),
  );
  expect(free).toEqual([]);
});

import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { kinds } from "@/features/native-blocks/crm/kinds";
import { FieldsSettings } from "@/features/native-blocks/crm/settings/fields";
import { PipelineSettings } from "@/features/native-blocks/crm/settings/pipeline";
import { StatusSettings } from "@/features/native-blocks/crm/settings/statuses";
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
async function open({
  canEdit = true,
  stages = ["New", "Talks", "Offer"],
  uses = {} as Record<string, number>,
  shows = "pipeline" as "pipeline" | "statuses" | "fields",
  industries = ["Food", "Retail", "Freight"],
  /** The server still gives the records of "Partner" another status. */
  isBusy = false,
} = {}) {
  let revision = 1;
  let lists: Record<string, Option[]> = {
    stage: [
      ...stages.map((name) => option(name, name, { numbers: { chance: 10, most_days: 7 } })),
      option("won", "Won", { means: "won" }),
      option("lost", "Lost", { means: "lost" }),
    ],
    lost_because: [option("price", "Price"), option("timing", "Timing")],
    status: [
      option("prospect", "Prospect", { means: "prospect" }),
      option("client", "Client", { means: "customer" }),
      option("partner", "Partner", { colour: "orange", removing: isBusy }),
    ],
    industry: industries.map((name) => option(name, name)),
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
      list: () =>
        Promise.resolve({
          ...{ ...point(), count: 0, records: [], linked: [], people: [], depends_on: ["deal"] },
          groups: Object.entries(uses).map(([value, count]) => ({
            ...{ value, count, name: value, sums: {} },
          })),
        }),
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
  await Promise.all([records.learn("deal"), records.learn("company")]);
  await page.viewport(900, 800);
  await render(
    <InCrm {...{ records, canEdit }}>
      <div role="dialog" aria-label="Settings">
        {shows === "pipeline" && <PipelineSettings locked={!canEdit} />}
        {shows === "statuses" && <StatusSettings locked={!canEdit} />}
        {shows === "fields" && <FieldsSettings locked={!canEdit} />}
      </div>
    </InCrm>,
  );
  const names = () =>
    page
      .getByRole("list", { name: "Stages" })
      .getByRole("textbox", { name: /^Stage \d/ })
      .elements()
      .map((one) => (one as HTMLInputElement).value);
  return {
    ...{ asked, names },
    name: (at: number) =>
      page.getByRole("textbox", { name: `Stage ${String(at + 1)}`, exact: true }),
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
  await userEvent.keyboard("{Tab}");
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

it("goes on to a new line with Enter, which is saved once it has a name", async () => {
  const p = await open();
  await userEvent.click(p.name(0));
  await userEvent.keyboard("{Enter}");
  await expect.element(p.name(1)).toHaveFocus();
  await expect.element(p.name(1)).toHaveValue("");
  expect(p.asked).toEqual([]);
  await userEvent.keyboard("{Backspace}");
  await expect.element(p.name(0)).toHaveFocus();
  await expect.poll(p.names).toEqual(["New", "Talks", "Offer"]);

  await userEvent.keyboard("{Enter}Demo{Enter}");
  await expect.poll(() => p.asked).toHaveLength(1);
  expect((p.asked[0] as { add?: object }).add).toEqual({
    ...{ name: "Demo", colour: "green", place: { below: "New" } },
  });
  await expect.poll(p.names).toEqual(["New", "Demo", "", "Talks", "Offer"]);
  await expect.element(p.name(2)).toHaveFocus();
});

it("makes an option of each pasted line, and keeps the ones that cannot be", async () => {
  const p = await open({ stages: ["New"] });
  await button("Add a stage").click();
  const data = new DataTransfer();
  data.setData("text", "Demo\n new \nOffer\t\n");
  await expect.element(p.name(1)).toHaveFocus();
  p.name(1)
    .element()
    .dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true }));
  await expect.poll(p.names).toEqual(["New", "Demo", "new", "Offer"]);
  await expect.poll(() => p.asked).toHaveLength(2);
  expect(p.asked.map((one) => "add" in one && one.add)).toMatchObject([
    { name: "Demo", place: { below: "New" } },
    { name: "Offer", place: { below: p.asked[0]!.id } },
  ]);
  await expect.element(page.getByText("There is a stage called New already.")).toBeVisible();
  await button("Discard").click();
  await expect.poll(p.names).toEqual(["New", "Demo", "Offer"]);
});

it("keeps the line in which somebody types when another one removes its stage", async () => {
  const p = await open();
  await userEvent.fill(p.name(1), "Mine");
  await p.other({ list: "stage", id: "Talks", remove: {} });
  await expect.element(page.getByText("Somebody removed it meanwhile.")).toBeVisible();
  await expect.element(p.name(1)).toHaveValue("Mine");
  await userEvent.keyboard("{Tab}");
  expect(p.asked).toEqual([]);
  await button("Add it again").click();
  await expect.poll(() => p.asked).toHaveLength(1);
  expect(p.asked[0]).toMatchObject({
    add: { name: "Mine", place: { below: "New" }, numbers: { chance: 10 } },
  });
  await expect.poll(p.names).toEqual(["New", "Mine", "Offer"]);
});

it("says at the line why a name was not saved", async () => {
  const p = await open();
  await userEvent.fill(p.name(1), " néw ");
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByText("There is a stage called New already.")).toBeVisible();
  // Nobody is asked what is known here.
  expect(p.asked).toEqual([]);
  await button("Discard").click();
  await expect.element(p.name(1)).toHaveValue("Talks");
  p.says(() => ({ problem: "option_name_taken" }));
  await userEvent.fill(p.name(1), "Demo");
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByText("There is a stage called Demo already.")).toBeVisible();
  await expect.element(p.name(1)).toHaveValue("Demo");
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
  expect([...all.querySelectorAll("input, button")]).toEqual([]);
  await expect
    .element(page.getByRole("list", { name: "Stages" }))
    .toHaveTextContent("New10%7 daysTalks10%7 daysOffer10%7 daysWonLost");
});

it("keeps the status that a won deal gives, whatever it is called", async () => {
  const p = await open({ shows: "statuses", uses: { prospect: 1204 } });
  const list = page.getByRole("list", { name: "Company statuses" });
  await expect.element(list).toHaveTextContent("1,204");
  await expect.element(button("Colour of Partner: Orange")).toBeVisible();
  await button("Remove Client").click();
  await expect.element(page.getByText("This one stays")).toBeVisible();
  expect(p.asked).toEqual([]);
  await button("Remove Partner").click();
  await expect.poll(() => p.asked).toMatchObject([{ list: "status", id: "partner", remove: {} }]);
  await expect.element(button("Remove Partner")).not.toBeInTheDocument();
});

it("shows the statuses without a control to whoever cannot change them", async () => {
  await open({ shows: "statuses", canEdit: false, uses: { client: 14 } });
  const list = page.getByRole("list", { name: "Company statuses" });
  await expect.element(list).toHaveTextContent("ProspectClient14Partner");
  expect(list.element().querySelector("input, button")).toBeNull();
});

it("edits the industries at their line, and can leave the companies of one empty", async () => {
  const p = await open({ shows: "fields" });
  await button("More for industry").click();
  await page.getByRole("menuitem", { name: "Edit options" }).click();
  const first = page.getByRole("textbox", { name: "Industry 1" });
  await expect.element(first).toHaveFocus();
  p.says(
    () => ({ problem: "option_used", records: 12, trashed: 2, to: "Retail" }) as OptionRefused,
    () => ({ problem: "option_changed", by: "Jonas Vik" }) as OptionRefused,
    () => ({ records: 12 }),
  );
  await button("Remove Food").click();
  const asks = page.getByRole("alertdialog", { name: "Remove Food?" });
  await expect
    .element(asks.getByText("12 companies have it now, 2 of them in the trash."))
    .toBeVisible();
  await expect.element(asks.getByText("Its companies get")).toBeVisible();
  await asks.getByRole("combobox").click();
  await page.getByRole("option", { name: "Leave it empty" }).click();
  await asks.getByRole("button", { name: "Remove" }).click();
  await expect.element(asks.getByText("Jonas Vik changed this meanwhile")).toBeVisible();
  await asks.getByRole("button", { name: "Remove" }).click();
  await expect
    .poll(() => message().element().textContent)
    .toMatch(/Food is removed.*12 companies left without one/);
  expect(p.asked.at(-1)).toMatchObject({ id: "Food", remove: { to: "none" } });
  await button("Done").click();
  await expect.element(button("More for industry")).toHaveFocus();
});

it("has a search from eight options on, in which a renamed one stays in sight", async () => {
  const all = ["Food", "Retail", "Freight", "Energy", "Health", "Media", "Legal", "Travel"];
  const p = await open({ shows: "fields", industries: all });
  await button("More for industry").click();
  await page.getByRole("menuitem", { name: "Edit options" }).click();
  await page.getByRole("searchbox", { name: "Find in Options of industry" }).fill("FR");
  const names = page.getByRole("textbox", { name: /^Industry \d/ });
  await expect.element(names).toHaveValue("Freight");
  await expect.element(page.getByRole("button", { name: /^Move/ })).not.toBeInTheDocument();
  await names.fill("Shipping");
  await userEvent.keyboard("{Tab}");
  await expect.poll(() => p.asked).toMatchObject([{ id: "Freight", edit: { name: "Shipping" } }]);
  await expect.element(names).toHaveValue("Shipping");
  await userEvent.click(names);
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("textbox", { name: "Industry 4" })).toHaveFocus();
  expect(names.elements()).toHaveLength(9);
});

it("leaves an option in its place while many records get another one", async () => {
  const p = await open({ shows: "statuses", isBusy: true });
  const list = page.getByRole("list", { name: "Company statuses" });
  await expect.element(list).toHaveTextContent("PartnerBeing removed");
  await expect.element(button("Remove Partner")).not.toBeInTheDocument();
  await expect.element(page.getByRole("textbox", { name: "Status 3" })).not.toBeInTheDocument();
  p.says(() => ({ problem: "option_used", records: 2, trashed: 0 }) as OptionRefused);
  await button("Remove Prospect").click();
  await page.getByRole("alertdialog").getByRole("combobox").click();
  await expect.element(page.getByRole("option", { name: "Client" })).toBeVisible();
  await expect.element(page.getByRole("option", { name: "Partner" })).not.toBeInTheDocument();
});

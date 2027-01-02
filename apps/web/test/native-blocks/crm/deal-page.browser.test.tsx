import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { kinds } from "@/features/native-blocks/crm/kinds";
import { RecordPage } from "@/features/native-blocks/crm/record-page";
import { createRecords } from "@/sync/records/records";
import type { EditField, Field, News, PutProblem, RecordData } from "@/sync/records/types";
import "@/styles/globals.css";
import { contactFields, role } from "./contact-fields";
import { InCrm } from "./in-crm";

const about = (field: string, name: string, more: Partial<Field> = {}) => ({
  ...{ field, name, needed: false, made: false, operators: [] },
  ...more,
});
const option = (id: string, name: string, more: object = {}) => ({
  ...{ id, name, colour: "blue" as const },
  ...more,
});
const stage = (first: string): Field => ({
  ...{ ...about("stage", "Stage", { needed: true }), type: "choice" },
  options: [
    option("new", first, { numbers: { chance: 10, most_days: 7 } }),
    option("talks", "Talks", { numbers: { chance: 50 } }),
    option("won", "Signed", { means: "won" }),
    option("lost", "Lost", { means: "lost" }),
  ],
});
const made = { made: true };
const reasons = [option("price", "Price")];
const fields: Field[] = [
  { ...about("name", "Name"), type: "text", longest: 200, lines: false },
  stage("New"),
  { ...about("value", "Value"), type: "money", currencies: ["EUR", "GBP"] },
  { ...about("expected_close", "Expected close"), type: "date" },
  { ...about("owner", "Owner"), type: "person", edits: false },
  { ...about("company", "Company"), type: "link", kind: "company" },
  { ...about("contacts", "Contacts"), type: "link", kind: "contact", most: 50, parts: [role] },
  { ...about("source", "Source"), type: "choice", options: [option("web", "Website")] },
  { ...about("days_in_stage", "Days in stage", made), type: "days" },
  { ...about("paused_until", "Paused until"), type: "date" },
  { ...about("lost_because", "Lost because"), type: "choice", options: reasons },
  { ...about("lost_note", "Note on losing"), type: "text", longest: 5000, lines: true },
  { ...about("lost_in", "Lost in", made), type: "choice", options: [option("new", "New")] },
  { ...about("try_again_on", "Try again on"), type: "date" },
  { ...about("closed", "Closed"), type: "date" },
  { ...about("lost_before", "Lost before", made), type: "date" },
  { ...about("lost_before_because", "Because", made), type: "choice", options: reasons },
  { ...about("lost_before_note", "Note", made), type: "text", longest: 5000, lines: true },
  { ...about("added_by", "Added by", made), type: "person", edits: false },
];
const ago = (days: number) => new Date(Date.now() - days * 24 * 3600_000).toISOString();
const linked: RecordData[] = [
  { kind: "company", id: "holm", version: 1, name: "Holm" },
  { kind: "contact", id: "ada", version: 1, name: "Ada Lind" },
  { kind: "contact", id: "bo", version: 1, name: "Bo Vik" },
];
const pilot = {
  ...{ name: "Holm, pilot", stage: "new", company: { id: "holm" }, owner: "nora" },
  contacts: [{ id: "ada" }, { id: "bo" }],
  value: { currency: "GBP", once: "1200", monthly: "450", months: 12 },
  days_in_stage: { since: ago(9), before: null as object | null },
  added_by: "nora",
};
const member = (username: string, name: string) => ({
  ...{ account_id: username, username, name, role: "admin" },
});

/** The page of one deal, and a server that saves what it is sent. */
async function open(
  more: object = {},
  {
    canEdit = true,
    width = 1100,
    isRefused = false,
    /** What the server has against a move of the deal. */
    refuses = (() => undefined) as (edit: EditField[]) => Partial<PutProblem> | undefined,
    part = "",
    members = [member("nora", "Nora Berg")],
  } = {},
) {
  let [revision, now] = [1, fields];
  let deal = { kind: "deal", id: "one", version: 1, ...pilot, ...more } as RecordData;
  const point = () => ({ revision, mark: `at-${String(revision)}` });
  const nobody = { linked, people: [] };
  const nothing = () => Promise.resolve(undefined);
  const sent: EditField[] = [];
  function save(edit: EditField[]) {
    sent.push(...edit);
    const next = Object.fromEntries(edit.map(({ field, want }) => [field, want ?? undefined]));
    const isOther = "stage" in next && next["stage"] !== deal["stage"];
    const isEnd = next["stage"] === "won" || next["stage"] === "lost";
    const moved = isOther && {
      ...{ days_in_stage: { since: ago(0), before: { new: 9 } }, paused_until: undefined },
      ...{ closed: isEnd ? ago(0).slice(0, 10) : undefined },
      ...{ lost_in: next["stage"] === "lost" ? deal["stage"] : undefined },
    };
    deal = { ...deal, ...moved, ...next, version: deal.version + 1 };
    revision++;
    return point();
  }
  const records = createRecords(
    kinds,
    {
      ...{
        ids: nothing,
        hits: nothing,
        erase: nothing,
        run: nothing,
        keepRun: nothing,
        large: nothing,
        job: nothing,
        stopJob: nothing,
        trashedFields: nothing,
        countedFields: nothing,
        option: nothing,
        field: nothing,
        mentions: nothing,
        stays: nothing,
        subjects: nothing,
        move: nothing,
        undo: nothing,
      },
      ...{ board: nothing, column: nothing, add: nothing, similar: nothing, change: nothing },
      list: ({ kind }) => {
        const found = kind === "deal" ? [deal] : linked.filter((one) => one.kind === kind);
        const list = { depends_on: [kind], next: null, count: found.length, records: found };
        return Promise.resolve({ ...point(), ...nobody, ...list });
      },
      read: (ids) =>
        Promise.resolve({
          ...{ ...point(), ...nobody },
          records: [deal, ...linked].filter(({ id }) => ids.includes(id)),
        }),
      history: () => Promise.resolve({ ...point(), entries: [], ...nobody }),
      fields: (kind) =>
        Promise.resolve({ deal: now, contact: contactFields }[kind as "deal" | "contact"] ?? []),
      save: (_, __, ___, edit) => Promise.resolve({ ...save(edit), version: deal.version }),
      put(_, [card]) {
        const { edit } = card!;
        const refused = isRefused ? { reason: "removed" as const } : refuses(edit);
        if (refused) {
          sent.push(...edit);
          const { reason = "removed" as const } = refused;
          const problem = { at: 0, id: "one", kind: "deal", field: "stage", ...refused, reason };
          return Promise.resolve({ problem: reason, problems: [problem] });
        }
        const point = save(edit);
        const isWon = edit[0]!.want === "won";
        const became = { kind: "company", id: "holm", fields: ["status"] };
        return Promise.resolve({
          ...{ ...point, records: [{ id: "one", version: deal.version }] },
          ...(isWon && { follows: [became] }),
        });
      },
    },
    { restored: () => {}, unsaved: () => {} },
  );
  await Promise.all(["deal", "company", "contact"].map(records.learn));
  records.show(["one"]);
  await page.viewport(1200, 800);
  await render(
    <InCrm {...{ records, canEdit, members }} place="crm-deals">
      <div className="flex h-180" style={{ width }}>
        <RecordPage
          {...{
            kind: "deal",
            id: "one",
            part,
            setPart: () => {},
            isCovered: false,
            showRun: () => {},
          }}
          {...{ under: "page", leave: () => {}, toAll: () => {} }}
        />
      </div>
    </InCrm>,
  );
  await expect.element(page.getByRole("heading", { name: /pilot/ })).toBeVisible();
  const hear = (more: Partial<News>) => {
    const before = records.point();
    revision++;
    records.hear(before, { ...point(), known: true, changed: [], many: [], ...more });
  };
  return {
    ...{ sent, records },
    deal: () => deal as RecordData & Record<string, unknown>,
    /** Somebody else changes it. */
    other(next: object) {
      deal = { ...deal, ...next, version: deal.version + 1 };
      hear({ changed: [{ kind: "deal", id: "one" }] });
    },
    /** The team calls the first stage something else. */
    renames(name: string) {
      now = fields.map((one) => (one.field === "stage" ? stage(name) : one));
      hear({ options: true });
    },
  };
}
afterEach(() => void vi.useRealTimers());
const part = (name: string | RegExp) => page.getByRole("radio", { name });
const line = (text: string | RegExp) => expect.element(page.getByText(text)).toBeVisible();
const change = (what: string) => page.getByRole("button", { name: `Change ${what}` });
const labels = () => [...document.querySelectorAll("dt")].map((one) => one.textContent);

it("says where a deal stands, and moves it with a press or with the keys", async () => {
  const p = await open();
  await expect.element(part("New, 9 days")).toBeChecked();
  await line("2 days over the target");
  await line("10% chance, £660 expected");
  await part("Talks, chance 50%").click();
  await expect.element(part("Talks, Today")).toBeChecked();
  await expect.element(part("New, 9 days")).toBeVisible();
  await line("Holm, pilot moved to Talks");
  await line("50% chance, £3,300 expected");
  await expect.element(page.getByText(/over the target/)).not.toBeInTheDocument();
  // The arrows only lead there.
  await userEvent.keyboard("{ArrowLeft}");
  await expect.element(part("New, 9 days")).toHaveFocus();
  expect(p.deal()["stage"]).toBe("talks");
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => p.deal()["stage"]).toBe("new");
});

it("follows a second person and a stage that gets another name, and a day that is over", async () => {
  const p = await open({ days_in_stage: { since: ago(0) } });
  await expect.element(part("New, Today")).toBeChecked();
  p.renames("First talk");
  await expect.element(part("First talk, Today")).toBeChecked();
  // The page stays open over midnight, and nobody touches it.
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 24 * 3600_000 });
  await expect.element(part("First talk, 1 day"), { timeout: 20_000 }).toBeChecked();
  p.other({ stage: "talks" });
  await expect.element(part(/^Talks/)).toBeChecked();
}, 30_000);

it("says how a deal ended, and why it was lost before", async () => {
  const lost = { stage: "lost", closed: "2026-01-03", lost_in: "new", lost_because: "price" };
  const p = await open({
    ...{ ...lost, lost_note: "Too much", created_at: "2025-12-01T10:00:00Z" },
    days_in_stage: { since: ago(30), before: { new: 33 } },
  });
  await line(/^Lost 3 Jan( 2026)?: price$/);
  await expect.element(part("New, 33 days")).not.toBeChecked();
  await expect.element(part("Talks, no days")).toBeVisible();
  expect(labels()).toContain("Lost because");
  p.other({ stage: "won", lost_in: undefined, lost_because: undefined, lost_note: undefined });
  await line(/^Signed 3 Jan( 2026)? after 33 days$/);
  await expect.poll(labels).not.toContain("Lost because");
  // It closed before somebody added it here.
  p.other({ closed: "2025-11-30" });
  await line(/^Signed 30 Nov( 2025)?$/);
  p.other({
    ...{ stage: "new", closed: undefined, lost_before: "2026-01-03" },
    ...{ lost_before_because: "price", lost_before_note: "Too much" },
  });
  await line(/^Lost before, 3 Jan( 2026)?: price\. Too much$/);
  expect(labels()).not.toContain("Closed");
});

it("folds a field that was just emptied, and the keyboard goes on from there", async () => {
  await open({ source: "web" });
  expect(labels()).toEqual([
    ...["Stage", "Value", "Expected close", "Owner", "Company", "Contacts", "Source", "Added by"],
  ]);
  await expect.element(page.getByText("+1")).toBeVisible();
  // It lies over the amount, and says what that is made of.
  await expect
    .element(change("value"))
    .toHaveAttribute("title", "£450 a month for 12 months, £1,200 one-off");
  await page.getByRole("button", { name: "More about source" }).click();
  await page.getByRole("button", { name: "Empty" }).click();
  const more = page.getByRole("button", { name: "1 empty field" });
  await expect.element(more).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(change("source")).toBeVisible();
});

it("brings a name back that somebody emptied, and tells two people with one name apart", async () => {
  const p = await open({}, { members: [member("nora", "Nora Berg"), member("nb", "Nora Berg")] });
  await change("name").click();
  await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}{Delete}{Enter}");
  await expect.element(page.getByRole("heading", { name: /Holm, pilot$/ })).toBeVisible();
  expect(p.sent).toEqual([]);
  await expect.poll(() => document.querySelector("dl")!.textContent).toContain("Nora Berg (nora)");
});

it("says that a stage was removed, and leaves the deal where it was", async () => {
  const p = await open({}, { isRefused: true, width: 380, part: "Activity" });
  await part(/^Talks/).click();
  await line("The stage of Holm, pilot was removed");
  expect(p.deal()["stage"]).toBe("new");
});

const button = (name: string) => page.getByRole("button", { name, exact: true });
const text = () => page.getByRole("textbox", { name: "Note" });
/** Of a choice in a window somebody presses the words. */
const chip = (name: string) => page.getByRole("dialog").getByText(name, { exact: true });
const window_ = page.getByRole("dialog", { name: /^(Why|Pause)/ });

it("wins a deal from its page, says who said yes, and opens it again", async () => {
  const p = await open({ created_at: ago(9) });
  await button("Signed").first().click();
  await line("Holm said yes");
  await expect
    .element(page.getByText("£6,600").last())
    .toHaveAttribute("title", expect.stringContaining("£450 a month"));
  await line("After 9 days. Holm is a customer now.");
  expect(p.sent).toEqual([{ field: "stage", saw: "new", want: "won" }]);
  await expect.element(button("Signed")).not.toBeInTheDocument();
  // The button that they pressed is gone, and the keyboard goes on with what comes after it.
  await expect.element(button("Reopen")).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await line("Holm, pilot is open again");
  // A won one goes to the last stage that is open.
  expect(p.deal()["stage"]).toBe("talks");
  await expect.element(part("Talks, Today")).toHaveFocus();
});

it("loses a deal only with a reason, and changes later why that was", async () => {
  const p = await open();
  await button("Lost").first().click();
  await line("Why was Holm, pilot lost?");
  await text().fill("Went with a cheaper one");
  await button("Move to Lost").click();
  await line("Choose a reason.");
  await userEvent.keyboard("{Escape}");
  await expect.element(window_).not.toBeInTheDocument();
  expect([p.sent, p.deal()["stage"]]).toEqual([[], "new"]);
  await expect.element(button("Lost").first()).toHaveFocus();

  await button("Lost").first().click();
  await chip("Price").click();
  await text().fill("Went with a cheaper one");
  // Enter on a reason sends it.
  await chip("Price").click();
  await userEvent.keyboard("{Enter}");
  await line("Holm, pilot moved to Lost");
  await expect.element(button("Reopen")).toHaveFocus();
  expect(p.sent).toEqual([
    { field: "stage", saw: "new", want: "lost" },
    { field: "lost_because", saw: null, want: "price" },
    { field: "lost_note", saw: null, want: "Went with a cheaper one" },
  ]);

  await button("Change").click();
  await expect.element(page.getByRole("radio", { name: "Price" })).toBeChecked();
  await expect.element(text()).toHaveValue("Went with a cheaper one");
  await text().fill("They stay with what they have");
  await button("Save").click();
  await line("Changed why Holm, pilot was lost");
  // It says as well that it is lost, or this would be about another loss.
  expect(p.sent.slice(3)).toEqual([
    { field: "stage", saw: "lost", want: "lost" },
    {
      field: "lost_note",
      ...{ saw: "Went with a cheaper one", want: "They stay with what they have" },
    },
  ]);
  await button("Reopen").click();
  await expect.poll(() => p.deal()["stage"]).toBe("new");
});

it("says that somebody was first while the reason is asked, and goes on only when told to", async () => {
  const p = await open();
  await button("Lost").first().click();
  await chip("Price").click();
  p.other({ stage: "won", closed: "2026-01-03" });
  await line("Somebody moved it to Signed meanwhile.");
  await button("Move to Lost anyway").click();
  await line("Holm, pilot moved to Lost");
  expect(p.sent[0]).toEqual({ field: "stage", saw: "won", want: "lost" });
});

it("keeps what was typed when the server refuses it", async () => {
  const nora = { at: "", person: { username: "nora", name: "Nora Berg" } };
  let no: Partial<PutProblem> | undefined = { field: "lost_because", reason: "removed" };
  await open({}, { refuses: () => no });
  await button("Lost").first().click();
  await chip("Price").click();
  await text().fill("Too much");
  await button("Move to Lost").click();
  await line("This reason was removed. Choose another one.");
  await button("Edit").click();
  await expect.element(text()).toHaveValue("Too much");
  // Somebody else lost it for another reason, which nothing here writes over.
  no = { field: "lost_because", reason: "changed", saved: "price", changed: nora };
  await button("Move to Lost").click();
  await line("Nora Berg moved Holm, pilot to Lost");
});

it("lets a deal rest until a day, and go on before that", async () => {
  const p = await open();
  await button("More").click();
  await page.getByRole("menuitem", { name: "Pause" }).click();
  await line("Pause Holm, pilot");
  await expect.element(page.getByRole("radio", { name: "A month" })).toBeChecked();
  await chip("Two weeks").click();
  await button("Pause").click();
  await line(/^Holm, pilot is paused until/);
  const until = new Date(Date.now() + 14 * 24 * 3600_000).toISOString().slice(0, 10);
  expect(Math.abs(Date.parse(String(p.deal()["paused_until"])) - Date.parse(until))).toBeLessThan(
    25 * 3600_000,
  );
  await expect.element(page.getByText("10% chance", { exact: false })).not.toBeInTheDocument();
  await button("Resume").click();
  await line("Holm, pilot is no longer paused");
  expect(p.deal()["paused_until"]).toBeUndefined();
});

it("shows a Viewer everything and offers nothing, also for a deal about nobody", async () => {
  await open({ company: undefined, contacts: [], value: undefined }, { canEdit: false });
  await expect.element(page.getByRole("list", { name: "Stage" })).toBeVisible();
  expect(document.querySelectorAll("[role=radio]")).toHaveLength(0);
  expect(page.getByRole("button", { name: /^(Signed|Lost|Reopen|Resume)$/ }).query()).toBeNull();
  expect(change("name").query()).toBeNull();
  await line("10% chance");
  // Below the name stands nothing.
  await expect.element(page.getByText("Deal", { exact: true })).not.toBeInTheDocument();
  expect(page.getByText("None").elements()).toHaveLength(4);
});

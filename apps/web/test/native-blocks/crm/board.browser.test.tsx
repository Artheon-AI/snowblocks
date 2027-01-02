import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import { ago, all, id, open, type Told } from "./deals-around";

afterEach(() => void vi.useRealTimers());

const board = page.getByRole("group", { name: "Pipeline", exact: true });
const column = (name: string) => board.getByRole("region", { name });
const card = (name: string) => board.getByRole("article", { name: new RegExp(`\\b${name}, `) });
const menuOf = (name: string) => page.getByRole("button", { name: `More for ${name}` });
/** The cards of each open column, by the names of their deals. */
const cards = () =>
  Object.fromEntries(
    [...document.querySelectorAll("section[data-stage]")].map((part) => [
      part.getAttribute("aria-label"),
      [...part.querySelectorAll("[data-card]")].map(
        (one) => one.getAttribute("aria-label")!.split(", ")[0],
      ),
    ]),
  );
const deal = (at: number, more: object = {}): Told => ({
  ...{ kind: "deal", id: id(at), version: 1, stage: "new", name: `Deal ${String(at)}` },
  ...more,
});

it("opens with the pipeline, and says over each column what it is worth", async () => {
  await open();
  await expect.poll(cards).toEqual({ New: ["Holm", "Lind"], Talks: [] });
  const [first, second] = [column("New"), column("Talks")];
  await expect.element(first.getByRole("heading")).toHaveTextContent("New");
  await expect.element(first.getByText("€2.1k", { exact: true })).toBeVisible();
  await expect
    .element(first.getByText("€210 expected"))
    .toHaveAttribute("title", "By the 10% chance of New");
  await expect.element(second.getByText("€0")).toBeVisible();
  expect(second.getByText("expected").query()).toBeNull();
  const month = new Intl.DateTimeFormat("en", { month: "long" }).format(new Date());
  // Whatever a team calls the stage that is won.
  await expect
    .element(page.getByRole("button", { name: "Open Signed" }))
    .toHaveTextContent(`Signed1 in ${month} €100`);
  // The places for Won and Lost say it already.
  expect(page.getByRole("list", { name: "Filters" }).query()).toBeNull();
});

it("folds a column, opens what ended, and keeps that for the tab", async () => {
  const p = await open();
  await menuOf("New").click();
  await page.getByRole("menuitem", { name: "Collapse" }).click();
  const strip = page.getByRole("button", { name: "Expand New, 2" });
  await expect.element(strip).toHaveAttribute("title", "New, 2, €2.1k");
  await expect.element(strip).toHaveFocus();
  await page.getByRole("button", { name: "Open Signed" }).click();
  await expect.poll(cards).toEqual({ Talks: [], Signed: ["Berg"] });
  await expect.element(column("Signed").getByText("last 3 months")).toBeVisible();
  expect(p.now.tables).toEqual({ deal: { turned: ["new", "won"] } });
  // It is so in every view.
  await page.getByRole("button", { name: "Open deals" }).click();
  await page.getByRole("button", { name: "As a board" }).click();
  await expect.poll(cards).toEqual({ Talks: [], Signed: ["Berg"] });
  await page.getByRole("button", { name: "Pipeline", exact: true }).click();
  await strip.click();
  await expect.poll(cards).toEqual({ New: ["Holm", "Lind"], Talks: [], Signed: ["Berg"] });
  await column("Signed").getByRole("button", { name: "All 4 signed" }).click();
  await expect.poll(() => p.now.place).toBe("crm-deals-won");
  await expect.element(page.getByRole("grid")).toBeVisible();
});

it("hides the cards that a search or a filter leaves out, and says when none is left", async () => {
  const p = await open();
  await expect.element(card("Holm")).toBeVisible();
  await userEvent.keyboard("{Control>}f{/Control}");
  await userEvent.keyboard("lind");
  await expect.poll(cards).toEqual({ New: ["Lind"], Talks: [] });
  await userEvent.keyboard("x");
  await expect.element(page.getByText("No open deal matches “lindx”.")).toBeVisible();
  await page.getByRole("button", { name: "Clear the search" }).click();
  await expect.poll(cards).toEqual({ New: ["Holm", "Lind"], Talks: [] });
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await userEvent.keyboard("nobody");
  await page.getByRole("option", { name: "Name contains “nobody”" }).click();
  await expect.element(page.getByText("No open deals fit this view.")).toBeVisible();
  // What the view asks for stays, and only the other condition is seen.
  expect(p.boards.at(-1)?.where?.map(({ field }) => field)).toEqual(["stage", "name"]);
  await expect.element(page.getByRole("group", { name: "Deal contains nobody" })).toBeVisible();
  expect(page.getByRole("group", { name: /^Stage is not/ }).query()).toBeNull();
  await page.getByRole("button", { name: "Remove the filters" }).click();
  await expect.poll(cards).toEqual({ New: ["Holm", "Lind"], Talks: [] });
});

it("goes from card to card with the keys, and comes back to the one that was open", async () => {
  const p = await open({ deals: [...all, deal(7, { stage: "talks", name: "Dale" })] });
  await expect.element(card("Holm")).toBeVisible();
  await userEvent.keyboard("j");
  await expect.element(card("Holm")).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}{ArrowRight}");
  await expect.element(card("Dale")).toHaveFocus();
  await userEvent.keyboard("{ArrowLeft}j ");
  // The side view says where it is, and goes along with the keys.
  await expect.element(page.getByText("2 of 3 in Pipeline")).toBeVisible();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(page.getByText("3 of 3 in Pipeline")).toBeVisible();
  await expect.element(card("Dale")).toHaveAttribute("data-on");
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByText("3 of 3 in Pipeline")).not.toBeInTheDocument();
  await expect.element(card("Dale")).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(board).not.toBeInTheDocument();
  expect(p.now.place).toBe(`record-deal-${id(7)}`);
  await expect.element(page.getByText("3 of 3 in Pipeline")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(card("Dale")).toHaveFocus();
});

it("keeps what is ticked from the board to the table and back", async () => {
  const p = await open();
  await menuOf("New").click();
  await page.getByRole("menuitem", { name: "Select all 2" }).click();
  await expect.element(card("Lind")).toHaveAttribute("data-ticked");
  await card("Holm").click({ modifiers: ["ControlOrMeta"] });
  await expect.element(card("Holm")).not.toHaveAttribute("data-ticked");
  await page.getByRole("button", { name: "As a table" }).click();
  await expect.element(page.getByText("1 selected")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "As a table" })).toHaveFocus();
  await page.getByRole("button", { name: "As a board" }).click();
  await expect.element(card("Lind")).toHaveAttribute("data-ticked");
  expect(p.now.tables).toEqual({ "deal/pipeline": { board: true } });
  (card("Lind").element() as HTMLElement).focus();
  await userEvent.keyboard("{Escape}");
  await expect.element(card("Lind")).not.toHaveAttribute("data-ticked");
});

it("ticks no card any more that a colleague won meanwhile", async () => {
  const p = await open();
  await menuOf("New").click();
  await page.getByRole("menuitem", { name: "Select all 2" }).click();
  await expect.element(page.getByText("2 selected")).toBeVisible();
  const won = all.find(
    ({ id }) => id === card("Holm").element().closest("[data-id]")!.getAttribute("data-id"),
  )!;
  await p.other(all.map((one) => (one === won ? { ...one, stage: "won", version: 2 } : one)));
  await expect.element(card("Holm")).not.toBeInTheDocument();
  await expect.element(page.getByText("1 selected")).toBeVisible();
});

it("offers nothing to tick to whoever only looks", async () => {
  await open({ canEdit: false });
  await expect.element(card("Holm")).toBeVisible();
  expect(board.getByRole("checkbox").query()).toBeNull();
  await menuOf("New").click();
  await expect.element(page.getByRole("menuitem", { name: "Collapse" })).toBeVisible();
  expect(page.getByRole("menuitem", { name: /^Select all|^New deal/ }).query()).toBeNull();
  // The column without a card says nothing about adding one either.
  await expect.poll(cards).toEqual({ New: ["Holm", "Lind"], Talks: [] });
  expect(page.getByRole("button", { name: /^(New deal|Add to)/ }).query()).toBeNull();
});

it("shows what somebody else does, and says when it could not", async () => {
  const p = await open();
  await expect.poll(cards).toEqual({ New: ["Holm", "Lind"], Talks: [] });
  const [holm, ...others] = all;
  await p.other([{ ...holm!, stage: "talks", version: 2 }, ...others]);
  await expect.poll(cards, { timeout: 5000 }).toEqual({ New: ["Lind"], Talks: ["Holm"] });
  p.offline(true);
  await p.other([{ ...holm!, version: 3 }, ...others]);
  await expect
    .element(page.getByText("Could not update this board"), { timeout: 5000 })
    .toBeVisible();
  // What was there stays until there is an answer.
  expect(cards()).toEqual({ New: ["Lind"], Talks: ["Holm"] });
  // It asks again by itself as well, so the button goes as soon as there is an answer.
  await page.getByRole("button", { name: "Retry" }).click();
  p.offline(false);
  await expect.poll(cards, { timeout: 15_000 }).toEqual({ New: ["Holm", "Lind"], Talks: [] });
  await expect.element(page.getByText("Could not update this board")).not.toBeInTheDocument();
  await p.other(others);
  await expect.poll(cards, { timeout: 5000 }).toEqual({ New: ["Lind"], Talks: [] });
});

const company = (name: string, more: object = {}) => ({
  ...{ kind: "company", id: id(900), version: 1, name },
  ...more,
});
const [passed, ahead] = ["2020-01-15", "2090-03-01"];
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC" }).format(new Date());
const holm = deal(1, {
  ...{ name: "Holm, pilot", company: { id: id(900) }, expected_close: passed },
  ...{ days_in_stage: { since: ago(9) }, value: { currency: "EUR", once: "900" } },
});

it("calls a card by its company, for as long as somebody may see that company", async () => {
  const p = await open({ deals: [holm], linked: [company("Holm")] });
  await expect.element(card("pilot").getByText("Holm", { exact: true })).toBeVisible();
  await expect.element(card("pilot").getByText("Pilot", { exact: true })).toBeVisible();
  // The deal keeps the name that it had.
  await p.other([{ ...holm, version: 2 }], [company("Nordlys", { version: 2 })]);
  await expect.element(card("pilot").getByText("Nordlys", { exact: true })).toBeVisible();
  await expect.element(card("pilot").getByText("Holm, pilot", { exact: true })).toBeVisible();
  const gone = company("Nordlys", { version: 3, trashed_at: "2026-01-02T10:00:00.000Z" });
  await p.other([{ ...holm, version: 3 }], [gone]);
  await expect.element(card("pilot").getByText("Nordlys")).not.toBeInTheDocument();
  await expect.element(card("pilot").getByText("Holm, pilot", { exact: true })).toBeVisible();
});

it("says what is wrong with a deal and what it waits for, all at once", async () => {
  const lost = { lost_before: "2026-01-02", lost_before_because: "price" };
  await open({
    deals: [
      { ...holm, ...lost, name: "Alma", paused_until: ahead },
      // A pause ends by itself on its day.
      { ...holm, ...lost, id: id(2), name: "Bruk", paused_until: today, lost_before_because: null },
      { ...holm, ...lost, id: id(3), name: "Dale", stage: "lost", value: undefined },
    ],
  });
  const alma = card("Alma");
  await expect.element(alma.getByText("Lost before: price")).toBeVisible();
  await expect.element(alma.getByText("Paused until 1 Mar 2090")).toBeVisible();
  await expect.element(alma.getByText("Closes 15 Jan 2020")).toHaveClass("text-destructive");
  await expect.element(alma.getByTitle("9 days in New, the target is 7")).toBeVisible();
  await expect.element(card("Bruk").getByText("Lost before", { exact: true })).toBeVisible();
  expect(
    card("Bruk")
      .getByText(/^Paused/)
      .query(),
  ).toBeNull();
  await page.getByRole("button", { name: "Open Lost" }).click();
  await expect.element(card("Dale").getByText("No reason")).toBeVisible();
  expect(
    card("Dale")
      .getByText(/^Lost before|^Closes/)
      .query(),
  ).toBeNull();
});

it("shows on its cards what somebody chooses, in this tab and in no other", async () => {
  const p = await open({ deals: [{ ...holm, type: "fresh", paused_until: ahead }] });
  const [pilot, button] = [
    card("pilot"),
    page.getByRole("button", { name: "What a card shows", exact: true }),
  ];
  await expect.element(pilot.getByText("€900")).toBeVisible();
  await button.click();
  expect(page.getByRole("button", { name: "Reset the fields" }).query()).toBeNull();
  // The card says these anyway.
  for (const name of ["Stage", "Company", "Paused until", "Lost because"])
    expect(page.getByRole("option", { name, exact: true }).query()).toBeNull();
  for (const name of ["Value", "Type", "Expected close"])
    await page.getByRole("option", { name, exact: true }).click();
  await expect.element(pilot.getByText("New business")).toBeVisible();
  expect(pilot.getByText(/€900|^Closes/).query()).toBeNull();
  const chosen = ["next_step", "owner", "contacts", "type", "days_in_stage"];
  expect(p.now.tables).toEqual({ "deal/pipeline": { card: chosen, cardOf: 1 } });
  for (const name of ["Next step", "Owner", "Contacts", "Type", "Days in stage"])
    await page.getByRole("option", { name, exact: true }).click();
  // What is wrong stays, whatever somebody chose.
  await expect.element(pilot.getByText("Paused until 1 Mar 2090")).toBeVisible();
  expect(pilot.getByTitle(/in New/).query()).toBeNull();
  await page.getByRole("button", { name: "Reset the fields" }).click();
  await expect.element(pilot.getByText("€900")).toBeVisible();
  await expect.element(page.getByRole("combobox", { name: "Show on a card" })).toHaveFocus();
  expect(p.now.tables).toEqual({ "deal/pipeline": { card: undefined } });
});

it("opens a card from its menu, which a press in it leaves on the board", async () => {
  const p = await open();
  await card("Holm").hover();
  await menuOf("Holm, pilot").click();
  await page.getByRole("menuitem", { name: "Open beside" }).click();
  await expect.element(page.getByText("1 of 2 in Pipeline")).toBeVisible();
  expect(p.now.place).toBe("crm-deals");
  // The keys go on from the card.
  await expect.element(card("Holm")).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(page.getByText("2 of 2 in Pipeline")).toBeVisible();
  await card("Lind").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open", exact: true }).click();
  await expect.poll(() => p.now.place).toBe(`record-deal-${id(1)}`);
});

/** Cards that are not equally high, as in a real column. */
const names = ["Short", "A name that goes on and on ".repeat(5).trim()];
const many = Array.from({ length: 2000 }, (_, at) =>
  deal(at + 10, { name: `${names[at % 3 || at > 1900 ? 0 : 1]!} ${String(at)}` }),
);
const frame = () => new Promise((done) => requestAnimationFrame(done));
const list = () => document.querySelector<HTMLElement>('[data-stage="new"] ul')!;
/** The first card in sight, and where it stands. */
function first() {
  const { top } = list().getBoundingClientRect();
  const found = [...list().querySelectorAll("[data-id]")].find(
    (one) => one.getBoundingClientRect().bottom > top,
  )!;
  const { dataset } = found as HTMLElement;
  return { row: Number(dataset["row"]), at: Math.round(found.getBoundingClientRect().top - top) };
}

it("goes through 2,000 cards without a jump, and draws only a few of them", async () => {
  await open({ deals: many });
  await expect.poll(() => list()?.querySelectorAll("[data-read]").length).toBeGreaterThan(3);
  // Down by a wheel, a bit more than what is drawn ahead, and then far away and up again.
  let before = first();
  const wrong: object[] = [];
  async function by(way: number) {
    list().scrollTop += way;
    await frame();
    await frame();
    const now = first();
    // It has the same direction, and never goes further than somebody scrolled.
    const rows = (now.row - before.row) * Math.sign(way);
    if (rows < 0 || rows > Math.abs(way) / 50 + 1) wrong.push({ way, before, now });
    before = now;
  }
  for (let i = 0; i < 40; i++) await by(400);
  list().scrollTop = list().scrollHeight / 2;
  await frame();
  await frame();
  before = first();
  expect(before.row).toBeGreaterThan(900);
  for (let i = 0; i < 40; i++) await by(-300);
  expect(wrong).toEqual([]);
  for (let i = 0; i < 5; i++) {
    list().scrollTop = list().scrollHeight;
    await frame();
    await frame();
  }
  await expect.element(card("1999")).toBeInViewport();
  expect(list().querySelectorAll("[data-id]").length).toBeLessThan(40);
  await expect.element(column("New").getByText("2,000")).toBeVisible();
});

it("holds still in the middle of a column while others add and take away cards", async () => {
  const p = await open({ deals: many });
  await expect.poll(() => list()?.querySelectorAll("[data-read]").length).toBeGreaterThan(3);
  list().scrollTop = 5000;
  await frame();
  await frame();
  await expect.poll(() => list().querySelectorAll("[data-id]:not([data-read])").length).toBe(0);
  await frame();
  const before = first();
  const added = Array.from({ length: 30 }, (_, at) => deal(5000 + at));
  await p.other([...added, ...many.slice(5)]);
  await expect.poll(() => first().row, { timeout: 5000 }).toBe(before.row + 25);
  expect(first().at).toBe(before.at);
});

it("ticks no card of a column of which it could not read the rest, and says so", async () => {
  const many = Array.from({ length: 1700 }, (_, at) => deal(at + 100));
  const p = await open({ deals: many });
  await expect.element(card("Deal 100")).toBeVisible();
  p.offline(true);
  await menuOf("New").click();
  await page.getByRole("menuitem", { name: /^Select all/ }).click();
  await expect.element(page.getByText("Could not select all cards")).toBeVisible();
  expect(page.getByText(/ selected$/).query()).toBeNull();
  p.offline(false);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect.element(page.getByText("1,700 selected"), { timeout: 10_000 }).toBeVisible();
  await expect.element(page.getByText("Could not select all cards")).not.toBeInTheDocument();
});

it("asks for the board again once the day is over", async () => {
  const p = await open();
  await expect.poll(cards).toEqual({ New: ["Holm", "Lind"], Talks: [] });
  const asked = p.boards.length;
  // Just after midnight, the workspace spreads requests over the first minute.
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(12, 0, 0, 0);
  vi.useFakeTimers({ toFake: ["Date"], now: tomorrow });
  await expect.poll(() => p.boards.length, { timeout: 20_000 }).toBeGreaterThan(asked);
}, 30_000);

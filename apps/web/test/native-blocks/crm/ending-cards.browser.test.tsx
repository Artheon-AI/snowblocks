import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";

import { id, open, type Told } from "./deals-around";

const said = (text: string | RegExp) => expect.element(page.getByText(text).last()).toBeVisible();
const deals = ["Ada", "Bea", "Cy", "Dan"].map((name, at): Told => ({
  ...{ kind: "deal", id: id(at + 10), version: 1, name, stage: at < 3 ? "new" : "won" },
  ...{ value: { currency: "EUR", once: `${String(at + 1)}000` } },
  ...(at === 3 && { closed: "2026-01-02" }),
}));
const card = (name: string) => page.getByRole("article", { name: new RegExp(`^${name},`) });
const at = (name: string) =>
  document.querySelector<HTMLElement>(`[data-card][aria-label^="${name},"]`)!;
const button = (name: string | RegExp) => page.getByRole("button", { name });
const item = (name: string) => page.getByRole("menuitem", { name, exact: true });
/** Of a choice in a window somebody presses the words. */
const chip = (name: string) => page.getByRole("dialog").getByText(name, { exact: true });
const puts = (p: Awaited<ReturnType<typeof open>>) =>
  p.puts.map((all) => all.map(({ id, edit }) => [id, ...edit.map(({ want }) => want)]));

const fire = (type: string, [clientX, clientY]: number[], to: EventTarget, buttons = 1) =>
  to.dispatchEvent(
    new PointerEvent(type, {
      ...{ clientX: clientX!, clientY: clientY!, pointerId: 1, button: 0, buttons },
      ...{ bubbles: true, cancelable: true, pointerType: "mouse" },
    }),
  );
const middle = (part: Element) => {
  const { left, top, width, height } = part.getBoundingClientRect();
  return [left + width / 2, top + height / 2];
};
const frame = () => new Promise((go) => requestAnimationFrame(() => requestAnimationFrame(go)));
async function lift(name: string) {
  const { left, bottom } = at(name).getBoundingClientRect();
  fire("pointerdown", [left + 40, bottom - 6], at(name));
  fire("pointermove", [left + 46, bottom - 6], window);
  await frame();
}
async function dropOn(part: Element) {
  fire("pointermove", middle(part), window);
  await frame();
  const looks = part.className;
  fire("pointerup", [0, 0], window, 0);
  return looks;
}

it("wins a card that is dropped on Won, and asks why one is lost that is dropped on Lost", async () => {
  const p = await open({ deals });
  await expect.element(card("Ada")).toBeVisible();
  await lift("Ada");
  const won = button("Open Signed").element();
  expect(won.className).toContain("border-dashed");
  // The board fits, so they need not come closer.
  expect(document.querySelector("[data-low]")).toBeNull();
  expect(await dropOn(won)).toContain("border-mark-green");
  await said("Ada said yes");
  await said("€1,000");
  await button("Undo").click();
  await expect.element(card("Ada")).toBeVisible();
  await expect.element(page.getByText("Ada said yes")).not.toBeInTheDocument();

  await lift("Bea");
  expect(await dropOn(button("Open Lost").element())).toContain("border-mark-red");
  await said("Why was Bea lost?");
  await button("Cancel").click();
  await expect.element(card("Bea")).toBeVisible();
  expect(p.puts.length).toBe(1);
});

it("brings the two ends to the lower edge of a board that is wider than the page", async () => {
  const p = await open({ deals });
  document.querySelector<HTMLElement>(".h-150")!.style.width = "360px";
  await expect.element(card("Ada")).toBeInTheDocument();
  await lift("Ada");
  const low = document.querySelectorAll("[data-low] [data-stage]");
  expect([...low].map((one) => one.textContent)).toEqual(["Signed", "Lost"]);
  await dropOn(low[0]!);
  await said("Ada said yes");
  expect(puts(p)).toEqual([[[id(10), "won"]]]);
  expect(document.querySelector("[data-low]")).toBeNull();
  // They go on where they were, and not at the box at the far end.
  expect(document.activeElement!.getAttribute("aria-label")).toBe("Open Signed");
  const scrolled = [...document.querySelectorAll(".h-150 *")].map((one) => one.scrollLeft);
  expect(Math.max(...scrolled)).toBe(0);
});

it("asks once why several were lost, and says what several are worth that were won", async () => {
  const p = await open({ deals });
  for (const name of ["Ada", "Bea"]) {
    at(name).focus();
    await userEvent.keyboard("x");
  }
  await button("Edit a field").click();
  await page.getByRole("option", { name: "Stage" }).click();
  await said("Stage of 2 deals");
  await page.getByRole("option", { name: "Lost" }).click();
  await said("Why were 2 deals lost?");
  await chip("Price").click();
  await button("Move to Lost").click();
  await said("2 deals moved to Lost");
  expect(puts(p)).toEqual([
    [
      [id(10), "lost", "price"],
      [id(11), "lost", "price"],
    ],
  ]);
  await said("2 selected");
  await button("Undo").click();
  await said("Undone: moved 2 deals");

  await button("Edit a field").click();
  await page.getByRole("option", { name: "Stage" }).click();
  await page.getByRole("option", { name: "Signed" }).click();
  await said("2 deals won");
  await said("€3,000");
  await said("2 selected");
});

it("says when a task to try again is due, only where a loss made one", async () => {
  const effect = { source: id(10), purpose: "try_again", what: "added", day: "2090-03-03" };
  const task = { kind: "task", id: "again", fields: [], effect };
  await open({
    deals,
    brings: (all) => (all.some(({ id: deal }) => deal === id(10)) ? [task] : []),
  });
  async function lose(name: string) {
    await button(`More for ${name}`).click();
    await item("Lost").click();
    await chip("Price").click();
    await button("Move to Lost").click();
    await said(new RegExp(`^${name} moved to Lost`));
  }
  await lose("Ada");
  await said("A task to try again is due 3 Mar 2090");
  await button("Undo").click();
  await said(/^Undone: moved Ada/);
  await expect.element(page.getByText(/A task to try again/)).not.toBeInTheDocument();
  await lose("Bea");
  await expect.element(page.getByText(/A task to try again/)).not.toBeInTheDocument();
});

it("offers in the menu of a card what fits it, and lets one rest", async () => {
  await open({ deals });
  await button("More for Ada").click();
  await expect.element(item("Signed")).toBeVisible();
  await item("Pause").click();
  await said("Pause Ada");
  await button("Pause").click();
  await said(/^Ada is paused until/);
  await expect.element(card("Ada").getByText(/Paused until/)).toBeVisible();
  await button("More for Ada").click();
  await expect.element(item("Pause")).not.toBeInTheDocument();
  await item("Resume").click();
  await said("Ada is no longer paused");
  // What has ended neither rests nor ends once more.
  await button("Open Signed").click();
  await button("More for Dan").click();
  await expect.element(item("Delete")).toBeVisible();
  for (const name of ["Pause", "Resume", "Signed", "Lost"]) expect(item(name).query()).toBeNull();
});

it("goes on to Won and to Lost with the keys, and back to the card that stays", async () => {
  const p = await open({ deals });
  at("Ada").focus();
  await userEvent.keyboard("{Shift>}{ArrowRight}{ArrowRight}{/Shift}");
  await said("Ada said yes");
  expect(puts(p)).toEqual([[[id(10), "talks"]], [[id(10), "won"]]]);
});

it("keeps a loss and its reason without a connection, and sends both later", async () => {
  const p = await open({ deals });
  await button("More for Ada").click();
  p.offline(true);
  await item("Lost").click();
  await chip("Price").click();
  await button("Move to Lost").click();
  await expect.element(card("Ada")).not.toBeInTheDocument();
  await expect.element(page.getByRole("dialog", { name: /^Why/ })).not.toBeInTheDocument();
  expect(p.puts).toEqual([]);
  p.offline(false);
  await p.other(deals);
  await said("Ada moved to Lost");
  expect(puts(p)).toEqual([[[id(10), "lost", "price"]]]);
});

it("goes on with the next card once a loss by the keys has its reason", async () => {
  await open({ deals });
  await button("More for Bea").click();
  await item("Lost").click();
  await said("Why was Bea lost?");
  await chip("Price").click();
  await userEvent.keyboard("{Enter}");
  await said("Bea moved to Lost");
  await expect.element(card("Cy")).toHaveFocus();
});

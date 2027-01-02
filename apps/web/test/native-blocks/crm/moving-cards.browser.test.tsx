import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";

import { all, id, open, type Told } from "./deals-around";

const board = page.getByRole("group", { name: "Pipeline", exact: true });
const card = (name: string) => board.getByRole("article", { name: new RegExp(`\\b${name}, `) });
const at = (name: string) => card(name).element() as HTMLElement;
const lane = (stage: string) => document.querySelector(`[data-stage="${stage}"]`)!;
/** A message comes after whatever else says the same. */
const said = (text: string) => expect.element(page.getByText(text).last()).toBeVisible();
const heard = () => board.element().parentElement!.previousElementSibling;
/** The cards of each open column, by the names of their deals. */
const cards = () =>
  Object.fromEntries(
    ["new", "talks", "won", "lost"].flatMap((stage) => {
      const part = document.querySelector(`section[data-stage="${stage}"]`);
      const names = [...(part?.querySelectorAll("li[data-id] [data-card]") ?? [])].map(
        (one) => one.getAttribute("aria-label")!.split(", ")[0]!,
      );
      return part ? [[stage, names.join(" ")]] : [];
    }),
  );
const names = ["Ada", "Bea", "Cy", "Dan", "Eve"];
/** Three in the first column and two in the second one. */
const five = names.map((name, at): Told => ({
  ...{ kind: "deal", id: id(at + 10), version: 1, name, stage: at < 3 ? "new" : "talks" },
  ...{ expected_close: `2090-0${String(9 - at)}-01` },
}));
const idOf = (name: string) => id(names.indexOf(name) + 10);

type Pointer = { pointerType?: string; button?: number; buttons?: number };
const fire = (type: string, [clientX, clientY]: number[], to: EventTarget, more: Pointer = {}) =>
  to.dispatchEvent(
    new PointerEvent(type, {
      ...{ clientX: clientX!, clientY: clientY!, pointerId: 1, button: 0, buttons: 1 },
      ...{ bubbles: true, cancelable: true, pointerType: "mouse", ...more },
    }),
  );
const middle = (part: Element, from = 0.5) => {
  const { left, top, width, height } = part.getBoundingClientRect();
  return [left + width / 2, top + height * from];
};
const frame = () => new Promise((go) => requestAnimationFrame(() => requestAnimationFrame(go)));
/** Press on a card and move a little, so that it lifts. */
function press(name: string, more?: Pointer) {
  const [x, y] = middle(at(name), 0.8) as [number, number];
  fire("pointerdown", [x, y], at(name), more);
  fire("pointermove", [x + 6, y], window, more);
}
async function lift(name: string, more?: Pointer) {
  press(name, more);
  await frame();
}
async function dragTo(place: number[], more?: Pointer) {
  fire("pointermove", place, window, more);
  await frame();
}
const drop = (more?: Pointer) => fire("pointerup", [0, 0], window, { buttons: 0, ...more });
/** Over the upper half of this card, so that it would land above it. */
const above = (name: string) => middle(at(name), 0.9);
const gap = () => document.querySelector("[data-gap]");

it("drags a card between two others, says so once, and undoes it", async () => {
  const p = await open({ deals: five });
  await expect.poll(cards).toEqual({ new: "Ada Bea Cy", talks: "Dan Eve" });
  await lift("Ada");
  expect(document.querySelector("[data-ghost]")!.textContent).toContain("Ada");
  await dragTo(above("Eve"));
  expect(gap()?.closest("[data-stage]")).toBe(lane("talks"));
  expect(gap()?.nextElementSibling?.contains(at("Eve"))).toBe(true);
  // Nothing is sent before they let go, and the press opens nothing.
  expect(p.puts).toEqual([]);
  drop();
  at("Eve").click();
  await expect.poll(cards).toEqual({ new: "Bea Cy", talks: "Dan Ada Eve" });
  expect(p.now.place).toBe("crm-deals");
  await said("Ada moved to Talks");
  expect(p.puts).toEqual([
    [
      {
        ...{ kind: "deal", id: idOf("Ada"), place: { below: idOf("Dan") } },
        edit: [{ field: "stage", saw: "new", want: "talks" }],
      },
    ],
  ]);
  await expect.element(card("Ada")).toHaveFocus();
  await userEvent.keyboard("{Control>}z{/Control}");
  await expect.poll(cards).toEqual({ new: "Ada Bea Cy", talks: "Dan Eve" });
  await said("Undone: moved Ada");
});

it("says only the last of several undos", async () => {
  await open({ deals: five });
  (card("Ada").element() as HTMLElement).focus();
  await userEvent.keyboard("{Shift>}{ArrowRight}{/Shift}");
  await said("Ada moved to Talks");
  (card("Bea").element() as HTMLElement).focus();
  await userEvent.keyboard("{Shift>}{ArrowRight}{/Shift}");
  await said("Bea moved to Talks");
  await userEvent.keyboard("{Control>}z{/Control}");
  await said("Undone: moved Bea");
  await userEvent.keyboard("{Control>}z{/Control}");
  await said("Undone: moved Ada");
  await expect.element(page.getByText("Undone: moved Bea")).not.toBeInTheDocument();
});

it("moves nothing under a card that somebody holds, and then says who was first", async () => {
  const p = await open({ deals: five });
  await expect.element(card("Ada")).toBeVisible();
  await lift("Ada");
  await dragTo(above("Dan"));
  const before = document.querySelector("[aria-label=Pipeline]")!.innerHTML;
  await p.moves("Nora Berg", idOf("Bea"), "talks");
  await p.moves("Nora Berg", idOf("Ada"), "won");
  await new Promise((go) => setTimeout(go, 2500));
  expect(document.querySelector("[aria-label=Pipeline]")!.innerHTML).toBe(before);
  drop();
  await said("Nora Berg moved Ada to Signed");
  await expect.poll(cards).toEqual({ new: "Cy", talks: "Bea Dan Eve" });
  await page.getByRole("button", { name: "Move to Talks" }).click();
  await said("Ada is open again");
  await expect.poll(cards).toEqual({ new: "Cy", talks: "Bea Ada Dan Eve" });
});

it("puts a card back with Escape, and lifts it neither from a button nor with the other one", async () => {
  const p = await open({ deals: five });
  await expect.element(card("Ada")).toBeVisible();
  await lift("Ada");
  await dragTo(above("Eve"));
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => document.querySelector("[data-ghost]")).toBeNull();
  drop();
  // The button was let go outside of the window.
  await lift("Ada");
  await dragTo(above("Eve"), { buttons: 0 });
  await expect.poll(() => document.querySelector("[data-ghost]")).toBeNull();
  await lift("Ada", { button: 2 });
  expect(document.querySelector("[data-ghost]")).toBeNull();
  const more = page.getByRole("button", { name: "More for Ada" }).element();
  fire("pointerdown", middle(more), more);
  await dragTo(above("Eve"));
  expect(document.querySelector("[data-ghost]")).toBeNull();
  expect([p.puts, cards()]).toEqual([[], { new: "Ada Bea Cy", talks: "Dan Eve" }]);
});

it("lifts a card under a finger that rests, and scrolls under one that moves", async () => {
  await open({ deals: five });
  await expect.element(card("Ada")).toBeVisible();
  const finger = { pointerType: "touch" };
  // A slow frame could turn the start of a scroll into a long press.
  const from = middle(at("Ada"), 0.8);
  press("Ada", finger);
  await dragTo([from[0]!, from[1]! + 20], finger);
  await new Promise((go) => setTimeout(go, 320));
  expect(document.querySelector("[data-ghost]")).toBeNull();
  drop(finger);
  press("Ada", finger);
  const menu = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
  at("Ada").dispatchEvent(menu);
  expect(menu.defaultPrevented).toBe(true);
  const pressed = at("Ada");
  await expect.poll(() => document.querySelector("[data-ghost]")).not.toBeNull();
  // Without what it pressed, the browser scrolls under the finger and ends the drag.
  expect(pressed.isConnected).toBe(true);
  expect(page.getByRole("menu").query()).toBeNull();
  await dragTo(above("Dan"), finger);
  drop(finger);
  await expect.poll(cards).toEqual({ new: "Bea Cy", talks: "Ada Dan Eve" });
});

it("moves all that are ticked as one, with the one under the pointer first", async () => {
  const p = await open({ deals: five });
  for (const name of ["Ada", "Cy", "Dan"]) {
    at(name).focus();
    await userEvent.keyboard("x");
  }
  await said("3 selected");
  await lift("Cy");
  expect(document.querySelector("[data-ghost]")!.lastElementChild!.textContent).toBe("3");
  await dragTo(middle(lane("talks"), 0.9));
  drop();
  await expect.poll(cards).toEqual({ new: "Bea", talks: "Eve Cy Ada Dan" });
  await said("2 deals moved to Talks");
  expect(p.puts.length).toBe(1);
  await expect.element(card("Dan")).toHaveAttribute("data-ticked");
  // A filter hides what is ticked, and nobody changes what they do not see.
  await userEvent.keyboard("{Control>}f{/Control}eve");
  await expect.poll(cards).toEqual({ new: "", talks: "Eve" });
  await expect.element(page.getByText("3 selected")).not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  await said("3 selected");
  await page.getByRole("button", { name: "Select all 5" }).click();
  await said("5 selected");
  await page.getByRole("button", { name: "Clear the selection" }).click();
  await expect.element(page.getByText("5 selected")).not.toBeInTheDocument();
});

it("keeps the order of a sorted board, and moves a card where its value puts it", async () => {
  const p = await open({ deals: five });
  await expect.element(card("Ada")).toBeVisible();
  await page.getByRole("button", { name: "Sort", exact: true }).click();
  await page.getByRole("option", { name: "Expected close" }).click();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => p.boards.at(-1)?.sort?.length).toBe(1);
  await lift("Ada");
  await dragTo(above("Cy"));
  drop();
  await expect.poll(() => document.querySelector("[data-ghost]")).toBeNull();
  expect(p.puts).toEqual([]);
  at("Ada").focus();
  await userEvent.keyboard("{Shift>}{ArrowDown}{/Shift}");
  expect(heard()?.textContent).toBe("This board is sorted, so cards keep that order");
  await userEvent.keyboard("{Shift>}{ArrowRight}{/Shift}");
  await expect.poll(() => p.puts.length).toBe(1);
  expect(p.puts[0]![0]).not.toHaveProperty("place");
});

it("moves cards with the keys alone, and says where they are", async () => {
  const p = await open({ deals: five });
  at("Ada").focus();
  await userEvent.keyboard("{Shift>}j{ArrowDown}{/Shift}");
  await expect.poll(cards).toEqual({ new: "Bea Cy Ada", talks: "Dan Eve" });
  expect(heard()?.textContent).toBe("Ada, place 3 of 3 in New");
  await expect.element(card("Ada")).toHaveFocus();
  await userEvent.keyboard("{Shift>}{ArrowDown}{ArrowRight}{/Shift}");
  await expect.poll(cards).toEqual({ new: "Bea Cy", talks: "Ada Dan Eve" });
  expect(heard()?.textContent).toBe("Ada moved to Talks");
  await expect.element(card("Ada")).toHaveFocus();
  expect(p.puts.length).toBe(3);
  await userEvent.keyboard("{Control>}z{/Control}");
  await expect.poll(cards).toEqual({ new: "Bea Cy Ada", talks: "Dan Eve" });
  await userEvent.keyboard("{Control>}z{/Control}");
  await expect.poll(cards).toEqual({ new: "Bea Ada Cy", talks: "Dan Eve" });
});

it("moves a card, gives it to somebody and deletes it from its menu", async () => {
  const member = { account_id: "teo", name: "Teo Marin", username: "teo", role: "editor" };
  const p = await open({ deals: five, members: [member] });
  await page.getByRole("button", { name: "More for Ada" }).click();
  await page.getByRole("menuitem", { name: "Move to" }).click();
  // Neither the stage in which it is, nor the ends, which stand in the menu itself.
  const goals = page.getByRole("menu", { name: "Move to" }).getByRole("menuitem");
  await expect.element(goals).toHaveTextContent("Talks");
  await page.getByRole("menuitem", { name: "Talks" }).click();
  await expect.poll(cards).toEqual({ new: "Bea Cy", talks: "Ada Dan Eve" });
  await expect.element(card("Ada")).toHaveFocus();
  expect(p.puts[0]![0]).not.toHaveProperty("place");
  await page.getByRole("button", { name: "More for Ada" }).click();
  await page.getByRole("menuitem", { name: "Owner" }).click();
  await expect.element(page.getByRole("menuitem", { name: "Teo Marin" })).toBeVisible();
  await userEvent.keyboard("{Escape}{Escape}");
  expect(page.getByRole("menuitem", { name: "Delete" }).query()).toBeNull();
});

it("tells whoever only looks, and leaves what ended in its order", async () => {
  await open({ deals: five, canEdit: false });
  at("Ada").focus();
  await userEvent.keyboard("{Shift>}{ArrowRight}{/Shift}");
  await expect
    .element(page.getByRole("dialog", { name: /^You can look at everything here/ }))
    .toBeVisible();
  await lift("Ada");
  expect(document.querySelector("[data-ghost]")).toBeNull();
});

it("wins a deal in an open column of what is won, and opens one again that ended", async () => {
  const p = await open({ deals: [...all, ...five] });
  await page.getByRole("button", { name: "Open Signed" }).click();
  await expect.element(card("Berg")).toBeVisible();
  await lift("Ada");
  await dragTo(above("Berg"));
  // What has ended has no order by hand.
  expect(gap()).toBeNull();
  drop();
  await said("Ada said yes");
  expect(p.puts[0]![0]).not.toHaveProperty("place");
  await lift("Berg");
  await dragTo(above("Dan"));
  drop();
  await said("Berg, starter is open again");
  await expect.element(card("Berg").getByText("Today")).toBeVisible();
});

it("keeps a move that is not saved where it was dropped, and marks it", async () => {
  const p = await open({ deals: five });
  await expect.element(card("Ada")).toBeVisible();
  p.offline(true);
  await lift("Ada");
  await dragTo(above("Dan"));
  drop();
  await expect.element(card("Ada").getByText("Not saved")).toBeInTheDocument();
  expect(cards()).toEqual({ new: "Bea Cy", talks: "Ada Dan Eve" });
  p.offline(false);
  await p.other(five);
  await said("Ada moved to Talks");
  await expect.element(card("Ada").getByText("Not saved")).not.toBeInTheDocument();
});

it("goes on with the next card when the one with the keyboard is gone", async () => {
  const p = await open({ deals: five });
  at("Ada").focus();
  await p.other(five.filter(({ name }) => name !== "Ada"));
  await expect.poll(cards).toEqual({ new: "Bea Cy", talks: "Dan Eve" });
  await expect.element(card("Bea")).toHaveFocus();
});

it("shows the stages over the menu on a phone, where there is no room beside it", async () => {
  await open({ deals: five });
  await page.viewport(390, 844);
  await page.getByRole("button", { name: "More for Ada" }).click();
  await page.getByRole("menuitem", { name: "Move to" }).click();
  const talks = page.getByRole("menuitem", { name: "Talks" });
  await expect.element(talks).toBeVisible();
  const [x, y] = middle(talks.element()) as [number, number];
  await expect.poll(() => talks.element().contains(document.elementFromPoint(x, y))).toBe(true);
});

import { Dialog } from "@base-ui/react/dialog";
import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { FormWindow } from "@/components/form-window";
import { AlertDialog, AlertDialogContent, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Scrim, Window } from "@/components/window";
import { ShelfPage, ShelfWindow } from "@/features/blocks/shelf";
import "@/styles/globals.css";

const root = document.documentElement;
afterEach(() => {
  delete root.dataset["theme"];
  root.style.fontSize = "";
});

const place = (role: "dialog" | "alertdialog", name: string) =>
  page.getByRole(role, { name }).element().getBoundingClientRect();
/** How dark each layer over the page is, the lowest first. */
const layers = () =>
  [...document.querySelectorAll(".scrim")].map((scrim) =>
    Number(/([\d.]+)\)$/.exec(getComputedStyle(scrim).backgroundColor)?.[1]),
  );

function Listed({ rows }: { rows: number }) {
  return (
    <Dialog.Root open>
      <Dialog.Portal>
        <Scrim />
        <Window aria-label="Apps">
          <div data-testid="list" className="min-h-0 flex-1 overflow-y-auto">
            <div style={{ height: rows * 40 }} />
          </div>
          <button type="button">Add</button>
        </Window>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

it("keeps a window with a list where it is, however much is in it", async () => {
  await page.viewport(1200, 800);
  const { rerender } = await render(<Listed rows={60} />);
  const { top, bottom, left, right } = place("dialog", "Apps");
  expect(top + bottom).toBeCloseTo(800, 0);
  expect(left + right).toBeCloseTo(1200, 0);
  await rerender(<Listed rows={0} />);
  expect(place("dialog", "Apps")).toMatchObject({ top, bottom });
});

describe.each([
  ["a very low browser window", 900, 220, ""],
  ["large text", 900, 480, "32px"],
])("in %s", (_, width, height, fontSize) => {
  it("fits a list, a form and a question, and scrolls them", async () => {
    root.style.fontSize = fontSize;
    await page.viewport(width, height);
    const tall = <div className="h-200 shrink-0" />;
    const list = await render(<Listed rows={60} />);
    const scrolls = page.getByTestId("list").element();
    expect(scrolls.clientHeight).toBeGreaterThan(60);
    expect(scrolls.scrollHeight).toBeGreaterThan(scrolls.clientHeight);
    const add = page.getByRole("button", { name: "Add" }).element().getBoundingClientRect();
    expect(add.bottom).toBeLessThanOrEqual(place("dialog", "Apps").bottom);
    expect(place("dialog", "Apps").top).toBeGreaterThanOrEqual(0);
    await list.unmount();
    await render(
      <Dialog.Root open>
        <Dialog.Portal>
          <FormWindow title="Edit Sales">
            {tall}
            <AlertDialog open>
              <AlertDialogContent>
                <AlertDialogTitle>Leave?</AlertDialogTitle>
                {tall}
              </AlertDialogContent>
            </AlertDialog>
          </FormWindow>
        </Dialog.Portal>
      </Dialog.Root>,
    );
    for (const selector of ['[role="dialog"]', '[role="alertdialog"]']) {
      const window = document.querySelector(selector)!;
      const { top, bottom } = window.getBoundingClientRect();
      expect(top).toBeGreaterThan(0);
      expect(top + bottom).toBeCloseTo(height, 0);
      expect(window.scrollHeight).toBeGreaterThan(window.clientHeight);
    }
  });
});

// What stands over and under the list takes most of a low window: what is off the rail, and what
// became of the last press.
it.each([
  [900, 360, "30dvh"],
  [390, 420, "30dvh"],
  [900, 700, "3rem"],
])("keeps the apps and the button in reach at %i by %i", async (width, height, taken) => {
  await page.viewport(width, height);
  await render(
    <Dialog.Root open>
      <Dialog.Portal>
        <ShelfWindow isForm={false}>
          <ShelfPage
            title="Add a block"
            top={<div style={{ height: `calc(${taken} + 3rem)` }} />}
            foot={
              <>
                <div className="w-full" style={{ height: taken }} />
                <button type="button">Add 2 apps</button>
              </>
            }
          >
            <div style={{ height: 900 }} />
          </ShelfPage>
        </ShelfWindow>
      </Dialog.Portal>
    </Dialog.Root>,
  );
  const window = place("dialog", "Add a block");
  const list = document.querySelector("[data-scroll]")!;
  expect(list.clientHeight).toBeGreaterThan(90);
  for (const element of [list, page.getByRole("button", { name: "Add 2 apps" }).element()]) {
    element.scrollIntoView({ block: "nearest" });
    const { top, bottom } = element.getBoundingClientRect();
    expect(top).toBeGreaterThanOrEqual(window.top - 1);
    expect(bottom).toBeLessThanOrEqual(window.bottom + 1);
  }
  // With room for all of it, only the list scrolls.
  const box = list.parentElement!;
  expect(box.scrollHeight > box.clientHeight).toBe(height < 700);
});

it("fills a phone from edge to edge", async () => {
  await page.viewport(390, 700);
  await render(<Listed rows={1} />);
  expect(place("dialog", "Apps")).toMatchObject({ top: 0, left: 0, width: 390, height: 700 });
});

// The window is as light as its question, so the shade over a page is too faint for it.
it.each([
  ["light", 0.2, 0.45],
  ["dark", 0.5, 0.6],
])("dims a window clearly under its question in %s", async (theme, app, over) => {
  root.dataset["theme"] = theme;
  await page.viewport(1200, 800);
  const question = (
    <AlertDialog open>
      <AlertDialogContent>
        <AlertDialogTitle>Leave?</AlertDialogTitle>
      </AlertDialogContent>
    </AlertDialog>
  );
  const alone = await render(question);
  expect(layers()).toEqual([app]);
  await alone.unmount();
  await render(
    <Dialog.Root open>
      <Dialog.Portal>
        <Scrim />
        <Window aria-label="Settings">{question}</Window>
      </Dialog.Portal>
    </Dialog.Root>,
  );
  expect(layers()).toEqual([app, over]);
});

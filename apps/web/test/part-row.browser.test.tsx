import { useState } from "react";
import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { PartRow } from "@/features/records/part-row";
import "@/styles/globals.css";

const names = ["Overview", "Details", "Activity", "Contacts", "Emails", "Notes", "Tasks", "Files"];
const tabs = () => page.getByRole("tab").elements();
const shown = () => tabs().map((tab) => tab.textContent);
const open = () => page.getByRole("tab", { selected: true });
const more = (count: number) => page.getByRole("button", { name: `${String(count)} more tabs` });

/** A record with many parts, in so much room. */
async function show(width: number) {
  function Row({ width, contacts }: { width: number; contacts: number }) {
    const [open, choose] = useState("Overview");
    const parts = names.map((name) => ({
      ...{ name, shows: null },
      count: name === "Contacts" && <span>{contacts}</span>,
    }));
    return (
      <div style={{ width }}>
        <PartRow {...{ parts, open, choose }} id="open" label="Parts" className="px-5" />
        <div id="open">{open} is open</div>
      </div>
    );
  }
  const { rerender } = await render(<Row width={width} contacts={14} />);
  return (width: number, contacts = 14) => rerender(<Row {...{ width, contacts }} />);
}
/** Nothing in the row is cut off. */
const allFit = () => {
  const row = tabs()[0]!.parentElement!.parentElement!;
  const end = row.getBoundingClientRect().right - parseFloat(getComputedStyle(row).paddingRight);
  const last = [...row.querySelectorAll("button")].at(-1)!;
  return last.getBoundingClientRect().right <= end + 0.5;
};

it("puts the parts that do not fit behind a button, and follows the room and the numbers", async () => {
  const again = await show(1000);
  expect(shown()).toEqual(names.map((name) => (name === "Contacts" ? "Contacts14" : name)));
  expect(page.getByRole("button", { name: /more tabs/ }).query()).toBeNull();
  await again(400);
  await expect.element(more(4)).toHaveTextContent("4 more");
  expect(shown()).toEqual(["Overview", "Details", "Activity", "Contacts14"]);
  expect(allFit()).toBe(true);
  await again(400, 1_000_000_000);
  await expect.element(more(5)).toBeVisible();
  expect(allFit()).toBe(true);
  await again(60);
  await expect.poll(shown).toEqual(["Overview"]);
});

it("brings the part that somebody chooses in the menu into the row, and goes on from it", async () => {
  await show(400);
  await more(4).click();
  const items = page.getByRole("menuitem");
  await expect.element(items.first()).toBeVisible();
  expect(items.elements().map((item) => item.textContent)).toEqual(names.slice(4));
  await page.getByRole("menuitem", { name: "Tasks" }).click();
  await expect.element(open()).toHaveTextContent("Tasks");
  expect(shown()).toEqual(["Overview", "Details", "Activity", "Tasks"]);
  expect(allFit()).toBe(true);
  await expect.element(open()).toHaveFocus();
  // What made room for it is in the menu now, with its number.
  await more(4).click();
  await expect.element(page.getByRole("menuitem", { name: "Contacts 14" })).toBeVisible();
  // Whoever only looked stays on the button.
  await userEvent.keyboard("{Escape}");
  await expect.element(more(4)).toHaveFocus();
  await userEvent.keyboard("{Enter}{ArrowDown}{Enter}");
  await expect.element(open()).toHaveFocus();
});

it("leads through all parts with the arrow keys, also through those behind the button", async () => {
  await show(400);
  (open().element() as HTMLElement).focus();
  for (const name of names.slice(1)) {
    await userEvent.keyboard("{ArrowRight}");
    await expect.element(open()).toHaveAccessibleName(name === "Contacts" ? "Contacts 14" : name);
    await expect.element(open()).toHaveFocus();
    expect(allFit()).toBe(true);
  }
  // There is no other after the last one.
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(open()).toHaveTextContent("Files");
  for (const _ of names.slice(1)) await userEvent.keyboard("{ArrowLeft}");
  await expect.element(open()).toHaveTextContent("Overview");
  await expect.element(open()).toHaveFocus();
});

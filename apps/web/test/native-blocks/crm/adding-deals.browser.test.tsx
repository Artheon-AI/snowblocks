import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";

import { all, id, open } from "./deals-around";

const point = { version: 1 };
const berg = { ...point, kind: "company", id: id(900), name: "Berg" };
const linked = [
  berg,
  { ...point, kind: "company", id: id(901), name: "Bergen Rail" },
  {
    ...{ ...point, kind: "contact", id: id(910), name: "Ada Bergman", first_name: "Ada" },
    ...{ companies: [{ id: berg.id }], main_company: berg.id },
  },
  { ...point, kind: "contact", id: id(911), name: "Bo Vik", first_name: "Bo" },
];
const theirs = { ...all[0]!, id: id(20), name: "Berg, starter", company: { id: berg.id } };
const form = page.getByRole("form", { name: "New deal in Talks" });
const who = form.getByRole("combobox", { name: "Company or contact" });
const options = () =>
  form
    .getByRole("option")
    .elements()
    .map((one) => one.textContent);
const column = (name: string) => page.getByRole("region", { name });
const talks = () =>
  [...document.querySelectorAll("[data-stage=talks] [data-card]")].map((one) =>
    one.getAttribute("aria-label"),
  );

it("adds one deal after the other at the top of a column, by the keys alone", async () => {
  const p = await open({ deals: [theirs, ...all], linked });
  await page.getByRole("button", { name: "Add to Talks" }).click();
  await expect.element(who).toHaveFocus();
  expect(form.getByRole("textbox").query()).toBeNull();
  await expect.element(form.getByRole("button", { name: "Add" })).toBeDisabled();
  // The beginnings of the words count, companies come first, and nobody has exactly this name.
  await userEvent.keyboard("ber");
  await expect
    .poll(options)
    .toEqual(["BBerg", "BBergen Rail", "AAda BergmanBerg", "New company “ber”"]);
  await userEvent.keyboard("g");
  await expect.poll(options).toEqual(["BBerg", "BBergen Rail", "AAda BergmanBerg"]);
  // A contact brings their company along.
  await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
  await expect.element(form.getByRole("button", { name: "Not Berg" })).toBeVisible();
  await expect.element(form.getByRole("button", { name: /^Already open.*starter/ })).toBeVisible();
  await expect.element(form.getByRole("textbox", { name: "What it is about" })).toHaveFocus();
  await userEvent.keyboard("Pilot{Tab}600 a month GBP");
  await expect.element(form.getByRole("combobox", { name: "Currency" })).toHaveTextContent("GBP▼");
  await expect.element(form.getByText("£7,200, £600 a month for 12 months")).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect.element(who).toHaveFocus();
  await userEvent.keyboard("Fjell");
  await form.getByRole("option", { name: "New company “Fjell”" }).click();
  await expect.element(form.getByText("New", { exact: true })).toBeVisible();
  await userEvent.keyboard("{Enter}");
  // The one before has its own message, which is still there.
  const message = page.getByRole("dialog", { name: "Fjell is on the board" });
  await expect.element(message.getByRole("button", { name: "Undo" })).toBeVisible();
  expect(p.adds.map(({ all }) => all.map(({ add }) => add))).toEqual([
    [
      {
        ...{ name: "Berg, Pilot", stage: "talks", company: { id: berg.id } },
        ...{ contacts: [{ id: id(910) }] },
        value: { currency: "GBP", monthly: "600", months: 12 },
      },
    ],
    [{ stage: "talks", company: { new: "Fjell" } }],
  ]);
  await expect.poll(() => talks().length).toBe(2);
  await userEvent.keyboard("{Escape}");
  await expect.element(form).not.toBeInTheDocument();
  await expect.element(page.getByRole("button", { name: "Add to Talks" })).toHaveFocus();
});

it("refuses an amount that is none, and keeps what the server did not take", async () => {
  let answer: "silent" | undefined = "silent";
  const p = await open({ linked, refuses: () => answer });
  // The empty column says how to begin.
  await column("Talks").getByRole("button", { name: "New deal", exact: true }).click();
  await userEvent.keyboard("bo vik");
  await expect.poll(options).toEqual(["BBo Vik"]);
  await userEvent.keyboard("{Enter}Pilot{Tab}a lot{Enter}");
  const value = form.getByRole("textbox", { name: "Value" });
  await expect.element(value).toHaveAttribute("aria-invalid", "true");
  await expect.element(value).toHaveFocus();
  expect(p.adds).toEqual([]);
  await userEvent.clear(value);
  await userEvent.keyboard("900{Enter}");
  // It is not lost, and the form is free for the next one meanwhile.
  await expect.element(form.getByRole("alert").getByText(/^Could not confirm/)).toBeVisible();
  await expect.element(who).toHaveFocus();
  answer = undefined;
  await form.getByRole("button", { name: "Try again" }).click();
  await expect.element(form.getByRole("alert")).not.toBeInTheDocument();
  // The same save again, so nothing is there twice.
  expect(new Set(p.adds.map(({ operation }) => operation)).size).toBe(1);
  expect(p.adds).toHaveLength(2);
  await expect.poll(() => talks().length).toBe(1);
});

it("goes on in the window with what the form has, and says there what is missing", async () => {
  const p = await open({ linked });
  await page.getByRole("button", { name: "Add to Talks" }).click();
  await userEvent.keyboard("bo vik");
  await expect.poll(options).toEqual(["BBo Vik"]);
  await userEvent.keyboard("{Enter}Pilot{Tab}900");
  await form.getByRole("button", { name: "More" }).click();
  const dialog = page.getByRole("dialog", { name: "New deal" });
  await expect.element(form).not.toBeInTheDocument();
  await expect.element(dialog.getByLabelText("What it is about")).toHaveValue("Pilot");
  await expect.element(dialog.getByLabelText("One-off")).toHaveValue("900");
  await expect.element(dialog.getByLabelText("Stage")).toHaveTextContent("Talks");
  // The window goes with the contact alone, and not without anybody.
  await dialog.getByLabelText("Contacts").click();
  await page.getByRole("option", { name: /^Bo Vik/ }).click();
  await userEvent.keyboard("{Escape}");
  await dialog.getByRole("button", { name: "Add deal" }).click();
  await expect.element(dialog.getByText("Choose a company or a contact.")).toBeVisible();
  await dialog.getByRole("combobox", { name: "Company" }).click();
  await userEvent.keyboard("berg");
  await page.getByRole("option", { name: /^Berg$/ }).click();
  // One that is lost says why.
  await dialog.getByLabelText("Stage").click();
  await page.getByRole("option", { name: "Lost" }).click();
  await dialog.getByRole("button", { name: "Add deal" }).click();
  await expect.element(dialog.getByText("Choose a reason.")).toBeVisible();
  await dialog.getByText("Price", { exact: true }).click();
  await dialog.getByRole("button", { name: "Add deal" }).click();
  await expect.element(page.getByText("Berg has a new deal")).toBeVisible();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(p.adds.at(-1)!.all[0]!.add).toEqual({
    ...{ name: "Berg, Pilot", stage: "lost", lost_because: "price" },
    ...{ company: { id: berg.id }, value: { currency: "EUR", once: "900" } },
  });
});

it("begins with what the filters ask for, and opens with N", async () => {
  await open({ linked });
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("option", { name: "Stage" }).click();
  await page.getByRole("option", { name: "Talks" }).click();
  await userEvent.keyboard("{Escape}{Escape}");
  await userEvent.keyboard("n");
  const dialog = page.getByRole("dialog", { name: "New deal" });
  await expect.element(dialog.getByLabelText("Stage")).toHaveTextContent("Talks");
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
});

it("keeps what is typed in another column, in a folded one and in one that is gone", async () => {
  await open({ linked });
  await page.getByRole("button", { name: "Add to Talks" }).click();
  await userEvent.keyboard("bo vik");
  await expect.poll(options).toEqual(["BBo Vik"]);
  await userEvent.keyboard("{Enter}Pilot{Tab}900 GBP");
  await page.getByRole("button", { name: "Add to New" }).click();
  const other = page.getByRole("form", { name: "New deal in New" });
  await expect.element(form).not.toBeInTheDocument();
  await expect.element(other.getByRole("button", { name: "Not Bo Vik" })).toBeVisible();
  await expect.element(other.getByRole("textbox", { name: "Value" })).toHaveValue("900 GBP");
  await page.getByRole("button", { name: "More for New" }).click();
  await page.getByRole("menuitem", { name: "Collapse" }).click();
  await expect.element(other).not.toBeInTheDocument();
  await page.getByRole("button", { name: /^Expand New/ }).click();
  await expect.element(other.getByLabelText("What it is about")).toHaveValue("Pilot");
  // Whoever gives it up begins with an empty one.
  await other.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Add to New" }).click();
  await expect.element(other.getByRole("combobox")).toHaveValue("");
});

it("keeps what is typed while somebody looks at another deal", async () => {
  await open({ linked });
  await page.getByRole("button", { name: "Add to Talks" }).click();
  await userEvent.keyboard("bo vik");
  await expect.poll(options).toEqual(["BBo Vik"]);
  await userEvent.keyboard("{Enter}Pilot{Tab}900 GBP");
  // Beside its next step, which takes a press of its own.
  await page
    .getByRole("article")
    .first()
    .click({ position: { x: 100, y: 16 } });
  await expect.element(page.getByRole("tab", { name: "Overview" })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await page.getByRole("button", { name: "Add to Talks" }).click();
  await expect.element(form.getByRole("button", { name: "Not Bo Vik" })).toBeVisible();
  await expect.element(form.getByLabelText("What it is about")).toHaveValue("Pilot");
  await expect.element(form.getByRole("textbox", { name: "Value" })).toHaveValue("900 GBP");
});

it("brings a new card into sight in a column that somebody scrolled", async () => {
  const many = Array.from({ length: 15 }, (_, at) => ({
    ...{ ...all[1]!, id: id(at + 30), name: `Deal ${String(at)}`, stage: "talks" },
  }));
  await open({ deals: many, linked });
  const last = () => document.querySelector<HTMLElement>("[data-card][aria-label^='Deal 14,']");
  await userEvent.click(page.getByRole("article", { name: /^Deal 0,/ }), {
    modifiers: ["ControlOrMeta"],
  });
  const box = document.querySelector("[data-card][aria-label^='Deal 0,']")!.closest("[data-id]")!;
  const column = (function scrolls(part: Element): Element {
    return part.scrollHeight > part.clientHeight + 9 && getComputedStyle(part).overflowY === "auto"
      ? part
      : scrolls(part.parentElement!);
  })(box);
  await expect.poll(() => (column.scrollTo({ top: 99_999 }), last())).toBeTruthy();
  await page.getByRole("button", { name: "Add to Talks" }).click();
  await userEvent.keyboard("bo vik");
  await expect.poll(options).toEqual(["BBo Vik"]);
  await userEvent.keyboard("{Enter}Pilot{Enter}");
  await expect.element(page.getByText("Bo Vik is on the board")).toBeVisible();
  const { top, bottom } = column.getBoundingClientRect();
  await expect
    .poll(() => {
      const card = document.querySelector("[data-card][aria-label^='Bo Vik, Pilot,']");
      const at = card?.getBoundingClientRect();
      return !!at && at.top >= top && at.bottom <= bottom;
    })
    .toBe(true);
  await expect.element(who).toHaveFocus();
});

it("says what a win says of a deal that is added as won, and goes on beside the page", async () => {
  await open({ linked });
  await page.getByText("Pipeline").first().click();
  await userEvent.keyboard("n");
  const dialog = page.getByRole("dialog", { name: "New deal" });
  await dialog.getByRole("combobox", { name: "Company" }).click();
  await userEvent.keyboard("berg");
  await page.getByRole("option", { name: /^Berg$/ }).click();
  await dialog.getByLabelText("One-off").fill("900");
  await dialog.getByLabelText("Stage").click();
  await page.getByRole("option", { name: "Signed" }).click();
  await dialog.getByRole("button", { name: "Add deal" }).click();
  await expect.element(page.getByText("Berg said yes")).toBeVisible();
  await expect.element(page.getByText("Berg is a customer now.")).toBeVisible();
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.poll(() => document.activeElement?.matches("[data-peek]")).toBe(true);
});

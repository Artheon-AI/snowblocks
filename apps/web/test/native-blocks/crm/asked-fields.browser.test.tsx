import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";

import type { Field, PutProblem } from "@/sync/records/types";
import { own } from "../../own-fields";
import { id, open } from "./deals-around";

const berg = { version: 1, kind: "company", id: id(900), name: "Berg" };
const dialog = page.getByRole("dialog", { name: "New deal" });
const add = dialog.getByRole("button", { name: "Add deal" });
const asked = (...all: Field[]) => all.map((one) => ({ ...one, ask: true }));

/** The window for a new deal with Berg. */
async function begin(
  fields: Field[],
  refuses?: NonNullable<Parameters<typeof open>[0]>["refuses"],
) {
  const p = await open({ linked: [berg], own: fields, ...(refuses && { refuses }) });
  await page.getByText("Pipeline").first().click();
  await userEvent.keyboard("n");
  await dialog.getByRole("combobox", { name: "Company" }).click();
  await userEvent.keyboard("berg");
  await page.getByRole("option", { name: /^Berg$/ }).click();
  return p;
}

it("asks for the fields that the team wants, and says what it understood", async () => {
  const fields = asked(own("number", "Seats"), own("several", "Markets"), own("yes_no", "Pilot"));
  const p = await begin([...fields, own("text", "Nickname")]);
  await expect.element(dialog.getByLabelText("Nickname")).not.toBeInTheDocument();
  const seats = dialog.getByLabelText("Seats");
  await seats.fill("a few");
  await add.click();
  await expect.element(dialog.getByText("This is not a number.")).toBeVisible();
  await expect.element(seats).toHaveFocus();
  expect(p.adds).toEqual([]);
  await seats.fill("18k");
  await dialog.getByLabelText("Markets").click();
  await expect.element(seats).toHaveValue("18,000");
  await page.getByRole("option", { name: "North" }).click();
  await page.getByRole("option", { name: "West" }).click();
  await userEvent.keyboard("{Escape}");
  await dialog.getByLabelText("Pilot").click();
  await page.getByRole("option", { name: "No", exact: true }).click();
  await add.click();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(p.adds[0]!.all[0]!.add).toMatchObject({
    ...{ "own.number": 18_000, "own.several": ["north", "west"], "own.yes_no": false },
  });
});

it("adds options with the record that needs them, and says there who removed one", async () => {
  const fields = asked(own("several", "Markets"), own("choice", "Level"));
  const p = await begin(fields, ([deal]) => {
    if (deal!.add["own.choice"] !== "south") return undefined;
    fields[1] = {
      ...fields[1]!,
      options: [{ id: "south", name: "South", colour: "blue", removed: true }],
    } as (typeof fields)[number];
    const about = { at: 0, id: deal!.id, kind: "deal", field: "own.choice", want: "south" };
    return { problem: "invalid", problems: [{ ...about, reason: "removed" } as PutProblem] };
  });
  await dialog.getByLabelText("Markets").click();
  await userEvent.keyboard("East{Enter}nor{Enter}{Escape}");
  await dialog.getByLabelText("Level").click();
  await userEvent.keyboard("sou{Enter}");
  // Nora is an Admin, and still adds no stage here.
  await dialog.getByLabelText("Stage").click();
  await userEvent.keyboard("Trial");
  await expect.element(page.getByText("No matches")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog.getByLabelText("Stage")).toHaveTextContent("New");
  expect(p.adds).toEqual([]);
  await add.click();
  await expect.element(dialog.getByText("Somebody removed South")).toBeVisible();
  await dialog.getByLabelText("Level").click();
  expect(page.getByRole("option", { name: "South" }).elements()).toEqual([]);
  await userEvent.keyboard("Silver{Enter}");
  await add.click();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(p.adds.at(-1)!.all[0]!.add).toMatchObject({
    ...{ "own.several": [{ new: "East" }, "north"], "own.choice": { new: "Silver" } },
  });
});

it("keeps the line of a field that somebody deletes, and adds everything else", async () => {
  const fields = asked(own("text", "Rival"), own("number", "Seats"));
  const p = await begin(fields);
  await dialog.getByLabelText("Rival").fill("Shiftly");
  await dialog.getByLabelText("Seats").fill("12");
  fields.shift();
  await p.hearsOfFields();
  await expect
    .element(dialog.getByText("Somebody deleted the field Rival. What you typed is not saved."))
    .toBeVisible();
  await expect.element(dialog.getByLabelText("Rival")).toHaveValue("Shiftly");
  await add.click();
  await expect.element(dialog).not.toBeInTheDocument();
  const said = p.adds.at(-1)!.all[0]!.add;
  expect(said).toMatchObject({ "own.number": 12 });
  expect(said).not.toHaveProperty(["own.text"]);
});

it("says so when it hears of that only from the refusal", async () => {
  const fields = asked(own("text", "Rival"), own("number", "Seats"));
  const p = await begin(fields, ([deal]) => {
    if (fields.length > 1 || !("own.text" in deal!.add)) return undefined;
    const problem = { at: 0, id: deal!.id, kind: "deal", field: "own.text", reason: "unknown" };
    return { problem: "invalid", problems: [problem as PutProblem] };
  });
  await dialog.getByLabelText("Rival").fill("Shiftly");
  fields.shift();
  await add.click();
  await expect
    .element(dialog.getByText("Somebody deleted the field Rival. What you typed is not saved."))
    .toBeVisible();
  await expect.element(dialog.getByLabelText("Rival")).toHaveValue("Shiftly");
  await add.click();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(p.adds).toHaveLength(2);
});

it("offers every field of the team on the cards, and remembers one that comes back", async () => {
  const fields = [own("text", "Rival"), own("number", "Seats")];
  const p = await open({ own: fields });
  await page.getByRole("button", { name: "What a card shows" }).click();
  await page.getByRole("option", { name: "Rival" }).click();
  const card = page.getByRole("article").first();
  // Its name stands there without a value too.
  await expect.element(card.getByText("Rival")).toBeVisible();
  const [rival] = fields.splice(0, 1);
  await p.hearsOfFields();
  await expect.element(card.getByText("Rival")).not.toBeInTheDocument();
  await page.getByRole("option", { name: "Seats" }).click();
  await expect.element(card.getByText("Seats")).toBeVisible();
  fields.push(rival!);
  await p.hearsOfFields();
  await expect.element(card.getByText("Rival")).toBeVisible();
});

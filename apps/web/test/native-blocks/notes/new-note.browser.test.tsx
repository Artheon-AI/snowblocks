import { beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";

import { partsOfRecord } from "@/features/shell/joined";
import type { RecordData, Writes } from "@/sync/records/types";
import { all, id, open } from "../crm/deals-around";

beforeEach(() => localStorage.clear());

const nordlys = { kind: "company", id: id(900), version: 1, name: "Nordlys", open_deals: "100" };
const press = (keys: string) => userEvent.keyboard(keys);
const dialog = page.getByRole("dialog", { name: "New note" });
const title = dialog.getByRole("textbox", { name: "Title" });
const text = dialog.getByRole("textbox", { name: "Note", exact: true });
const button = (name: string) => dialog.getByRole("button", { name, exact: true });
const said = page.getByText("Note added");

type Answer = Awaited<ReturnType<Writes["write"]>>;
/** A server that adds a note once for each operation, and what it heard. */
function server() {
  const notes = new Map<string, Record<string, unknown>>();
  const operations: string[] = [];
  const is = { answer: undefined as Answer | "silent" | "lost", operations };
  const writes: Writes["write"] = (operation, _, id, what) => {
    operations.push(operation);
    if (is.answer && typeof is.answer === "object") return Promise.resolve(is.answer);
    if (is.answer === "silent") return Promise.resolve(undefined);
    if ("add" in what) notes.set(id, what.add);
    if (is.answer === "lost") return Promise.resolve(undefined);
    return Promise.resolve({ version: 1, revision: 2, mark: "at 2", conflicts: [] });
  };
  const all = () =>
    [...notes].map(
      ([id, one]) => ({ kind: "note", id, version: 1, name: "", ...one }) as RecordData,
    );
  return { ...{ is, writes, notes: all }, added: () => [...notes.values()] };
}
async function begin(more: Parameters<typeof open>[0] = {}) {
  const s = server();
  const p = await open({ linked: [nordlys], writes: s.writes, notes: s.notes, ...more });
  await expect.element(page.getByRole("article").first()).toBeVisible();
  const again = async () => {
    await expect.element(dialog).not.toBeInTheDocument();
    await press("c");
    await expect.element(title).toHaveFocus();
  };
  return { ...s, p, again };
}

it("adds a note from anywhere, and leads to the first record that it is about", async () => {
  const { p, again, added } = await begin();
  await again();
  await expect.element(text).toBeVisible();
  await press("{Enter}");
  await expect.element(dialog.getByText("Write something first.")).toBeVisible();
  await expect.element(title).toHaveFocus();
  expect(added()).toEqual([]);
  await press("Visit in Oslo");
  await expect.element(dialog.getByText("Write something first.")).not.toBeInTheDocument();
  await text.click();
  await press("They like it");
  const search = page.getByRole("combobox", { name: "Find a contact, company or deal" });
  await dialog.getByLabelText(/^Add a/).click();
  await expect.element(search).toHaveFocus();
  await press("nordlys");
  await page.getByRole("option", { name: /^Nordlys/ }).click();
  await expect.element(dialog.getByRole("link", { name: "Nordlys" })).toBeVisible();
  // Nothing new is about what somebody put in the trash meanwhile.
  await dialog.getByLabelText(/^Add a/).click();
  await expect.element(search).toHaveFocus();
  await press("holm");
  await page.getByRole("option", { name: /^Holm/ }).click();
  await expect.element(dialog.getByRole("link", { name: "Holm, pilot" })).toBeVisible();
  await p.other(
    all.map((one) =>
      one.id === id(0) ? { ...one, version: 2, trashed_at: "2026-01-01T10:00:00Z" } : one,
    ),
  );
  await expect.element(dialog.getByRole("link", { name: /^Holm/ })).not.toBeInTheDocument();
  await button("Add note").click();
  await expect.element(said).toBeVisible();
  await expect.element(dialog).not.toBeInTheDocument();
  const about = [{ kind: "company", id: nordlys.id }];
  expect(added()).toEqual([{ title: "Visit in Oslo", text: "They like it", about }]);
  expect(localStorage).toHaveLength(0);
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect.poll(() => p.now.place).toBe(`record-company-${nordlys.id}`);
});

it("leads to all notes if it is about nothing, and is added with the keys alone", async () => {
  const { p, again, added } = await begin();
  await again();
  await press("Only a title{Enter}");
  await expect.element(said).toBeVisible();
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect.poll(() => p.now.place).toBe("crm-notes");
  await page.getByRole("button", { name: "Deals", exact: true }).click();
  await again();
  await press("{Tab}");
  await text.click();
  await press("Only words{ControlOrMeta>}{Enter}{/ControlOrMeta}");
  await expect.poll(() => added().length).toBe(2);
  expect(added().map(({ title, text }) => [title, text])).toEqual([
    ["Only a title", undefined],
    [undefined, "Only words"],
  ]);
});

it("keeps what somebody typed however they close it, and only Cancel empties it", async () => {
  const { again, added } = await begin();
  await again();
  await press("Visit");
  await text.click();
  await press("They like it");
  // First out of the text, then out of the window.
  await press("{Escape}");
  await expect.element(text).not.toHaveFocus();
  await expect.element(dialog).toBeVisible();
  await press("{Escape}");
  await again();
  await expect.element(title).toHaveValue("Visit");
  await expect.element(text).toHaveTextContent("They like it");

  // Whoever selects a text and lets go beside the window did not press beside it.
  const at = (x: number, y: number) => ({ clientX: x, clientY: y, bubbles: true, button: 0 });
  const word = title.element();
  word.dispatchEvent(new PointerEvent("pointerdown", at(600, 200)));
  word.dispatchEvent(new MouseEvent("mousedown", at(600, 200)));
  const beside = document.elementFromPoint(20, 400)!;
  beside.dispatchEvent(new PointerEvent("pointerup", at(20, 400)));
  beside.dispatchEvent(new MouseEvent("mouseup", at(20, 400)));
  document.body.dispatchEvent(new MouseEvent("click", at(20, 400)));
  await new Promise((done) => setTimeout(done, 200));
  await expect.element(dialog).toBeVisible();

  await userEvent.click(beside, { position: { x: 20, y: 400 } });
  await again();
  await expect.element(title).toHaveValue("Visit");
  await button("Cancel").click();
  await again();
  await expect.element(title).toHaveValue("");
  await expect.element(text).toHaveTextContent("");
  expect([added(), localStorage.length]).toEqual([[], 0]);
});

it("closes only what is open in the text with Escape", async () => {
  const { again } = await begin();
  await again();
  await text.click();
  await press("Ask @be");
  await expect.element(page.getByRole("option", { name: /^Berg, starter/ })).toBeVisible();
  await press("{Escape}");
  await expect
    .element(page.getByRole("option", { name: /^Berg, starter/ }))
    .not.toBeInTheDocument();
  await expect.element(text).toHaveFocus();
  await button("Link").click();
  const link = page.getByRole("textbox", { name: "Address" });
  await expect.element(link).toHaveFocus();
  await press("{Escape}");
  await expect.element(link).not.toBeInTheDocument();
  await expect.element(dialog).toBeVisible();
  await expect.element(text).toHaveTextContent("Ask @be");
});

it("stays open with the words if the server refuses it, and says why", async () => {
  const { is, again, added } = await begin();
  await again();
  await press("Visit");
  await text.click();
  await press("Words");
  is.answer = { problems: [{ problem: "invalid", field: "text" }] } as Answer;
  await button("Add note").click();
  await expect.element(dialog.getByRole("alert")).toBeVisible();
  await expect.element(title).toHaveValue("Visit");
  await expect.element(text).toHaveTextContent("Words");
  // And still is its draft, which a closed window keeps.
  await press("{Escape}");
  await press("{Escape}");
  await again();
  await expect.element(title).toHaveValue("Visit");
  is.answer = undefined;
  await button("Add note").click();
  await expect.element(said).toBeVisible();
  expect(added()).toHaveLength(1);
});

it("counts letters as the server does, and says how many are too many", async () => {
  const { again, added } = await begin();
  await again();
  await title.fill("😀".repeat(401));
  await button("Add note").click();
  await expect.element(dialog.getByText(/^This is too long. It has 401 characters/)).toBeVisible();
  await expect.element(title).toHaveFocus();
  await title.fill("😀".repeat(400));
  await button("Add note").click();
  await expect.element(said).toBeVisible();
  expect(added()[0]!.title).toBe("😀".repeat(400));
});

it("adds one note, however often somebody presses and whatever answer is lost", async () => {
  const { is, again, added } = await begin();
  await again();
  await press("Visit");
  is.answer = "lost";
  const add = button("Add note").element() as HTMLElement;
  add.click();
  add.click();
  await press("{Enter}");
  await expect.element(page.getByText("Note not saved yet", { exact: false })).toBeVisible();
  await expect.element(said).not.toBeInTheDocument();
  is.answer = undefined;
  await expect.poll(() => localStorage.length, { timeout: 5_000 }).toBe(0);
  expect([added().length, new Set(is.operations).size]).toEqual([1, 1]);
  await again();
  await expect.element(title).toHaveValue("");
});

it("leaves it to the record beside the page, with the key as with the menu", async () => {
  const { p, added } = await begin({ more: partsOfRecord });
  p.now.nav!.beside(`record-deal-${id(0)}`);
  await expect.element(page.getByRole("tab", { name: /^Notes/ })).toBeVisible();
  await press("c");
  await expect.element(page.getByRole("textbox", { name: "Title of the note" })).toHaveFocus();
  await expect.element(dialog).not.toBeInTheDocument();
  await press("About Holm");
  await expect.poll(() => added()[0]).toMatchObject({ about: [{ kind: "deal", id: id(0) }] });
});

it("is not there for a Viewer", async () => {
  await begin({ canEdit: false });
  await press("c");
  await new Promise((done) => setTimeout(done, 300));
  await expect.element(dialog).not.toBeInTheDocument();
});

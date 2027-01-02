import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { page, settled, wait } from "./page";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }));
afterEach(() => void vi.useRealTimers());

test("an edit shows at once, is saved, and shows what was saved then", async () => {
  const p = page();
  await p.open();
  expect(p.list.get()).toEqual({
    ids: ["id-0", "id-1", "id-2"],
    count: 3,
    ...{ isBeginning: false, isReading: false, failed: false, isWaiting: false },
  });
  expect(p.heard.woken).toBe(1);
  p.records.type(p.at("id-0"), "Ada Lovelace");
  expect(p.records.cell(p.at("id-0"))).toMatchObject({ text: "Ada Lovelace", state: "typing" });
  expect(p.heard.unsaved).toBe(1);
  p.records.leave(p.at("id-0"));
  expect(p.records.cell(p.at("id-0"))).toMatchObject({ text: "Ada Lovelace", state: "saving" });
  await settled();
  expect(p.saved("id-0")).toMatchObject({ first_name: "Ada", last_name: "Lovelace" });
  expect(p.records.cell(p.at("id-0"))).toMatchObject({
    text: "Ada Lovelace",
    saved: "Ada Lovelace",
  });
  expect(p.records.cell(p.at("id-0")).state).toBeUndefined();
  expect([p.heard.unsaved, p.records.get("id-0")!.version]).toEqual([0, 2]);
});

test("whoever only opens a cell changes nothing, and Escape forgets the text", async () => {
  const p = page();
  await p.open();
  await p.edit("id-0", "name", "Ada King ");
  p.records.type(p.at("id-0"), "Oops");
  p.records.cancel(p.at("id-0"));
  await settled();
  expect(p.asked.save).toEqual([]);
  expect([p.records.cell(p.at("id-0")).text, p.heard.unsaved]).toEqual(["Ada King", 0]);
});

test("two people who change the two parts of a name keep both", async () => {
  const p = page();
  await p.open();
  p.records.type(p.at("id-0"), "Ada Lovelace");
  p.other("id-0", "name", "Eva King");
  await p.news();
  expect(p.records.cell(p.at("id-0")).state).toBe("typing");
  p.records.leave(p.at("id-0"));
  await settled();
  expect(p.records.cell(p.at("id-0"))).toMatchObject({
    text: "Eva Lovelace",
    saved: "Eva Lovelace",
  });
});

test("a conflict shows while somebody types, says who it was, and stays until they choose", async () => {
  const p = page();
  await p.open();
  p.records.type(p.at("id-0", "main_email"), "ada@new.example");
  p.other("id-0", "main_email", "king@example.com", "Codex");
  await p.news();
  const codex = { person: { name: "Félix" }, agent: "Codex" };
  const cell = () => p.records.cell(p.at("id-0", "main_email"));
  expect(cell()).toMatchObject({ text: "ada@new.example", saved: "king@example.com" });
  await settled();
  expect(cell()).toMatchObject({ state: "conflict", by: codex });
  p.records.leave(p.at("id-0", "main_email"));
  await settled();
  expect(cell()).toMatchObject({
    text: "ada@new.example",
    state: "conflict",
    by: codex,
  });
  expect([p.asked.save.length, p.asked.history, p.heard.unsaved]).toEqual([0, 1, 1]);
  p.records.keepMine(p.at("id-0", "main_email"));
  await settled();
  expect(cell()).toEqual({ text: "ada@new.example", saved: "ada@new.example" });
  expect(p.saved("id-0")!.emails).toEqual(["ada@new.example"]);
});

test("a conflict that only the server knows of has both values too", async () => {
  const p = page();
  await p.open();
  p.other("id-0", "name", "Ada Byron");
  await p.edit("id-0", "name", "Ada Lovelace");
  const cell = () => p.records.cell(p.at("id-0"));
  expect(cell()).toMatchObject({ text: "Ada Lovelace", saved: "Ada Byron", state: "conflict" });
  await settled();
  expect(cell().by?.person?.name).toBe("Félix");
  p.records.useSaved(p.at("id-0"));
  expect(cell()).toEqual({ text: "Ada Byron", saved: "Ada Byron" });
  expect([p.saved("id-0")!.name, p.heard.unsaved]).toEqual(["Ada Byron", 0]);
});

test("Keep mine goes on typing, and a third value is another conflict", async () => {
  const p = page();
  await p.open();
  p.records.type(p.at("id-0"), "Ada Lovelace");
  p.other("id-0", "name", "Ada Byron");
  await p.news();
  p.records.keepMine(p.at("id-0"));
  expect(p.records.cell(p.at("id-0"))).toMatchObject({ text: "Ada Lovelace", state: "typing" });
  p.other("id-0", "name", "Ada Noel");
  await p.news();
  expect(p.records.cell(p.at("id-0"))).toMatchObject({ saved: "Ada Noel", state: "conflict" });
});

test("a lost answer is asked again as the same operation and saved once", async () => {
  const p = page();
  await p.open();
  p.deaf(true);
  await p.edit("id-0", "name", "Ada Lovelace");
  expect(p.records.cell(p.at("id-0"))).toMatchObject({ text: "Ada Lovelace", state: "unknown" });
  expect(p.heard.unsaved).toBe(1);
  // Somebody changes it after that. It does not look like a conflict, because it was saved before.
  p.other("id-0", "name", "Ada Noel");
  await p.news();
  p.deaf(false);
  await p.news();
  expect(new Set(p.asked.save).size).toBe(1);
  expect(p.asked.save.length).toBe(3);
  expect(p.records.cell(p.at("id-0"))).toEqual({ text: "Ada Noel", saved: "Ada Noel" });
});

test("edits to one record wait for each other, and the last text in a cell counts", async () => {
  const p = page();
  await p.open();
  for (const name of ["Ada One", "Ada Two", "Ada Three"]) {
    p.records.type(p.at("id-0"), name);
    p.records.leave(p.at("id-0"));
  }
  p.records.type(p.at("id-0", "main_email"), "ada@new.example");
  p.records.leave(p.at("id-0", "main_email"));
  await settled();
  expect(p.saved("id-0")).toMatchObject({ name: "Ada Three", main_email: "ada@new.example" });
  expect(p.asked.save.length).toBe(3);
  expect(p.heard.unsaved).toBe(0);
});

test("a space at the end of what is there stays while somebody goes on typing", async () => {
  const p = page();
  await p.open();
  const cell = () => p.records.cell(p.at("id-0", "main_email"));
  p.records.type(p.at("id-0", "main_email"), "ada.king@example.com ");
  expect(cell().text).toBe("ada.king@example.com ");
  // It is nothing that has to be saved, so what somebody else saves is there at once.
  expect(p.heard.unsaved).toBe(0);
  p.other("id-0", "main_email", "ada@new.example");
  await p.news();
  expect(cell()).toEqual({ text: "ada@new.example", saved: "ada@new.example" });
});

test("what is typed before a record is read is kept whole, wherever they go meanwhile", async () => {
  const p = page(5);
  await p.open();
  const leave = p.records.show(["id-0"]);
  for (const id of ["id-1", "id-2", "id-3", "id-4"]) p.other(id, "main_email", `${id}@new.example`);
  await p.news();
  p.hold();
  expect(p.records.get("id-1")).toBeUndefined();
  // Over what is there, and after it.
  for (const text of ["B", "Be", "Bex"]) p.records.type(p.at("id-1"), text);
  for (const text of [" ", " J", " Jr"]) p.records.type(p.at("id-2"), text, true);
  p.records.type(p.at("id-3"), "Never read");
  p.records.type(p.at("id-4"), " Jr", true);
  expect(p.records.cell(p.at("id-1"))).toMatchObject({ text: "Bex", state: "typing" });
  for (const id of ["id-1", "id-2", "id-3"]) p.records.finish(id);
  leave();
  expect(p.heard.unsaved).toBe(4);
  p.remove("id-3");
  await p.release();
  await p.news();
  await wait(1000);
  expect([p.saved("id-1")!.name, p.saved("id-2")!.name]).toEqual(["Bex", "Cy Moss"]);
  // Who went on after a value and left before they saw it is asked, and who is still there sees it.
  expect(p.records.cell(p.at("id-2"))).toMatchObject({
    ...{ text: "Jr", saved: "Cy Moss", state: "conflict" },
  });
  const still = p.records.cell(p.at("id-4"));
  expect(still).toMatchObject({ text: `${still.saved} Jr`, state: "typing" });
  expect(p.records.cell(p.at("id-3"))).toMatchObject({
    ...{ text: "Never read", state: "refused", problem: "missing" },
  });
  expect(p.records.needing()).toEqual([p.at("id-2"), p.at("id-3")]);
});

test("a name that somebody emptied is there again", async () => {
  const p = page();
  await p.open();
  await p.edit("id-0", "last_name", " ");
  expect(p.records.cell(p.at("id-0", "last_name"))).toEqual({ text: "King", saved: "King" });
  expect(p.asked.save).toEqual([]);
});

test("a text from before somebody in it was erased is asked about, and what is typed after that is saved", async () => {
  const p = page();
  await p.open();
  p.records.type(p.at("id-0", "last_name"), "King, with Jana");
  p.eraseIn("id-0");
  p.records.leave(p.at("id-0", "last_name"));
  await settled();
  const cell = () => p.records.cell(p.at("id-0", "last_name"));
  expect(cell()).toMatchObject({ text: "King, with Jana", state: "refused", problem: "erased" });
  expect(p.saved("id-0")!.last_name).toBe("King");
  await p.edit("id-0", "last_name", "King, alone");
  expect(cell()).toEqual({ text: "King, alone", saved: "King, alone" });
});

import { expect, test, vi } from "vitest";

import { copied, OWN, pasted, theOne } from "../src/features/records/table/clipboard";
import { actOf, type Spot } from "../src/features/records/table/keys";
import { saysSo } from "../src/features/records/table/look";
import type { Days } from "../src/lib/days";
import type { FieldType } from "../src/sync/records/types";

const none = { keyCode: 0, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false };
const press = (key: string, spot: Spot, held: Partial<typeof none> = {}) =>
  actOf({ ...none, ...held, key }, spot);

test("on a value a letter types, and on the name it is a command", () => {
  expect(press("j", "value")).toEqual({ do: "write", text: "j" });
  expect(press("J", "command")).toEqual({ do: "move", rows: 1, columns: 0 });
  expect(press("k", "command")).toEqual({ do: "move", rows: -1, columns: 0 });
  // The page hears it then, and adds somebody.
  expect(press("n", "command")).toBeUndefined();
  expect(press("n", "nowhere")).toBeUndefined();
  expect(press("n", "value")).toEqual({ do: "write", text: "n" });
  // Space never empties a value.
  for (const spot of ["value", "command"] as const)
    expect(press(" ", spot)).toEqual({ do: "beside" });
});

test("a letter that takes several keys goes on in the cell that opens", () => {
  expect(press("Dead", "value")).toEqual({ do: "begin" });
  expect(press("a", "value", { keyCode: 229 })).toEqual({ do: "begin" });
  // Alt writes letters on many keyboards, and with Ctrl on others.
  expect(press("ł", "value", { altKey: true })).toEqual({ do: "write", text: "ł" });
  expect(press("@", "value", { altKey: true, ctrlKey: true })).toEqual({ do: "write", text: "@" });
  expect(press("c", "value", { metaKey: true })).toBeUndefined();
});

test("the keys that move and change", () => {
  expect(press("ArrowUp", "value")).toEqual({ do: "move", rows: -1, columns: 0 });
  expect(press("ArrowDown", "value", { metaKey: true })).toEqual({
    ...{ do: "end", rows: 1, columns: 0 },
  });
  expect(press("End", "command")).toEqual({ do: "end", rows: 0, columns: 1 });
  expect(press("PageUp", "value")).toEqual({ do: "page", by: -1 });
  expect(press("Tab", "value", { shiftKey: true })).toEqual({ do: "next", by: -1 });
  expect(press("Enter", "value")).toEqual({ do: "enter" });
  expect(press("F2", "command")).toEqual({ do: "edit" });
  expect(press("Backspace", "value")).toEqual({ do: "clear" });
});

test("rows are selected on the name and where nobody can type", () => {
  expect(press("x", "command")).toEqual({ do: "tick", isStretch: false });
  expect(press("X", "command", { shiftKey: true })).toEqual({ do: "tick", isStretch: true });
  expect(press("x", "value")).toEqual({ do: "write", text: "x" });
  for (const spot of ["value", "command", "nowhere"] as const)
    expect(press("a", spot, { metaKey: true })).toEqual({ do: "all" });
  expect(press("F10", "value", { shiftKey: true })).toEqual({ do: "menu" });
});

test("without a cell only the arrows begin, and Tab leaves the table", () => {
  expect(press("ArrowDown", "nowhere")).toEqual({ do: "move", rows: 1, columns: 0 });
  for (const key of ["Tab", "End", "PageDown", "Enter", "Escape", " "])
    expect(press(key, "nowhere")).toBeUndefined();
});

const text = { type: "text", longest: 200, lines: false } as const;
const option = (id: string, name: string) => ({ id, name, colour: "blue" });
const status: FieldType = {
  type: "choice",
  options: [option("p", "Prospect"), option("c", "Customer"), option("d", "customer")],
};
const company: FieldType = { type: "link", kind: "company" };
const people = [
  { id: "nora", name: "Nora Berg", called: "Nora Berg (nora)" },
  { id: "other", name: "Nora Berg", called: "Nora Berg (nberg)" },
  { id: "mia", name: "Mia Lind" },
];
const paste = (is: FieldType, words: string, own = "", days: Days = {}) =>
  pasted({ is, label: "Status" }, { words, own }, people, { today: "2026-12-29", days });

test("what was copied here keeps its ID, and anything else goes by its name", () => {
  const own = (is: FieldType, id: string) => copied(is, id, "Berg")[OWN];
  expect(paste(status, "Customer", own(status, "d"))).toEqual({ text: "d" });
  expect(paste(status, " prospect\n")).toEqual({ text: "p" });
  expect(paste(status, "Client")).toEqual({ problem: "Status has no option “Client”." });
  expect(paste(status, "Customer")).toEqual({
    problem: "Several are called “Customer”. Choose one.",
  });
  expect(paste({ type: "person", edits: false }, "mia lind")).toEqual({ text: "mia" });
  expect(paste({ type: "person", edits: false }, "Nora Berg")).toEqual({
    problem: "Several are called “Nora Berg”. Choose one.",
  });
  expect(paste({ type: "person", edits: false }, "Nora Berg (nberg)")).toEqual({ text: "other" });
  expect(paste(company, "Berg", own(company, "one"))).toEqual({ text: "one" });
  expect(paste(company, "Berg")).toEqual({ find: "Berg" });
  // The ID of a company is no contact, and no text.
  expect(paste({ type: "link", kind: "contact" }, "Berg", own(company, "one"))).toEqual({
    find: "Berg",
  });
  // A link to several kinds takes each of them, and none of them takes what can be of any.
  const about: FieldType = { type: "link", kind: "record", kinds: ["company", "contact"] };
  expect(paste(about, "Berg", own(company, "one"))).toEqual({ text: "one" });
  expect(paste(about, "Berg", own(about, "one"))).toEqual({ text: "one" });
  expect(paste(about, "Berg", own({ type: "link", kind: "deal" }, "one"))).toEqual({
    find: "Berg",
  });
  expect(paste(company, "Berg", own(about, "one"))).toEqual({ find: "Berg" });
  expect(paste(text, "Berg", own(company, "one"))).toEqual({ text: "Berg" });
  expect(paste(status, "Prospect", "{broken")).toEqual({ text: "p" });
  // What the team removed is not chosen again.
  const stage: FieldType = {
    type: "choice",
    options: [
      { ...option("w", "Won"), means: "won" },
      { ...option("o", "Offer"), removed: true },
    ],
  };
  expect(paste(stage, "Won")).toEqual({ text: "w" });
  expect(paste(stage, "Offer")).toEqual({ problem: "Status has no option “Offer”." });
  expect(theOne([], "Berg", "No company is called “Berg”.")).toEqual({
    problem: "No company is called “Berg”.",
  });
});

test("only one cell can be pasted, and nothing changes nothing", () => {
  const problem = "Only one cell can be pasted.";
  expect(paste(text, "one\ttwo")).toEqual({ problem });
  expect(paste(text, "one\ntwo\n")).toEqual({ problem });
  expect(paste({ ...text, lines: true }, "one\r\ntwo\r\n")).toEqual({ text: "one\ntwo" });
  expect(paste(text, "\n")).toBeUndefined();
});

test("an amount is pasted as in a form, and out of here it is a plain number", () => {
  const money: FieldType = { type: "money", currencies: ["EUR", "USD"] };
  const value = "€1,500 + 600/month for 24 months";
  const inside = copied(money, value, "€15,900");
  expect(inside["text/plain"]).toBe("15900");
  expect(paste(money, inside["text/plain"], inside[OWN])).toEqual({ text: value });
  for (const text of ["18k USD", "600 a month", "12 000"])
    expect(paste(money, text)).toEqual({ text });
  expect(paste(money, "1.250k")).toEqual({ problem: "“1.250k”: Not an amount." });
  expect(paste(money, "soon")).toEqual({ problem: "“soon”: Not an amount." });
  expect(paste(money, "100 CHF")).toEqual({
    problem: "“100 CHF”: This workspace has amounts in EUR and USD.",
  });
  // What was copied out of a cell is no text to look for in a list of options.
  expect(paste(status, inside["text/plain"], inside[OWN])).toEqual({
    problem: "Status has no option “15900”.",
  });
});

test("a day is pasted as somebody says it, if the cell can say it", () => {
  const day: FieldType = { type: "date" };
  expect(paste(day, "3 March")).toEqual({ text: "2027-03-03" });
  expect(paste(day, "2027-03-03")).toEqual({ text: "2027-03-03" });
  expect(paste(day, "3 March", "", { last: "2026-12-29" })).toEqual({ text: "2026-03-03" });
  expect(paste(day, "someday")).toEqual({ problem: "“someday” is not a day." });
  expect(paste(day, "tomorrow", "", { last: "2026-12-29" })).toEqual({
    problem: "Status cannot be a day that lies ahead.",
  });
  expect(paste(day, "today", "", { first: "2026-12-30" })).toEqual({
    problem: "Choose a day from tomorrow on.",
  });
});

test("everybody whom one cell leads to goes into another one, and only one where one fits", () => {
  const [is, all] = [{ type: "link", kind: "contact" } as FieldType, "ada\nbea"];
  const own = copied(is, all, "Ada, Bea");
  expect(own["text/plain"]).toBe("Ada, Bea");
  const into = (isAll: boolean) =>
    pasted(
      { is, label: "Contacts", ...(isAll && { isAll }) },
      { words: own["text/plain"], own: own[OWN] },
      people,
      { today: "2026-12-29", days: {} },
    );
  expect(into(true)).toEqual({ text: all });
  expect(into(false)).toEqual({ problem: "Only one contact fits here." });
});

test("a cell says what somebody looks for as the server counts it", () => {
  vi.useFakeTimers({ now: new Date("2026-02-04T12:00:00") });
  const says = (is: FieldType, own: string, look: string, words = own) =>
    saysSo(is, own, words, look, "2026-02-04");
  expect(says(text, "Žluťoučký kůň", " kun ")).toBe(true);
  expect(says(text, "Strauß", "strauss")).toBe(true);
  expect(says({ type: "phone" }, "+420777123456", "00420 777 12")).toBe(true);
  expect(says({ type: "phone" }, "+420777123456", "ada 777")).toBe(false);
  expect(says({ type: "number", whole: true }, "12000", "12,000")).toBe(true);
  const money: FieldType = { type: "money", currencies: ["EUR"] };
  const value = "€1,500 + 600/month for 24 months";
  for (const look of ["15,9", "€15,900", "15 900"]) expect(says(money, value, look)).toBe(true);
  // The parts stand only behind it.
  for (const look of ["1,500", "€", "month"]) expect(says(money, value, look)).toBe(false);
  // A comma by itself is no number.
  expect(says({ type: "number", whole: true }, "12000", ",")).toBe(false);
  expect(says({ type: "date" }, "2026-02-02", "2 feb")).toBe(true);
  // A day that is near has a name there, and no date.
  expect(says({ type: "date" }, "2026-02-03", "yester")).toBe(true);
  expect(says({ type: "date" }, "2026-02-03", "3 feb")).toBe(false);
  expect(says({ type: "date" }, "2026-02-02", "2026")).toBe(false);
  expect(says({ type: "date" }, "2024-02-02", "feb 2024")).toBe(true);
  expect(says({ type: "website" }, "https://www.tools.example/", "https")).toBe(false);
  expect(says({ type: "website" }, "https://www.tools.example/", "tools.example")).toBe(true);
  // The ID of an option says nothing to a person.
  expect(says(status, "p", "p", "Customer")).toBe(false);
  expect(says(status, "p", "cust", "Customer")).toBe(true);
  expect(says(text, "Berg", "  ")).toBe(false);
  vi.useRealTimers();
});

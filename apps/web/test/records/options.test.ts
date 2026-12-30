import { expect, test } from "vitest";

import { changed, createOptions } from "../../src/sync/records/options";
import type { Field, Option, OptionChange } from "../../src/sync/records/types";

const option = (id: string, more: Partial<Option> = {}): Option => ({
  ...{ id, name: id.toUpperCase(), colour: "blue", numbers: { chance: 10, most_days: 7 } },
  ...more,
});
const all = [option("new"), option("talks"), option("won", { means: "won", numbers: {} })];
const field = (options: Option[]) =>
  [
    { field: "stage", name: "Stage", needed: true, made: false, type: "choice", options },
  ] as unknown as Field[];
const ids = (options: Option[]) => options.map(({ id }) => id).join(" ");
const stage = (id: string, more: object) => ({ list: "stage", id, ...more }) as OptionChange;

test("a change shows where the server will put it", () => {
  const added = stage("demo", { add: { name: "Demo", place: { below: "new" } } });
  expect(ids(changed(all, added))).toBe("new demo talks won");
  // Its answer can have it already.
  expect(ids(changed(changed(all, added), added))).toBe("new demo talks won");
  const moved = stage("talks", { edit: { place: { above: "new" } }, saw: {} });
  expect(ids(changed(all, moved))).toBe("talks new won");
  const edited = stage("new", { edit: { name: "Call", numbers: { most_days: null } }, saw: {} });
  expect(changed(all, edited)[0]).toEqual(option("new", { name: "Call", numbers: { chance: 10 } }));
  // Another list has none of them.
  expect(changed([option("price")], added)).toEqual([option("price")]);
});

test("it shows until an answer has it that was asked for later", () => {
  let told = 0;
  const options = createOptions(() => told++);
  const name = (fields: Field[]) =>
    (options.over("deal", fields)[0] as { options: Option[] }).options[0]?.name;
  const [before, after] = [field(all), field([option("new", { name: "Call" })])];
  options.answered("deal", options.moment());
  options.show("one", stage("new", { edit: { name: "Call" }, saw: {} }));
  expect([name(before), told]).toEqual(["Call", 1]);
  // This one was on its way before the server had the change.
  const early = options.moment();
  options.saved("one");
  options.answered("deal", early);
  expect(name(before)).toBe("Call");
  const late = options.moment();
  options.answered("deal", late);
  expect(name(after)).toBe("Call");
  // Somebody else changes it again, and nothing of this one is in the way.
  expect(name(field([option("new", { name: "Lead" })]))).toBe("Lead");
});

test("one that goes stays until the server is done, and what was refused is not there", () => {
  const options = createOptions(() => {});
  const first = () => (options.over("deal", field(all))[0] as { options: Option[] }).options[0]!;
  options.answered("deal", options.moment());
  options.show("one", stage("new", { remove: {} }));
  expect(first().removed).toBeUndefined();
  options.saved("one");
  expect(first().removed).toBe(true);
  options.show("two", stage("new", { edit: { name: "Call" }, saw: {} }));
  options.drop("two");
  expect(first().name).toBe("NEW");
});

import { expect, test } from "vitest";

import examples from "../../../../../crates/actions/src/amount/examples.json";
import { amountOf } from "../../../src/features/native-blocks/crm/deals/deal-draft";
import { asked, draftFor, draftNamed } from "../../../src/features/native-blocks/crm/draft";
import {
  empty,
  isTyped,
  type Around,
  type Draft,
} from "../../../src/features/native-blocks/crm/making";
import { newText } from "../../../src/sync/records/newcomers";
import type { Field } from "../../../src/sync/records/types";

const about = (field: string) => ({
  ...{ field, name: field, needed: false, made: false, operators: [] },
});
const option = (id: string, means?: "won" | "lost") => ({
  ...{ id, name: id, colour: "blue" as const, ...(means && { means }) },
});
const currencies = ["EUR", "USD", "GBP", "CZK"];
const fields: Field[] = [
  {
    ...{ ...about("stage"), type: "choice" },
    options: [option("new"), option("offer"), option("won", "won"), option("lost", "lost")],
  },
  { ...about("value"), type: "money", currencies },
];
const around: Around = {
  called: (id) => ({ berg: "Berg", ada: "Ada Lind" })[id],
  fields: () => fields,
};
const draft = (own: Partial<Draft>): Draft => ({ ...empty, ...own });
const deal = (own: Partial<Draft>) => asked("deal", draft(own), around);

test("a deal is called after its company, or its first contact, and what it is about", () => {
  expect(deal({ company: "berg", contacts: ["ada"], about: " Pilot " })).toEqual({
    ...{ name: "Berg, Pilot", company: { id: "berg" }, contacts: [{ id: "ada" }] },
  });
  expect(deal({ contacts: ["ada"], about: "Pilot" })).toMatchObject({ name: "Ada Lind, Pilot" });
  expect(deal({ company: newText("fjellpost.example"), about: "Pilot" })).toEqual({
    ...{ name: "Fjellpost, Pilot", company: { new: "fjellpost.example" } },
  });
  // The instance names it after them, and goes on doing that.
  expect(deal({ company: "berg" })).toEqual({ company: { id: "berg" } });
});

test("a new deal has what the filters ask for alone, and none begins at its end", () => {
  const values = { owner: "teo", type: "again", company: "berg", contacts: "ada" };
  const said = (stage: string) =>
    deal({ about: "Pilot", ...draftFor("deal", { ...values, stage }, around) });
  expect(said("offer")).toMatchObject({
    ...{ stage: "offer", owner: "teo", type: "again" },
    ...{ company: { id: "berg" }, contacts: [{ id: "ada" }] },
  });
  expect(said("won")).not.toHaveProperty("stage");
  expect(draftFor("deal", { closed: "2026-01-02", lost_because: "price" }, around)).toEqual({
    also: {},
  });
  expect(draftNamed("deal", "Pilot")).toEqual({ about: "Pilot" });
  // Nobody loses anything by leaving a form that only the page has filled in.
  expect(isTyped(draft({ stage: "offer", owner: "teo", also: { type: "again" } }))).toBe(false);
  expect(isTyped(draft({ contacts: ["ada"] }))).toBe(true);
});

test("one that has ended says when and why, and an open one says when it may", () => {
  const all = {
    ...{ company: "berg", expected_close: "2026-02-01", closed: "2026-01-02" },
    ...{ lost_because: "price", lost_note: "Too much", try_again_on: "2026-08-01" },
  };
  const berg = { company: { id: "berg" } };
  expect(deal({ ...all, stage: "offer" })).toEqual({
    ...{ ...berg, stage: "offer", expected_close: "2026-02-01" },
  });
  expect(deal({ ...all, stage: "won" })).toEqual({ ...berg, stage: "won", closed: "2026-01-02" });
  expect(deal({ ...all, stage: "lost" })).toEqual({
    ...{ ...berg, stage: "lost", closed: "2026-01-02" },
    ...{ lost_because: "price", lost_note: "Too much", try_again_on: "2026-08-01" },
  });
});

const read = examples.read.flatMap(({ typed, means }) => (means ? [{ typed, means }] : []));
test.each(read)("an amount is saved as it was typed: $typed", ({ typed, means }) => {
  const known = "currency" in means ? [...new Set(["EUR", means.currency as string])] : currencies;
  const amount = amountOf(typed, undefined, known);
  const { currency = "EUR", ...money } = means as { currency?: string };
  expect(amount).toMatchObject({ currency, refused: undefined });
  expect(amount.money).toEqual({ currency, ...money });
  const value = asked("deal", draft({ company: "berg", value: amount.text }), {
    ...around,
    fields: () => [{ ...about("value"), type: "money", currencies: known }],
  })["value"];
  expect(value).toEqual({ currency, ...money });
});

test("an amount that cannot be read is no amount, and stays as it was typed", () => {
  // Nothing typed is no mistake here.
  const refused = examples.read.filter(({ typed, means }) => !means && typed.trim());
  expect(refused.length).toBeGreaterThan(20);
  for (const { typed } of refused) {
    const amount = amountOf(typed, undefined, currencies);
    expect(amount, typed).toMatchObject({ money: undefined, text: typed.trim() });
    expect(amount.refused, typed).toBeDefined();
  }
});

test("a currency that somebody types wins over the one beside it", () => {
  expect(amountOf("18k", "GBP", currencies).currency).toBe("GBP");
  expect(amountOf("18k USD", "GBP", currencies).currency).toBe("USD");
  expect(amountOf("18k CHF", "GBP", currencies)).toMatchObject({ money: undefined });
  expect(amountOf("18k CHF", "GBP", currencies).refused).toBeDefined();
  expect(amountOf("a lot", undefined, currencies).refused).toBe("not_an_amount");
  expect(amountOf(" ", undefined, currencies)).toMatchObject({ text: "", refused: undefined });
});

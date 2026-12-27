// The three lists of Tidewater Labs, each with stages and fields of its own. Synthetic.
import { at } from "../dates";
import type { CrmList, Kind, ListEntry, Stage, Value, Who } from "../model";

const MARA: Who = { type: "person", name: "Mara Voss" };
const PRIYA: Who = { type: "person", name: "Priya Nair" };

const list = (
  id: string,
  name: string,
  of: Kind,
  by: Who,
  started: number,
  stages: Stage[],
  fields: CrmList["fields"],
  rows: [ref: string, stage: string, since: number, values?: Record<string, Value>][],
): Omit<CrmList, "order"> => ({
  id,
  name,
  of,
  stages,
  fields,
  created: at(-started),
  entries: rows.map(([ref, stage, since, values = {}], index): ListEntry => ({
    id: `${id}-${String(index)}`,
    ref: `${of}:${ref}`,
    stage,
    since: at(-since),
    values,
    added: at(-Math.max(since, started - index), "09:30"),
    by,
  })),
});
const options = (...names: string[]) => names.map((name) => ({ id: name, name }));

export const LISTS: Omit<CrmList, "order">[] = [
  list(
    "partners",
    "Partners we want",
    "company",
    PRIYA,
    40,
    [
      { id: "idea", name: "Idea", tone: "slate" },
      { id: "talking", name: "Talking", tone: "blue" },
      { id: "trying", name: "Trying it", tone: "amber" },
      { id: "agreed", name: "Agreed", tone: "green" },
      { id: "no", name: "Not now", tone: "red" },
    ],
    [
      {
        id: "brings",
        name: "Brings us",
        type: "select",
        options: options("Customers", "Payroll", "Set-up", "Advice"),
        width: 120,
      },
      { id: "wants", name: "Wants", type: "text", width: 220 },
    ],
    [
      ["fernhill", "trying", 7, { brings: "Payroll", wants: "An export of hours every Friday" }],
      ["oakline", "talking", 17, { brings: "Set-up", wants: "Training for two people" }],
      ["wainwright", "agreed", 19, { brings: "Advice", wants: "Ten percent of the first year" }],
      ["paysail", "talking", 6, { brings: "Payroll", wants: "Hours of freelancers" }],
      ["castellan", "idea", 22, { brings: "Customers" }],
      ["osprey", "idea", 15, { brings: "Customers" }],
      [
        "harbourline",
        "talking",
        12,
        { brings: "Customers", wants: "A visit with their terminals" },
      ],
      ["marlow", "no", 33, { brings: "Customers", wants: "A design contract in return" }],
    ],
  ),
  list(
    "investors",
    "Investors",
    "person",
    MARA,
    60,
    [
      { id: "meet", name: "To meet", tone: "slate" },
      { id: "first", name: "First talk", tone: "blue" },
      { id: "second", name: "Second talk", tone: "violet" },
      { id: "in", name: "Invested", tone: "green" },
      { id: "passed", name: "Passed", tone: "red" },
    ],
    [
      { id: "cheque", name: "Usual cheque", type: "money", width: 120 },
      { id: "asked", name: "Asked about", type: "text", width: 220 },
    ],
    [
      ["elin", "in", 60, { cheque: 400_000, asked: "Ten new customers a quarter" }],
      ["marcus", "in", 60, { cheque: 400_000 }],
      ["ruth", "in", 58, { cheque: 250_000, asked: "How long customers stay" }],
      ["tobias", "in", 55, { cheque: 25_000 }],
      ["leonor", "second", 11, { cheque: 50_000, asked: "Plans for Spain" }],
      ["noor", "first", 6, { cheque: 20_000, asked: "Payroll in the product" }],
      ["maeve", "meet", 4, { cheque: 15_000 }],
    ],
  ),
  list(
    "event-march",
    "Event guests in March",
    "person",
    PRIYA,
    12,
    [
      { id: "invite", name: "To invite", tone: "slate" },
      { id: "invited", name: "Invited", tone: "blue" },
      { id: "coming", name: "Coming", tone: "green" },
      { id: "no", name: "Not coming", tone: "red" },
    ],
    [
      { id: "speaks", name: "Speaks", type: "check", width: 88 },
      {
        id: "dinner",
        name: "Dinner",
        type: "select",
        options: options("Yes", "No", "Vegetarian"),
        width: 110,
      },
    ],
    [
      ["dalia", "coming", 9, { speaks: true, dinner: "Yes" }],
      ["gareth", "coming", 8, { dinner: "Yes" }],
      ["ines", "invited", 7],
      ["ruben", "invited", 7],
      ["callum", "coming", 6, { dinner: "Vegetarian" }],
      ["astrid", "coming", 6, { dinner: "Yes" }],
      ["hanne", "no", 5],
      ["tomas", "invite", 3],
      ["beatriz", "invite", 3],
      ["sofie", "invited", 5],
      ["owen", "invited", 5],
      ["lotte", "invited", 4],
      ["elin", "coming", 8, { dinner: "No" }],
      ["ruth", "coming", 8, { dinner: "Vegetarian" }],
      ["joost", "invited", 6],
      ["maeve", "coming", 4, { dinner: "Yes" }],
      ["daan", "invite", 3],
      ["ada", "invite", 3],
    ],
  ),
];

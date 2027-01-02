import type { Field } from "@/sync/records/types";

type OwnType = NonNullable<Field["own_type"]>;

const option = (id: string, name: string, colour: "blue" | "green" | "amber") => ({
  ...{ id, name, colour },
});
const asks = {
  text: ["contains", "empty", "filled"],
  amount: ["more_than", "less_than", "empty", "filled"],
  chosen: ["is", "is_not", "empty", "filled"],
  days: [
    ...(["before", "after", "in_last", "in_next", "more_than_ago"] as const),
    ...(["more_than_away", "during", "empty", "filled"] as const),
  ],
} satisfies Record<string, Field["operators"]>;
const line = { type: "text", longest: 2000, lines: false, operators: asks.text } as const;
const north = [
  option("north", "North", "blue"),
  option("south", "South", "green"),
  option("west", "West", "amber"),
];
const number = { type: "number", whole: false, operators: asks.amount } as const;
const types = {
  text: line,
  link: line,
  number,
  rating: number,
  money: { type: "money", currencies: ["EUR"], operators: asks.amount },
  date: { type: "date", operators: asks.days },
  choice: { type: "choice", options: north, operators: asks.chosen },
  several: { type: "choice", options: north, most: 250, operators: asks.chosen },
  yes_no: { type: "yes_no", operators: ["is"] },
  person: { type: "person", edits: false, operators: asks.chosen },
} as const;

/** A field that a team added, as the server describes it. */
export const own = (type: OwnType, name: string = type): Field =>
  ({
    ...{ id: `id-${type}`, own_type: type, ask: false, field: `own.${type}`, name },
    ...{ most: null, needed: false, made: false },
    ...types[type],
  }) as Field;
export const everyType = Object.keys(types) as OwnType[];

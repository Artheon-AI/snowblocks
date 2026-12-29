// PROTOTYPE ONLY. What a filter can ask, without anything that is drawn: the words on its chip, the
// ways to ask, what a new one starts with, the dates to choose from, and what somebody typed.
import { addDays, readDate } from "./dates";
import { memberName } from "./marks";
import { blank, recordIn, type Data, type Field, type Filter, type Op, type Value } from "./model";
import { euro } from "./schema";
import { OP_NAME, OPS, optionOf, periodDays, PERIODS, relativeDay } from "./values";

/** What a condition asks, without the field it asks about. */
export type Ask = { op: Op; value: Value; orEmpty?: boolean };

// ---------------------------------------------------------------- what a condition says

const days = (count: number) => `${String(count)} ${count === 1 ? "day" : "days"}`;
/** "Company › Status" is how a column says it. In a sentence it is the company's status. */
export const spoken = (field: Field): string => {
  const [via, end] = field.name.split(" › ");
  return end ? `${via ?? ""}’s ${end.charAt(0).toLowerCase()}${end.slice(1)}` : field.name;
};

/** Whether "Empty" stands at the end of its values. A stage is never empty, and a next step is
 *  only ever empty or filled in, which is its way and not its value. */
export const canBeEmpty = (field: Field): boolean =>
  OPS[field.type].includes("empty") && field.type !== "status" && field.type !== "step";

/** The verb and the value: "is more than" and "30 days ago". Without a value the verb says it all. */
export function says(data: Data, field: Field, filter: Ask): [verb: string, value: string] {
  const { op, value } = filter;
  if (op === "empty" && canBeEmpty(field)) return ["is", "empty"];
  if (op === "empty" || op === "filled") return [OP_NAME[op], ""];
  const ago = op === "before" && typeof value === "number";
  const ahead = op === "after" && typeof value === "number";
  if (blank(value)) return [OP_NAME[op], "…"];
  if (field.type === "date") {
    if (op === "past" || op === "coming") return [OP_NAME[op], days(Number(value))];
    if (op === "during" && typeof value === "string") return ["is", value];
    if (ago && value < 0) return ["is more than", `${days(-value)} ago`];
    if (ahead && value > 0) return ["is more than", `${days(value)} away`];
    return [OP_NAME[op], relativeDay(value)];
  }
  if (Array.isArray(value)) {
    const names = value.map((id) =>
      field.type === "user"
        ? (memberName(id).split(" ")[0] ?? "")
        : field.type === "record" || field.type === "records"
          ? (recordIn(data, id)?.name ?? "")
          : (optionOf(field, id)?.name ?? id),
    );
    const said =
      names.length > 3
        ? `${names.slice(0, 2).join(", ")} or ${String(names.length - 2)} more`
        : names.length > 1
          ? `${names.slice(0, -1).join(", ")} or ${names.at(-1) ?? ""}`
          : (names[0] ?? "");
    return [OP_NAME[op], said];
  }
  if (typeof value === "boolean") return ["is", value ? "yes" : "no"];
  if (typeof value === "number")
    return [
      OP_NAME[op],
      field.type === "money" || field.type === "value"
        ? euro(value)
        : field.type === "days"
          ? days(value)
          : field.type === "rating"
            ? stars(value)
            : value.toLocaleString("en-GB"),
    ];
  return [OP_NAME[op], String(value as string)];
}
export const stars = (count: number): string =>
  `${String(count)} ${count === 1 ? "star" : "stars"}`;

// ---------------------------------------------------------------- the ways to ask

export type Way = {
  id: string;
  name: string;
  on: boolean;
  /** The question it turns this one into. Without a value the value is asked for next. */
  to: Ask;
  /** Its value is still a guess, so it is asked for next. */
  guess?: boolean;
};

/** One for each verb a field can have. A date has one more, because "before" also counts days. */
export function waysOf(field: Field, filter: Filter): Way[] {
  const { op, value } = filter;
  const orEmpty = filter.orEmpty ? { orEmpty: true } : {};
  if (field.type !== "date")
    return OPS[field.type].map((one) => ({
      id: one,
      name: OP_NAME[one],
      on: op === one,
      to:
        one === "empty" || one === "filled"
          ? { op: one, value: null }
          : // Whoever is left out is left out, so "or empty" has nothing to add there.
            { op: one, value, ...(one === "not" ? {} : orEmpty) },
    }));
  const number = typeof value === "number";
  const count = number && value !== 0 ? Math.abs(value) : null;
  const day = typeof value === "string" && /^\d{4}-/.test(value) ? value : null;
  const counted = (sign: 1 | -1) => (count === null ? null : count * sign);
  const ways: Way[] = [
    {
      id: "during",
      name: OP_NAME.during,
      on: op === "during",
      to: { op: "during", value: op === "during" ? value : null, ...orEmpty },
    },
    {
      id: "coming",
      name: OP_NAME.coming,
      on: op === "coming",
      to: { op: "coming", value: counted(1), ...orEmpty },
    },
    {
      id: "past",
      name: OP_NAME.past,
      on: op === "past",
      to: { op: "past", value: counted(1), ...orEmpty },
    },
    {
      id: "ago",
      name: "is more than … ago",
      on: op === "before" && number,
      to: { op: "before", value: counted(-1) ?? -30, ...orEmpty },
      guess: count === null,
    },
    {
      id: "before",
      name: OP_NAME.before,
      on: op === "before" && !number,
      to: { op: "before", value: day, ...orEmpty },
    },
    {
      id: "after",
      name: number && op === "after" ? "is more than … away" : OP_NAME.after,
      on: op === "after",
      to: { op: "after", value: op === "after" ? value : day, ...orEmpty },
    },
    { id: "empty", name: OP_NAME.empty, on: op === "empty", to: { op: "empty", value: null } },
    { id: "filled", name: OP_NAME.filled, on: op === "filled", to: { op: "filled", value: null } },
  ];
  // Nothing was created in the next 30 days.
  return ways.filter((way) => way.id !== "coming" || !field.behind || way.on);
}

/** What a field is asked for first. Only its value is missing, so that is what opens. */
export const newFilter = (field: Field, path: string): Filter => {
  const op: Op = field.type === "date" ? "during" : (OPS[field.type][0] ?? "is");
  return {
    id: `${path}-${String(Date.now())}`,
    field: path,
    op,
    value: field.type === "check" ? true : op === "is" ? [] : null,
  };
};

/** Another field takes the question over where it makes sense there too. */
export function otherField(filter: Filter, from: Field, to: Field, path: string): Filter {
  const same =
    from.type === to.type && from.to === to.to && !["select", "multi", "status"].includes(to.type);
  const fresh = newFilter(to, path);
  return same ? { ...filter, field: path } : { ...fresh, id: filter.id };
}

// ---------------------------------------------------------------- the dates

export type Line = { id: string; name: string; ask: Ask };

const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const period = (name: string): Line => ({
  id: name,
  name: upper(name),
  ask: { op: "during", value: name },
});
const next = (count: number): Line => ({
  id: "coming",
  name: `In the next ${days(count)}`,
  ask: { op: "coming", value: count },
});
const last = (count: number): Line => ({
  id: "past",
  name: `In the last ${days(count)}`,
  ask: { op: "past", value: count },
});
const ago = (count: number): Line => ({
  id: "ago",
  name: `More than ${days(count)} ago`,
  ask: { op: "before", value: -count },
});
const away = (count: number): Line => ({
  id: "away",
  name: `More than ${days(count)} away`,
  ask: { op: "after", value: count },
});
const before = (day: string): Line => ({
  id: "before",
  name: `Before ${relativeDay(day)}`,
  ask: { op: "before", value: day },
});
const after = (day: string): Line => ({
  id: "after",
  name: `After ${relativeDay(day)}`,
  ask: { op: "after", value: day },
});

const NOW = ["today", "this week", "this month", "this quarter", "this year"];
const AHEAD = ["tomorrow", "next week", "next month", "next quarter"];
const BACK = ["last week", "last month", "last quarter", "last year"];
const rows = (names: string[], first = 1) =>
  names.map((name, index) => ({ ...period(name), row: first + index }));
/**
 * The dates people name: now, and beside each what is ahead or back, so that "This month" and
 * "Next month" share a row. Under them the days counted from today.
 */
export const datesOf = (side: "ahead" | "back") => ({
  now: rows(NOW),
  beside: side === "ahead" ? rows(AHEAD) : rows(BACK, 2),
  counted: side === "ahead" ? [next(30)] : [last(30), ago(30)],
});
export const DAY_COUNTS = [7, 14, 30, 60, 90];

const NUMBERS: Record<string, number> = { a: 1, one: 1, two: 2, three: 3, four: 4, six: 6 };
const UNITS = [
  { name: "day", days: 1 },
  { name: "week", days: 7 },
  { name: "month", days: 30 },
  { name: "year", days: 365 },
];

/**
 * What somebody typed about a date, as the lines they can mean: "next q", "45", "30 days ago",
 * "before 20 jan", "empty". The first is the likeliest.
 */
export function readAsk(field: Field, typed: string): Line[] {
  const orEmpty = /\s+or (is )?empty$/i.test(typed);
  const said = typed
    .trim()
    .toLowerCase()
    .replace(/\s+or (is )?empty$/, "")
    .replace(/^is\s+/, "")
    .replace(/\s+/g, " ");
  if (!said) return [];
  // "In the" is on its way to a number of days.
  const usual = (field.behind ? [ago(30), last(30)] : [next(30), last(30), ago(30)]).filter(
    ({ name }) => said.length > 1 && name.toLowerCase().startsWith(said),
  );
  const lines = usual.length
    ? usual
    : [...named(field, said), ...counted(field, said), ...onDays(said)];
  if ("empty".startsWith(said) || /^(no|not set|no date|none|never)$/.test(said))
    lines.push({ id: "empty", name: "Empty", ask: { op: "empty", value: null } });
  if ((said.length > 1 && "filled in".startsWith(said)) || /^(not empty|any)$/.test(said))
    lines.push({ id: "filled", name: "Filled in", ask: { op: "filled", value: null } });
  return orEmpty
    ? lines.map((line) => ({
        ...line,
        name: `${line.name} or empty`,
        ask: { ...line.ask, orEmpty: true },
      }))
    : lines;
}

/** A period by the beginnings of its words, in any order: "next q", "quarter". */
function named(field: Field, said: string): Line[] {
  const words = said.split(" ");
  return [...NOW, ...(field.behind ? [] : AHEAD), ...BACK]
    .filter((name) => words.every((word) => name.split(" ").some((part) => part.startsWith(word))))
    .map(period);
}

/** A number of days, weeks or months, with or without where it counts from. */
function counted(field: Field, said: string): Line[] {
  const found =
    /^([a-z ]*?)\s*\b(\d{1,4}|a|one|two|three|four|six)(?:\s*([a-z]+))?( [a-z ]+)?$/.exec(said);
  if (!found) return [];
  const [, lead = "", amount = "", word = "", rest = ""] = found;
  const unit = UNITS.find(({ name }) => word && name.startsWith(word.replace(/(.)s$/, "$1")));
  const digits = /^\d/.test(amount);
  // "20 j" is on its way to a day of January, and "a" alone counts nothing.
  if (!unit && (word !== "" || !digits)) return [];
  const count = (digits ? Number(amount) : (NUMBERS[amount] ?? 0)) * (unit?.days ?? 1);
  if (count === 0) return [];
  const tail = rest.trim();
  const whole = `${lead} ${tail}`;
  const lines = field.behind ? [ago(count), last(count)] : [next(count), last(count), ago(count)];
  if (/\b(away|ahead|from now)$/.test(tail)) return field.behind ? [] : [away(count)];
  if (tail && !"ago".startsWith(tail)) return [];
  if (tail || /\b(more|over|older|no|not|without|before|for)\b/.test(whole)) return [ago(count)];
  if (/\b(last|past)\b/.test(lead)) return [last(count)];
  if (/\b(next|in|within)\b/.test(lead)) return lines.filter((line) => line.id === "coming");
  return lead ? [] : lines;
}

/** Before or after a day, or the edge of a period: "before 20 jan", "after next month". */
function onDays(said: string): Line[] {
  const lead = /^(before|after|since|until|by)\s+/.exec(said)?.[1];
  const day = said.replace(/^(before|after|since|until|by|on)\s+/, "");
  const edge = lead ? PERIODS.find((name) => name === day) : undefined;
  if (!lead && PERIODS.some((name) => name.startsWith(day))) return [];
  const [first, end] = edge ? periodDays(edge) : [readDate(day), readDate(day)];
  // "In 45 days" is a stretch here, and not the day at its end.
  if (!first || !end || (!lead && /^in\b/.test(day))) return [];
  // "Since", "until" and "by" count the day they name. A filter leaves its day out, so it names the
  // day beside it.
  if (lead === "since") return [after(addDays(first, -1))];
  if (lead === "until" || lead === "by")
    // "Until next month" is said for its end and for its beginning.
    return [before(addDays(end, 1)), ...(first === end ? [] : [before(first)])];
  if (lead === "before") return [before(first)];
  return lead ? [after(end)] : [before(first), after(end)];
}

/** The line that says what a filter asks now. */
export function lineOf({ op, value }: Ask): Line | undefined {
  if (blank(value)) return undefined;
  const said = typeof value === "string" ? value : "";
  if (op === "during") return period(said);
  if (op === "coming") return next(Number(value));
  if (op === "past") return last(Number(value));
  if (typeof value === "number") return op === "before" ? ago(-value) : away(value);
  return op === "before" ? before(said) : after(said);
}
export const sameAsk = (a: Ask, b: Ask): boolean => a.op === b.op && a.value === b.value;

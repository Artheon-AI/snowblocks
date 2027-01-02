import { addDays, type Days } from "@/lib/days";
import { cellsOf } from "./columns";
import type { At } from "./edits";
import { cellsAt, pathsOf } from "./paths";
import type { About, Field, Kind, RecordData, Words } from "./types";

const noWords: Record<string, Words> = {};

/** What the blocks say about their kinds, whatever stands in a record. */
export function createKinds(kinds: Kind[], fields: ReadonlyMap<string, Field[]>) {
  const of = (kind: string) => kinds.find(({ name }) => name === kind);
  /** An option of a choice, by its ID. */
  function optionIn(kind: string, field: string, chosen: unknown) {
    const is = fields.get(kind)?.find((one) => one.field === field);
    return is?.type === "choice" ? is.options.find((one) => one.id === chosen) : undefined;
  }
  /** The option that a record has in this field. */
  const optionOf = (record: RecordData, field: string) =>
    optionIn(record.kind, field, (record as Record<string, unknown>)[field]);
  const answers = {
    /** What the option of a choice is called, also one that the team removed meanwhile. */
    optionName: ({ kind, column }: Pick<At, "kind" | "column">, id = "") =>
      optionIn(kind, column, id)?.name ?? "another stage",
    /** The cell that says more about one of this kind where people choose one by its name. */
    besideName: (kind: string) => of(kind)?.beside,
    /** The cells that a table of this kind can have a column of. */
    cellsOf: (kind: string) => {
      const own = fields.get(kind) ?? [];
      const there = pathsOf(own).flatMap((path) => {
        const [its, all] = [of(path.kind), fields.get(path.kind)];
        return its && all ? cellsAt(path, its, all) : [];
      });
      return [...cellsOf(of(kind)!, own), ...there];
    },
    /** Whether a record says this only in an answer about itself, and not where another one leads to it. */
    isWorkedOut: ({ kind, column }: Pick<At, "kind" | "column">) =>
      !!of(kind)?.workedOut?.includes(column),
    /** Of which record a cell shows something, if it is not its own. */
    borrows: ({ kind, column }: Pick<At, "kind" | "column">) => of(kind)?.borrows?.[column],
    /** How a sentence says what a change did to the fields of a kind, see `Words`. */
    words: (kind: string) => of(kind)?.words ?? noWords,
    /** What people call a change of these fields by. What a card says beside its column is not it. */
    namedBy(kind: string, set: string[]) {
      const column = of(kind)?.board?.column;
      return column && set.includes(column) ? [column] : set;
    },
    /** The column whose amounts a table of this kind adds up. */
    sumOf: (kind: string) => of(kind)?.sum,
    /** What a cell says to whoever changes it where its record is not so. */
    onlyWhere: ({ kind, column }: Pick<At, "kind" | "column">) => of(kind)?.only?.[column]?.why,
    /** What one of this kind is always about, such as "a company or a contact". */
    needsOneOf: (kind: string) => of(kind)?.together?.needs,
    /** The first and the last day that a cell can say, from the day that it is. */
    daysOf({ kind, column }: Pick<At, "kind" | "column">, today: string): Days {
      const { field = "", operators = [] } =
        fields.get(kind)?.find((one) => one.field === column) ?? {};
      if (of(kind)?.ahead?.includes(field)) return { first: addDays(today, 1) };
      // A list can be asked for the days that come, unless none of them ever does.
      return operators.length && !operators.includes("in_next") ? { last: today } : {};
    },
    /** What to say to whoever emptied this cell, if another one says nothing either. */
    together: ({ kind, column }: Pick<At, "kind" | "column">) => {
      const { fields: those, says } = of(kind)?.together ?? {};
      return those?.includes(column.replace(/\W.*$/s, "")) ? says : undefined;
    },
  };
  /** Whether records of another kind say something of one of these, as a deal does of its tasks. */
  const isSaidElsewhere = (those: { kind: string }[]) =>
    kinds.some(({ follows = [] }) => those.some(({ kind }) => follows.includes(kind)));
  /** The kinds beside its own whose changes and records can be on the timeline of a record. */
  const onTimelineOf = ({ kind, fields }: About) => [
    ...((!fields && of(kind ?? "")?.joins) || []),
    ...kinds.filter(({ isEntry }) => isEntry && !fields).map(({ name }) => name),
  ];
  return { of, isSaidElsewhere, onTimelineOf, optionIn, optionOf, answers };
}

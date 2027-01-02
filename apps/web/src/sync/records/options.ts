import type { Field, FieldPart, Option, OptionChange } from "./types";

type Pending = {
  id: string;
  change: OptionChange;
  saved?: number;
  /** The server first gives its many records another one. */
  isGoing?: boolean;
};
type Choosing = Field | FieldPart;

/** The options of a list after somebody changed one of them. */
export function changed(all: Option[], change: OptionChange, isGoing = false): Option[] {
  const { id } = change;
  if ("remove" in change)
    return all.map((one) =>
      one.id === id ? { ...one, [isGoing ? "removing" : "removed"]: true } : one,
    );
  const { place, numbers, ...says } = "add" in change ? change.add : change.edit;
  const was = all.find((one) => one.id === id);
  // Whoever knows neither it nor its neighbour has another list.
  const beside = place && ("above" in place ? place.above : place.below);
  if (!was && !all.some((one) => one.id === beside)) return all;
  if (was && "add" in change) return all;
  const kept = Object.entries({ ...was?.numbers, ...numbers }).flatMap(([name, value]) =>
    value === null ? [] : [[name, value] as const],
  );
  const next: Option = {
    ...{ id, name: "", colour: "slate", ...was, ...says },
    numbers: Object.fromEntries(kept),
  };
  if (!place) return all.map((one) => (one === was ? next : one));
  const others = all.filter((one) => one !== was);
  const at = others.findIndex((one) => one.id === beside);
  return others.toSpliced("above" in place ? at : at + 1, 0, next);
}

/**
 * What this person changes about the options of the team, until an answer that has it is here. So
 * every place that shows them follows at once.
 */
export function createOptions(again: () => void) {
  let all: Pending[] = [];
  let times = 0;
  /** At which moment the fields of a kind were asked for that the page has. */
  const read = new Map<string, number>();
  const over = <T extends Choosing>(is: T, pending: Pending[]): T =>
    is.type === "choice"
      ? {
          ...is,
          options: pending.reduce(
            (options, { change, isGoing }) => changed(options, change, isGoing),
            is.options,
          ),
        }
      : is;
  return {
    show(id: string, change: OptionChange) {
      all = [...all, { id, change }];
      again();
    },
    /** The server has it, so the next answer does as well. */
    saved(id: string, isGoing = false) {
      times++;
      all = all.map((one) => (one.id === id ? { ...one, saved: times, isGoing } : one));
      again();
    },
    drop(id: string) {
      all = all.filter((one) => one.id !== id);
      again();
    },
    clear: () => void (all = []),
    /** Somebody asks for the fields now. */
    moment: () => times,
    answered(kind: string, moment: number) {
      read.set(kind, moment);
      all = all.filter(({ saved }) => !saved || [...read.values()].some((at) => at < saved));
    },
    /** The fields of a kind with everything that its last answer did not have yet. */
    over(kind: string, fields: Field[]): Field[] {
      const at = read.get(kind) ?? 0;
      // One that goes stays until it is gone, because its records can take a while.
      const left = all.filter(({ saved, change }) => (saved ? saved > at : !("remove" in change)));
      if (!left.length) return fields;
      return fields.map((is) => ({
        ...over(is, left),
        ...(is.parts && { parts: is.parts.map((part) => over(part, left)) }),
      }));
    },
  };
}

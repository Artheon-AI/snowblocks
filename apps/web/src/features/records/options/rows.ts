import { cleanName, optionName } from "@/sync/records/option-name";
import type { OptionRow, SeenOption } from "@/sync/records/types";
import { colours } from "./colour";

/** An option in a form that is not saved yet. It keeps its key while somebody types in its line. */
export type Row = SeenOption & {
  key: string;
  /** The server has none with this ID. */
  isNew?: true;
  /** What somebody else called it since, while this person calls it something else. */
  theirs?: string;
  /** Somebody else removed it while this person was changing it. */
  isGone?: true;
};
/** One that goes when the form is saved, and the one that its records get, or "none". */
export type Going = SeenOption & { to?: string };
/** The options of a form: as they are to be, and what somebody saw when they began. */
export type Draft = { rows: Row[]; going: Going[]; saw: SeenOption[] };

/** One more, in the colour that comes next after so many. */
export const freshRow = (at: number, name = ""): Row => {
  const id = crypto.randomUUID();
  return { id, key: id, name, colour: colours[at % colours.length]!, isNew: true };
};
const seenOf = ({ id, name, colour }: SeenOption): SeenOption => ({ id, name, colour });
export const draftOf = (options: SeenOption[]): Draft => ({
  rows: options.map((one) => ({ ...seenOf(one), key: one.id })),
  going: [],
  saw: options.map(seenOf),
});
/** The first ones of a new field, which are still empty. */
export const firstRows = (): Draft => ({
  ...{ rows: [freshRow(0), freshRow(1)], going: [], saw: [] },
});

const isSame = (one: SeenOption, other: SeenOption) =>
  one.name === other.name && one.colour === other.colour;
const idsOf = (all: { id: string }[]) => all.map(({ id }) => id).join();
/** A line without a name is not there yet. One that had a name has to get one again. */
const isThere = ({ isNew, name }: Row) => !isNew || !!name.trim();

/** Whether the options are to be something else than they are. */
export const isChanged = ({ rows, going, saw }: Draft) => {
  const all = rows.filter(isThere);
  return (
    going.length > 0 ||
    idsOf(all) !== idsOf(saw) ||
    all.some((row, at) => !isSame({ ...row, name: cleanName(row.name) }, clean(saw[at]!)))
  );
};
const clean = (one: SeenOption) => ({ ...one, name: cleanName(one.name) });

/** What the server gets: all that are there in their order, and then those that go. */
export const sentRows = ({ rows, going, saw }: Draft): OptionRow[] => [
  ...rows.filter(isThere).map(({ id, name, colour, isNew }) => {
    // One that nobody renamed stays as it is written.
    const was = saw.find((one) => one.id === id)?.name;
    const says = was !== undefined && cleanName(was) === cleanName(name) ? was : cleanName(name);
    return { id, name: says, colour, ...(isNew && { new: true as const }) };
  }),
  ...going.map(({ to, ...one }) => ({ ...one, remove: to ? { to } : {} })),
];

/** The IDs of those whose name another one before them has. What was so before can stay. */
export function doubles({ rows, saw }: Pick<Draft, "rows" | "saw">) {
  const isOld = ({ id, name }: Row) => saw.some((one) => one.id === id && one.name === name);
  const named = rows.filter(({ name }) => name.trim());
  return named.flatMap((row, at) => {
    const others = named.filter(
      (one) => one !== row && optionName(one.name) === optionName(row.name),
    );
    if (!others.length || isOld(row)) return [];
    // Of two new ones the second is the one too many.
    return others.some((one) => isOld(one) || named.indexOf(one) < at) ? [row.id] : [];
  });
}

/** Puts these after the line that stands before them in `order`, as far as that is still there. */
const joined = (all: Row[], more: Row[], order: Row[]) =>
  more.reduce((rows, row) => {
    const before = order.slice(
      0,
      order.findIndex(({ key }) => key === row.key),
    );
    const last = before.findLast(({ key }) => rows.some((one) => one.key === key));
    return rows.toSpliced(last ? rows.findIndex(({ key }) => key === last.key) + 1 : 0, 0, row);
  }, all);

/**
 * What a form becomes once somebody else changed the options. Their order and their names come in,
 * and what this person wrote stays, also in the line of one that is gone.
 */
export function merged({ rows, going, saw }: Draft, now: SeenOption[]): Draft {
  const next = now.map(seenOf);
  if (JSON.stringify(next) === JSON.stringify(saw)) return { rows, going, saw };
  const was = new Map(saw.map((one) => [one.id, one]));
  const mine = new Map(rows.map((row) => [row.id, row]));
  const left = going.filter(({ id }) => next.some((one) => one.id === id));
  const there = next
    .filter(({ id }) => !left.some((one) => one.id === id))
    .map((one): Row => {
      const [row, before] = [mine.get(one.id), was.get(one.id)];
      if (!row || !before) return { ...one, key: one.id };
      const isNamed = row.name !== before.name;
      const { theirs = undefined } = one.name !== before.name ? { theirs: one.name } : row;
      return {
        ...{ id: one.id, key: row.key },
        name: isNamed ? row.name : one.name,
        colour: row.colour === before.colour ? one.colour : row.colour,
        ...(isNamed && theirs && theirs !== row.name && { theirs }),
      };
    });
  const own = rows.flatMap((row): Row[] => {
    if (row.isNew) return [row];
    const before = was.get(row.id);
    const isLost = before && !next.some(({ id }) => id === row.id);
    // They typed something in it, so it can become a new one.
    return isLost && row.name !== before.name
      ? [{ ...row, id: crypto.randomUUID(), isNew: true, isGone: true }]
      : [];
  });
  const isArranged =
    idsOf(rows.filter(({ isNew }) => !isNew)) !==
    idsOf(saw.filter(({ id }) => !going.some((one) => one.id === id)));
  if (!isArranged) return { rows: joined(there, own, rows), going: left, saw: next };
  // They made an order of their own, and the lines of others go where those put them.
  const kept = rows.flatMap(({ key }) => [...there, ...own].find((row) => row.key === key) ?? []);
  const added = there.filter(({ key }) => !kept.some((row) => row.key === key));
  return { rows: joined(kept, added, there), going: left, saw: next };
}

/** The same with those that were to go, because the server cannot do that. */
export const backAgain = ({ rows, going, saw }: Draft): Draft => ({
  rows: joined(
    rows,
    going.map((one) => ({ ...seenOf(one), key: one.id })),
    saw.map((one) => ({ ...one, key: one.id })),
  ),
  ...{ going: [], saw },
});

import { useEffect, useEffectEvent, useState } from "react";

import type { Leaving } from "@/features/records/leaving";
import type { Spot } from "@/features/records/way-back";
import type { Step } from "./keys";
import type { Goal } from "./use-finds";
import type { RowsHeld } from "./use-rows-held";

/** The cell that is chosen, and what they typed to open it. */
type Chosen = Goal & { isEdited: boolean; typed?: string | undefined };
/** Where somebody is in a table. */
export type Selected = Chosen & {
  /** Where its row stands, or stood when that was known last. */
  row: number;
  /** While it is not, the keys are about a row that nobody knows yet. */
  isKnown: boolean;
};

/** What the cursor asks the table, and what the table hears from it. */
type Table = {
  /** The first row in sight, and how many rows one screen goes on. */
  inSight: () => { first: number; page: number };
  /** Show this cell. With the keyboard, whoever was elsewhere goes on in the table. */
  reveal: (cell: { row: number; column: number }, withKeyboard: boolean) => void;
  /** A key led to the row of another record. */
  follow: (id: string) => void;
  /** They left a cell of this record that was open. */
  finish: (id: string) => void;
};

/**
 * Which cell of a table is selected, and whether it is open. `at` says where that is, and nobody
 * else changes it but with three verbs:
 *
 * - `select` a cell, or the one that a step leads to. What was on its way before is called off.
 *   Without a cell none is selected. "start" is where the keys begin, unless there is one already.
 *   It is false where a step from cell to cell leads out of the table, and then nothing happens.
 * - `edit` the selected cell, with the letters that open it.
 * - `leave` the open cell, and go on from it. Whoever leaves the "table" begins anew after that.
 *
 * It knows the order of the rows and of the columns, and not what is in them. A row that is not
 * loaded is sought by itself, and so is the cell of before after somebody comes back.
 */
export function useCursor(
  {
    rows: { list, ids, count = 0, isReading, isBeginning, failed },
    names,
    upTo,
    before,
    opened,
    asked,
    found,
  }: {
    rows: RowsHeld;
    /** The columns in their order. */
    names: string[];
    /** So many rows the table needs for itself. */
    upTo: number;
    /** Where they were when they left the table last. */
    before: Spot["cell"];
    /** The record that is open over the table. It goes along with whoever goes on there. */
    opened: string | undefined;
    /** A cell to go to. Each time it is another object. */
    asked: Goal | undefined;
    /** The cell in which the search stands. Each time it is another object. */
    found: Goal | undefined;
  },
  table: Table,
) {
  const [selected, setSelected] = useState<Chosen | undefined>(() => {
    const { id, column } = before ?? {};
    return id && column && names.includes(column) ? { id, column, isEdited: false } : undefined;
  });
  const row = selected ? ids.indexOf(selected.id) : -1;
  const place = selected ? names.indexOf(selected.column) : 0;
  const isAll = ids.length >= count;
  /** Their cell of before is further down than the rows that are known. */
  const isReturning = !!selected && selected.id === before?.id && !failed && !isAll;
  /** Its row can still come. */
  const isMoving = isReading || isBeginning || isReturning;

  /** The column whose last row they want to see, once all rows are known. */
  const [wanted, want] = useState<number>();
  /** The search stands in a row that is not known yet. */
  const [sought, seek] = useState<Goal>();
  const isFar = wanted !== undefined || !!sought || (row < 0 && isReturning);
  const far = isFar ? Math.max(count, ids.length) : upTo;
  useEffect(() => void list.reach(far), [list, far, ids]);

  /** A cell to show, with the keyboard or without. Each time it is another object. */
  const [goal, setGoal] = useState<Goal & { isQuiet?: boolean; isByKey?: boolean }>();
  function goTo({ id, column }: Goal, how: { isQuiet?: boolean; isByKey?: boolean } = {}) {
    setGoal({ id, column, ...how });
    setSelected({ id, column, isEdited: false });
  }
  const placeOf = ({ id, column }: Goal) => ({
    row: ids.indexOf(id),
    column: names.indexOf(column),
  });

  /** The record that is open, or was until they closed it. */
  const [lastOpened, setLastOpened] = useState(opened);
  // One that was just added comes into a list that is all here a moment later.
  if (opened !== undefined && opened !== lastOpened && (ids.includes(opened) || !isAll)) {
    setLastOpened(opened);
    // The table goes along with whoever goes on in the record beside it.
    if (opened !== selected?.id && ids.includes(opened))
      goTo({ id: opened, column: selected?.column ?? names[0]! }, { isQuiet: true });
  }
  if (wanted !== undefined && isAll) {
    want(undefined);
    if (ids.length) goTo({ id: ids.at(-1)!, column: names[wanted]! }, { isByKey: true });
  }
  // Whoever comes back to another cell stays there.
  const [answeredFound, setAnsweredFound] = useState(selected ? found : undefined);
  if (found !== answeredFound) {
    setAnsweredFound(found);
    seek(found);
  }
  if (sought && (ids.includes(sought.id) || isAll)) {
    seek(undefined);
    // The keyboard stays in the search.
    if (ids.includes(sought.id)) goTo(sought, { isQuiet: true });
  }

  // The cell of a record stays selected in another list, wherever it stands there. Where it does
  // not, or so far down that nobody knows, no cell is selected, because the keys would change
  // somebody else. In the same list the next row takes the place of one that went out of it. What
  // they typed is saved by then.
  const [last, setLast] = useState({
    ...{ list, known: ids.length },
    row: row < 0 ? (before?.row ?? row) : row,
  });
  if (!(selected && row < 0 && isMoving)) {
    const isOther = last.list !== list;
    if (selected && row < 0) {
      // Fewer are known only when some were taken out.
      const isOut = !isOther && (isAll || ids.length < last.known);
      const id = isOut ? ids[Math.min(last.row, ids.length - 1)] : undefined;
      setSelected(id === undefined ? undefined : { id, column: selected.column, isEdited: false });
    } else if (selected?.isEdited && isOther)
      setSelected({ id: selected.id, column: selected.column, isEdited: false });
    if (isOther || last.known !== ids.length || (row >= 0 && last.row !== row))
      setLast({ list, row: row < 0 ? last.row : row, known: ids.length });
    if (isOther && lastOpened !== opened) setLastOpened(opened);
  }
  // They hid its column, or somebody deleted its field. Nobody asks what is in that any more.
  const beside =
    selected && place < 0 ? { id: selected.id, column: names[0]!, isEdited: false } : undefined;
  // Whoever typed in there still has the keyboard in the table.
  if (beside && selected?.isEdited) goTo(beside);
  else if (beside) setSelected(beside);

  const [answered, setAnswered] = useState(asked);
  if (asked !== answered) {
    setAnswered(asked);
    if (asked) goTo(asked);
  }
  const onGoal = useEffectEvent((to: NonNullable<typeof goal>) => {
    table.reveal(placeOf(to), !to.isQuiet);
    if (to.isByKey) table.follow(to.id);
  });
  useEffect(() => {
    if (goal) onGoal(goal);
  }, [goal]);
  // Whoever goes to another page while they type leaves the cell.
  const onEnd = useEffectEvent(() => {
    if (selected?.isEdited) table.finish(selected.id);
  });
  useEffect(() => () => onEnd(), []);

  /** To this cell instead, which is not open. */
  function put(to: Goal | undefined) {
    if (selected?.isEdited) table.finish(selected.id);
    setSelected(to && { id: to.id, column: to.column, isEdited: false });
  }
  /** To the cell at this place, or to the last one before the edge. */
  function go(index: number, column: number) {
    const id = ids[Math.max(0, Math.min(ids.length - 1, index))];
    const name = names[Math.max(0, Math.min(names.length - 1, column))];
    if (!id || !name) return;
    put({ id, column: name });
    table.reveal(placeOf({ id, column: name }), false);
    if (id !== selected?.id) table.follow(id);
  }
  /** Where the keys begin while no cell is selected: at that record, or at the first in sight. */
  function start() {
    const own = lastOpened === undefined ? -1 : ids.indexOf(lastOpened);
    return { row: own < 0 ? table.inSight().first : own, isOwn: own >= 0 };
  }
  /** Whether there is a cell before or after this one, in its row or in the next. */
  function hasNext(by: 1 | -1) {
    const cell = row * names.length + place + by;
    return cell >= 0 && cell < ids.length * names.length;
  }
  /** To the cell beside it, and from the end of a row into the next one. */
  function next(by: 1 | -1) {
    if (!hasNext(by)) return go(row, place);
    const cell = row * names.length + place + by;
    go(Math.floor(cell / names.length), cell % names.length);
  }
  function take(step: Step) {
    switch (step.do) {
      case "move": {
        if (selected) return go(row + step.rows, place + step.columns);
        const { row: first, isOwn } = start();
        return go(isOwn ? first + step.rows : first, 0);
      }
      case "end":
        if (step.rows > 0) return want(step.columns ? names.length - 1 : place);
        return go(
          step.rows ? 0 : row,
          step.columns ? (step.columns > 0 ? names.length : 0) : place,
        );
      case "page":
        return go(row + step.by * table.inSight().page, place);
      case "next":
        return next(step.by);
    }
  }

  function select(to: Goal | Step | "start" | undefined) {
    if (to === "start") {
      if (selected || isReading || !ids.length) return true;
      const id = ids[start().row] ?? ids[0]!;
      // No key asked for another record, so the open one stays.
      put({ id, column: names[0]! });
      table.reveal(placeOf({ id, column: names[0]! }), false);
      return true;
    }
    const isStep = !!to && "do" in to;
    if (isStep && to.do === "next" && !hasNext(to.by)) return false;
    want(undefined);
    seek(undefined);
    if (isStep) take(to);
    else if (to?.id !== selected?.id || to?.column !== selected?.column) put(to);
    return true;
  }
  function edit(typed?: string) {
    if (selected) setSelected({ id: selected.id, column: selected.column, isEdited: true, typed });
  }
  function leave(to: Leaving | "table") {
    if (!selected) return;
    put(to === "table" ? undefined : selected);
    if (to === "table") setLastOpened(undefined);
    if (to === "down") go(row + 1, place);
    if (to === "right") next(1);
    if (to === "left") next(-1);
  }

  const at: Selected | undefined = selected && {
    ...(beside ?? selected),
    row: row < 0 ? last.row : row,
    isKnown: row >= 0,
  };
  return { at, select, edit, leave };
}

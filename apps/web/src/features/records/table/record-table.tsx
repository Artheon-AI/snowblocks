import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";

import { isLeft, type Leaving } from "@/features/records/leaving";
import { useSource } from "@/features/records/source";
import { isChosen, wayOf } from "@/features/records/way";
import { continueHere } from "@/lib/focus";
import { isElsewhere } from "@/lib/keys";
import type { RecordKind } from "@/lib/place";
import type { At } from "@/sync/records/edits";
import type { Query } from "@/sync/records/types";
import { useShown } from "@/sync/records/use-records";
import { inNote } from "./cell";
import { Foot } from "./foot";
import { Headings } from "./head";
import { actOf, type Act } from "./keys";
import type { Shown, Sort, TableLayout } from "./layout";
import { rowOf } from "./lines";
import { coveredIn, revealIn } from "./reveal";
import { Row, type Selected } from "./row";
import { RowMenu, type MenuAt } from "./row-menu";
import { SortedBy } from "./sort";
import { TickAll } from "./tick";
import type { Ticks } from "./ticks";
import type { Goal } from "./use-finds";
import { useClipboard } from "./use-clipboard";
import { useHold, type RowsHeld } from "./use-rows-held";
import { useRows } from "./use-rows";
import type { Spot } from "./views";

/** How wide the column with the ticks is, and the one that adds a column. */
const [TICK, ADD] = [36, 40];

/** All records of a kind. Only the rows in sight are drawn. */
export function RecordTable({
  kind,
  many,
  query,
  rows,
  columns: arranged,
  widthOf,
  sort,
  arrange,
  asked,
  found,
  look,
  ticks,
  filter,
  start: spot,
  leave,
  opened,
  closePeek,
  remove,
  after,
}: {
  kind: RecordKind;
  /** What all of them are called. */
  many: string;
  /** The list that somebody goes through who opens a record. */
  query: Query;
  rows: RowsHeld;
  /** The first one is the name. The fields of all are known by now. */
  columns: Shown[];
  /** How wide a column is that somebody adds. */
  widthOf: (name: string) => number;
  /** In the order that they count. */
  sort: Sort[];
  arrange: (change: TableLayout) => void;
  /** A cell to go to. Each time it is another object. */
  asked: At | undefined;
  /** The cell in which the search stands. Each time it is another object. */
  found: Goal | undefined;
  /** What somebody looks for. The cells that say it have a colour. */
  look: string;
  /** Missing for whoever only reads. */
  ticks: Ticks | undefined;
  /** A new condition about this cell. */
  filter: (name: string) => void;
  /** Where they were in it when they left it last. */
  start: Spot | undefined;
  leave: (spot: Spot) => void;
  /** The record of this table that is open over it. */
  opened: string | undefined;
  /** Missing while nothing is open over it. */
  closePeek: (() => void) | undefined;
  /** Delete several, as one change. */
  remove: (ids: string[]) => void;
  /** Stands under the last row. */
  after: ReactNode;
}) {
  const { records, canEdit, open } = useSource();
  const { list, ids, count = 0, isReading, isBeginning, failed, canUpdate: isWaiting } = rows;
  /** A column whose edge they have in their hand. */
  const [pulled, pull] = useState<Shown>();
  const columns = pulled
    ? arranged.map((one) => (one.name === pulled.name ? pulled : one))
    : arranged;
  const box = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  // Beyond the IDs that are known the table is as long as it will be.
  const length = Math.max(count, ids.length);
  const { height, from, to } = useRows(box, probe, length);
  const shown = ids.slice(from, to);

  const names = columns.map(({ name }) => name);
  const [selected, setSelected] = useState<Selected | undefined>(() => {
    const cell = spot?.cell;
    const isThere = cell && ids.includes(cell.id) && names.includes(cell.column);
    return isThere ? { ...cell, isEdited: false } : undefined;
  });
  // Whoever scrolls away can still copy the cell that they chose.
  useShown(records, selected ? [...new Set([...shown, selected.id])] : shown);
  const [hasMenu, setMenu] = useState(false);
  const [menu, setRowMenu] = useState<MenuAt>();
  /** The keyboard is in the table. Its cell stays selected while it is elsewhere. */
  const [hasKeyboard, setKeyboard] = useState(false);
  const isTicking = !!ticks && (ticks.ids.size > 0 || ticks.isWaiting);
  const isWorking =
    (!!selected && (hasKeyboard || selected.isEdited)) ||
    [hasMenu, !!menu, isTicking, !!closePeek].includes(true);
  // Nothing moves under the hands of a person.
  useHold(list, isWorking);
  const at = selected && { kind, id: selected.id, column: selected.column };
  const row = selected ? ids.indexOf(selected.id) : -1;
  const place = selected ? names.indexOf(selected.column) : 0;
  /** The keys are about rows that nobody knows yet. */
  const isMoving = isReading || (row < 0 && !!selected && isBeginning);
  /** What the last key could not do. */
  const [said, say] = useState("");

  /** The column whose last row they want to see, once all rows are known. */
  const [wanted, want] = useState<number>();
  /** The search stands in a row that is not known yet. */
  const [sought, seek] = useState<Goal>();
  const far = wanted !== undefined || sought || ticks?.isWaiting ? length : to;
  useEffect(() => void list.reach(far), [list, far, ids]);

  const lead = ticks ? TICK : 0;
  const reveal = (id: string, column: string) =>
    revealIn(box.current!, foot.current!, {
      ...{ row: ids.indexOf(id), column: names.indexOf(column), height, lead },
    });
  /** Open one, or show it instead of the one that is open beside the table. */
  function openOne(id: string, how: { separate?: boolean; isBeside?: boolean } = {}) {
    if (how.separate) return open(kind, id, { separate: true, from: query });
    open(kind, id, { from: query, ...(how.isBeside && { as: "side" }) });
  }
  /** The one that is open beside the table follows the keys. */
  function follow(id: string) {
    if (closePeek && id !== opened) open(kind, id, { from: query, as: "side", isPassed: true });
  }
  function go(index: number, column: number) {
    const id = ids[Math.max(0, Math.min(ids.length - 1, index))];
    const name = names[Math.max(0, Math.min(names.length - 1, column))];
    if (!id || !name) return;
    setSelected({ id, column: name, isEdited: false });
    reveal(id, name);
    if (id !== selected?.id) follow(id);
  }
  /** The record that is open, or was until they closed it. */
  const [lastOpened, setLastOpened] = useState(opened);
  if (opened !== undefined && opened !== lastOpened) setLastOpened(opened);
  /** Where the keys begin while no cell is selected: at that record, or at the first one. */
  const start = () => (lastOpened === undefined ? -1 : ids.indexOf(lastOpened));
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
  /** A cell to show, with the keyboard or without. Each time it is another object. */
  const [goal, setGoal] = useState<Goal & { isQuiet?: boolean; isByKey?: boolean }>();
  function goTo({ id, column }: Goal, how: { isQuiet?: boolean; isByKey?: boolean } = {}) {
    setGoal({ id, column, ...how });
    setSelected({ id, column, isEdited: false });
  }
  if (wanted !== undefined && ids.length >= count) {
    want(undefined);
    if (ids.length) goTo({ id: ids.at(-1)!, column: names[wanted]! }, { isByKey: true });
  }
  // Whoever comes back to another cell stays there.
  const [answeredFound, setAnsweredFound] = useState(selected ? found : undefined);
  if (found !== answeredFound) {
    setAnsweredFound(found);
    seek(found);
  }
  if (sought && (ids.includes(sought.id) || ids.length >= count)) {
    seek(undefined);
    // The keyboard stays in the search.
    if (ids.includes(sought.id)) goTo(sought, { isQuiet: true });
  }

  // When the list gets another order, the row in which somebody works stays where it is, or else
  // the first one in sight.
  const before = useRef({ list, ids });
  useLayoutEffect(() => {
    const [{ list: from, ids: old }, at] = [before.current, box.current!];
    before.current = { list, ids };
    // Another list begins at its first row.
    if (from !== list) return void (at.scrollTop = 0);
    if (old === ids) return;
    const first = Math.floor(at.scrollTop / height);
    const own = old.indexOf(selected?.id ?? "");
    const isInSight = own >= first && own * height < at.scrollTop + at.clientHeight;
    const was = isInSight ? own : first;
    const now = ids.indexOf(old[was] ?? "");
    // At the top they want to see what comes first.
    if (now >= 0 && (isInSight || first)) at.scrollTop += (now - was) * height;
  }, [list, ids, height, selected?.id]);

  // The cell of a record stays selected in another list, wherever it stands there. Where it does
  // not, or so far down that nobody knows, no cell is selected, because the keys would change
  // somebody else. In the same list the next row takes the place of one that went out of it. What
  // they typed is saved by then.
  const [last, setLast] = useState({ list, row, known: ids.length });
  if (!(selected && row < 0 && isMoving)) {
    const isOther = last.list !== list;
    if (selected && row < 0) {
      // Fewer are known only when some were taken out.
      const isOut = !isOther && (ids.length >= count || ids.length < last.known);
      const id = isOut ? ids[Math.min(last.row, ids.length - 1)] : undefined;
      setSelected(id === undefined ? undefined : { id, column: selected.column, isEdited: false });
    } else if (selected?.isEdited && isOther)
      setSelected({ id: selected.id, column: selected.column, isEdited: false });
    if (isOther || last.known !== ids.length || (row >= 0 && last.row !== row))
      setLast({ list, row: row < 0 ? last.row : row, known: ids.length });
    if (isOther && lastOpened !== opened) setLastOpened(opened);
  }
  // They hid its column.
  if (selected && place < 0) setSelected({ id: selected.id, column: names[0]!, isEdited: false });

  const now = useRef({ ids, selected, leave, found, look });
  useLayoutEffect(() => void (now.current = { ids, selected, leave, found, look }));
  // Whoever comes back finds the same rows, and the keyboard where it was.
  const onStart = useEffectEvent(() => {
    box.current!.scrollTop = rowOf(spot, ids) * probe.current!.offsetHeight;
    if (selected) continueHere(box.current);
  });
  useLayoutEffect(() => {
    const [at, row] = [box.current!, probe.current!.offsetHeight];
    onStart();
    return () => {
      const first = Math.round(at.scrollTop / row);
      const { ids, selected, leave, found, look } = now.current;
      leave({
        top: ids[first] === undefined ? undefined : { id: ids[first], row: first },
        cell: selected && { id: selected.id, column: selected.column },
        found: found && { ...found, search: look },
      });
    };
  }, []);

  function finish() {
    if (selected?.isEdited) records.finish(selected.id);
  }
  // Whoever goes to another page while they type leaves the cell.
  const onEnd = useEffectEvent(finish);
  useEffect(() => () => onEnd(), []);

  /** A list that they opened before its record is there. */
  const isOpening = !!at && !!selected?.isEdited && wayOf(records, at, canEdit) === "unread";
  /** Open the cell, unless nobody can ever change it. */
  function edit(typed?: string) {
    const way = at && wayOf(records, at, canEdit);
    if (!at || way === "fixed") return;
    const cell = { id: at.id, column: at.column, isEdited: true };
    if (isChosen(records.column(at)!.is)) {
      // A list opens once its record is there, with every letter until then.
      const before = isOpening ? selected?.typed : undefined;
      return setSelected({ ...cell, typed: `${before ?? ""}${typed ?? ""}` });
    }
    // It takes the place of what is there. From here on the engine has it, whatever becomes of
    // the cell.
    if (typed !== undefined && way === "free") records.type(at, typed);
    setSelected(cell);
  }
  // The cells keep the same functions, or each of them would be drawn again with the table.
  const acts = {
    select: (id: string, column: string) => {
      say("");
      want(undefined);
      seek(undefined);
      if (id === selected?.id && column === selected.column) return;
      finish();
      setSelected({ id, column, isEdited: false });
    },
    edit: () => edit(),
    press: openOne,
    leave: (to: Leaving) => {
      if (!selected) return;
      finish();
      setSelected({ id: selected.id, column: selected.column, isEdited: false });
      if (to === "away") return;
      box.current?.focus({ preventScroll: true });
      if (to === "down") go(row + 1, place);
      if (to === "right") next(1);
      if (to === "left") next(-1);
    },
  };
  const latest = useRef(acts);
  useLayoutEffect(() => void (latest.current = acts));
  const [steady] = useState<typeof acts>(() => ({
    select: (id, column) => latest.current.select(id, column),
    edit: () => latest.current.edit(),
    press: (id, how) => latest.current.press(id, how),
    leave: (to) => latest.current.leave(to),
  }));

  const [answered, setAnswered] = useState(asked);
  if (asked !== answered) {
    setAnswered(asked);
    if (asked) goTo(asked);
  }
  const onGoal = useEffectEvent(({ id, column, isQuiet, isByKey }: NonNullable<typeof goal>) => {
    reveal(id, column);
    if (!isQuiet) box.current?.focus({ preventScroll: true });
    if (isByKey) follow(id);
  });
  useEffect(() => {
    if (goal) onGoal(goal);
  }, [goal]);

  /** What a menu of this row is about: all that are ticked, if it is one of them. */
  const aboutRow = (id: string) =>
    ticks?.ids.has(id) ? ids.filter((one) => ticks.ids.has(one)) : [id];
  function act(what: Act) {
    // In a day the browser puts the letters where they belong, and it needs all of them.
    const isDay = at && records.column(at)!.is.type === "date";
    switch (what.do) {
      case "move":
        if (selected) return go(row + what.rows, place + what.columns);
        return start() < 0 ? go(shown.length ? first() : 0, 0) : go(start() + what.rows, 0);
      case "end":
        if (what.rows > 0) return want(what.columns ? names.length - 1 : place);
        return go(
          what.rows ? 0 : row,
          what.columns ? (what.columns > 0 ? names.length : 0) : place,
        );
      case "page": {
        const { above, below } = coveredIn(box.current!, foot.current!);
        const inSight = Math.floor((box.current!.clientHeight - above - below) / height);
        return go(row + what.by * Math.max(1, inSight - 1), place);
      }
      case "next":
        return next(what.by);
      case "enter":
        return at && at.column === "name" ? openOne(at.id) : edit();
      case "edit":
        return edit();
      case "write":
        return isDay ? flushSync(() => edit()) : edit(what.text);
      case "begin":
        return flushSync(() => edit(isDay ? undefined : ""));
      case "clear":
        if (!at) return;
        if (wayOf(records, at, canEdit) !== "free") return edit();
        if (!records.column(at)!.needed && records.cell(at).text) records.set(at, "");
        return;
      case "tick":
        return at && ticks?.toggle(at.id, what.isStretch);
      case "all":
        return ticks?.all();
      case "menu": {
        const cell = at && document.getElementById(`cell-${at.id}-${at.column}`);
        if (cell) setRowMenu({ ids: aboutRow(at.id), anchor: cell });
        return;
      }
      case "beside":
        // A letter for the list that is about to open.
        if (isOpening) return edit(" ");
        return at && openOne(at.id, { isBeside: true });
      case "deselect":
        if (closePeek) return closePeek();
        setLastOpened(undefined);
        return setSelected(undefined);
    }
  }
  const first = () => Math.ceil(box.current!.scrollTop / height);
  function keydown(event: KeyboardEvent) {
    // A button in here has its own keys, and Escape leads back from it.
    if (event.target !== event.currentTarget) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      return box.current!.focus({ preventScroll: true });
    }
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape" && isTicking) {
      event.preventDefault();
      return ticks.clear();
    }
    const isValue = at && at.column !== "name";
    const spot = !at
      ? "nowhere"
      : isValue && ["free", "unread"].includes(wayOf(records, at, canEdit))
        ? "value"
        : "command";
    const what = actOf(event.nativeEvent, spot);
    // These rows make way for others, and nothing of them can be used any more. All of them are
    // those that come.
    if (isMoving && what?.do !== "all") return;
    // The question or the note below the cell comes first.
    const note =
      event.key === "Tab" && !event.shiftKey && box.current!.querySelector<HTMLElement>(inNote);
    // After the last cell the keyboard leaves the table.
    if (!note && what?.do === "next" && !hasNext(what.by)) return;
    if (!what && !note) return;
    say("");
    want(undefined);
    seek(undefined);
    if (note) note.focus();
    else if (what) act(what);
    const isTyped = what?.do === "begin" || (what?.do === "write" && isDayAt(at));
    if (!isTyped) event.preventDefault();
  }
  // The arrows, J and K begin in the table while nothing else has the keyboard.
  const onPageKey = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (document.activeElement !== document.body && document.activeElement?.role !== "main") return;
    if (isMoving || event.defaultPrevented || isElsewhere(event)) return;
    const what = actOf(event, at ? "command" : "nowhere");
    if (what?.do !== "move") return;
    event.preventDefault();
    box.current?.focus({ preventScroll: true });
    act(what);
  });
  useEffect(() => {
    const hear = (event: globalThis.KeyboardEvent) => onPageKey(event);
    window.addEventListener("keydown", hear);
    return () => window.removeEventListener("keydown", hear);
  }, []);
  const isDayAt = (cell: At | undefined) => !!cell && records.column(cell)!.is.type === "date";

  useClipboard(box, isMoving ? undefined : at, edit, say);

  const toTable = () => box.current?.focus({ preventScroll: true });
  /** The keyboard goes on in the table after a press on a box. */
  const keepKeyboard = {
    onMouseDown: (event: MouseEvent) => event.preventDefault(),
    onClick: toTable,
  };
  // The row in which somebody works is drawn wherever they scroll, so that their cursor stays.
  const drawn = shown.map((id, index) => ({ id, index: from + index }));
  if (selected && row >= 0 && (row < from || row >= to))
    drawn.push({ id: selected.id, index: row });
  const [name, ...rest] = columns.map(({ width }) => width);
  const style = {
    "--lead": `${String(lead)}px`,
    // The name takes the room that is left.
    "--cols": [
      ...(lead ? [`${String(lead)}px`] : []),
      `minmax(${String(name)}px, 1fr)`,
      ...[...rest, ADD].map((width) => `${String(width)}px`),
    ].join(" "),
    minWidth: columns.reduce((sum, { width }) => sum + width, lead + ADD),
  } as CSSProperties;
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div
        ref={box}
        role="grid"
        tabIndex={0}
        aria-label={many}
        aria-rowcount={length + 1}
        aria-colcount={columns.length + (ticks ? 1 : 0)}
        aria-multiselectable={!!ticks}
        aria-activedescendant={selected && `cell-${selected.id}-${selected.column}`}
        data-reads={ticks ? undefined : ""}
        onKeyDown={keydown}
        onFocus={({ target, currentTarget }) => {
          setKeyboard(!target.closest("[data-after]"));
          // Whoever comes with the keyboard sees where they are.
          const isIn = target === currentTarget && !selected && ids.length > 0 && !isMoving;
          if (!isIn || !currentTarget.matches(":focus-visible")) return;
          const id = ids[start() < 0 ? first() : start()] ?? ids[0]!;
          // No key asked for another record, so the open one stays.
          setSelected({ id, column: names[0]!, isEdited: false });
          reveal(id, names[0]!);
        }}
        onBlur={(event) => {
          // An input that goes away takes the keyboard with it, and the table gets it back.
          if (event.relatedTarget && isLeft(event)) setKeyboard(false);
        }}
        className="group/grid min-h-0 flex-1 overflow-auto overscroll-none text-sm outline-none"
      >
        <div className="flex min-h-full flex-col" style={style}>
          <Headings
            {...{ kind, columns, widthOf, sort, arrange, pull, filter }}
            opened={setMenu}
            lead={ticks && <TickAll {...{ ticks, isTicking }} {...keepKeyboard} />}
          />
          <div
            role="rowgroup"
            // The old rows make way only for an answer that takes a while, so that a search does
            // not flicker with every key.
            inert={isReading}
            className="relative shrink-0 select-none inert:opacity-50 inert:transition-opacity inert:delay-150"
            style={{ height: length * height }}
            onMouseDown={(event) => {
              const target = event.target as Element;
              if (!target.closest("a, [data-no-focus]") || target.closest("[data-note]")) return;
              // The arrows go on from the row that they opened.
              event.preventDefault();
              toTable();
            }}
            onClick={(event) => {
              // No row is there yet, and what they type now is not for the cell of before.
              if (event.target !== event.currentTarget) return;
              finish();
              setSelected(undefined);
            }}
            onContextMenu={(event) => {
              const target = event.target as Element;
              const id = target.closest<HTMLElement>("[data-row]")?.dataset["row"];
              // A text that they type has the menu of the browser.
              if (!id || target.closest("input, textarea, [data-note]")) return;
              event.preventDefault();
              const point = new DOMRect(event.clientX, event.clientY, 0, 0);
              setRowMenu({ ids: aboutRow(id), anchor: { getBoundingClientRect: () => point } });
            }}
          >
            <span
              ref={probe}
              aria-hidden
              className="invisible absolute top-0 left-0 h-(--line-h) w-0"
            />
            {drawn.map(({ id, index }) => (
              <Row
                key={id}
                {...{ kind, id, index, height, names, hasKeyboard, found, look }}
                {...{ ticks, isTicking, keepKeyboard }}
                selected={id === selected?.id ? selected : undefined}
                isOpened={id === opened}
                acts={steady}
              />
            ))}
          </div>
          {after && (
            <div data-after="" className="shrink-0">
              {after}
            </div>
          )}
          <div className="flex-1" />
          <Foot
            ref={foot}
            {...{ count, failed }}
            known={ids.length}
            isTicked={!!ticks}
            retry={list.retry}
          />
        </div>
      </div>
      <RowMenu
        {...{ kind, many, query, say, remove }}
        at={menu}
        close={() => {
          setRowMenu(undefined);
          toTable();
        }}
      />
      <p role="status" className="sr-only">
        {isWaiting && "The order changed. Update rows shows it."}
      </p>
      <SortedBy {...{ kind, sort }} />
      <p
        role="status"
        className="absolute bottom-[calc(var(--th-h)+0.75rem)] left-1/2 z-30 max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-lg border border-hair-2 bg-popover px-3 py-2 text-pretty wrap-anywhere shadow-(--sh-toast) empty:hidden"
      >
        {said}
      </p>
    </div>
  );
}

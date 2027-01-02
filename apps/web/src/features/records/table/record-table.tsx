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
import { emptyIn } from "@/features/records/picker";
import { useSource } from "@/features/records/source";
import { isChosen, writtenAt, wayOf } from "@/features/records/way";
import type { Spot } from "@/features/records/way-back";
import { isFree } from "@/lib/focus";
import { isElsewhere } from "@/lib/keys";
import type { RecordKind } from "@/lib/place";
import type { At } from "@/sync/records/edits";
import { readValue } from "@/sync/records/reading";
import type { Query } from "@/sync/records/types";
import { useShown } from "@/sync/records/use-records";
import { inNote, type How } from "./cell";
import { useCursor } from "./cursor";
import { Foot } from "./foot";
import { Headings } from "./head";
import { actOf, isStep, type Act } from "./keys";
import type { Shown, Sort, TableLayout } from "./layout";
import type { OwnCells } from "./own-cell";
import { coveredIn, revealIn } from "./reveal";
import { Row } from "./row";
import { RowMenu, type MenuAt } from "./row-menu";
import { SortedBy } from "./sort";
import { TickAll } from "./tick";
import type { Ticks } from "./ticks";
import type { Goal } from "./use-finds";
import { useClipboard } from "./use-clipboard";
import { useHold, type RowsHeld } from "./use-rows-held";
import { useRows } from "./use-rows";
import { useRowsInPlace } from "./use-rows-in-place";
import { useSpot } from "./use-spot";
import { useWorkedOut } from "./use-worked-out";

/** How wide the column with the ticks is, and the one that adds a column. */
const [TICK, ADD] = [36, 40];

/** All records of a kind. Only the rows in sight are drawn. */
export function RecordTable({
  kind,
  many,
  query,
  rows,
  columns: arranged,
  own,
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
  /** Those that the block shows in a way of its own. */
  own?: OwnCells | undefined;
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
  const { records, canEdit, open, beside } = useSource();
  const { list, ids, count = 0, sums, isReading, failed, canUpdate: isWaiting } = rows;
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

  const lead = ticks ? TICK : 0;
  const names = columns.map(({ name }) => name);
  const toTable = () => box.current?.focus({ preventScroll: true });
  const cursor = useCursor(
    {
      ...{ rows, names, before: spot?.cell, opened, asked, found },
      upTo: ticks?.isWaiting ? length : to,
    },
    {
      inSight() {
        const { above, below } = coveredIn(box.current!, foot.current!);
        const { scrollTop, clientHeight } = box.current!;
        return {
          first: shown.length ? Math.ceil(scrollTop / height) : 0,
          page: Math.max(1, Math.floor((clientHeight - above - below) / height) - 1),
        };
      },
      reveal(cell, withKeyboard) {
        revealIn(box.current!, foot.current!, { ...cell, height, lead });
        if (withKeyboard) toTable();
      },
      // The one that is open beside the table follows the keys.
      follow(id) {
        if (closePeek && id !== opened) beside(kind, id, { from: query });
      },
      // What they typed can be about the company of the row.
      finish(id) {
        records.finish(id);
        const its = selected && writtenAt(records, { kind, ...selected, id });
        if (its && its.id !== id) records.finish(its.id);
      },
    },
  );
  const selected = cursor.at;
  const at = selected && { kind, id: selected.id, column: selected.column };
  // Whoever scrolls away can still copy the cell that they chose.
  useShown(records, selected ? [...new Set([...shown, selected.id])] : shown);
  useWorkedOut(records, kind, shown, names);
  const [hasMenu, setMenu] = useState(false);
  const [menu, setRowMenu] = useState<MenuAt>();
  /** The keyboard is in the table. Its cell stays selected while it is elsewhere. */
  const [hasKeyboard, setKeyboard] = useState(false);
  const isTicking = !!ticks && (ticks.ids.size > 0 || ticks.isWaiting);
  const hasOpen = [!!selected?.isEdited, hasMenu, !!menu, isTicking].includes(true);
  const isWorking = hasOpen || (!!selected && hasKeyboard) || !!closePeek;
  // Nothing moves under the hands of a person.
  useHold(list, isWorking, { isFirm: hasOpen, id: selected?.id });
  /** The keys are about rows that nobody knows yet. */
  const isMoving = isReading || selected?.isKnown === false;
  /** What the last key could not do. */
  const [said, say] = useState("");

  useRowsInPlace(box, rows, height, selected);
  const cell = selected && { id: selected.id, column: selected.column, row: selected.row };
  const leaving = { cell, found: found && { ...found, search: look } };
  // Whoever left a record open beside it goes on there.
  useSpot(box, probe, ids, spot, (at) => leave({ ...at, ...leaving }), !!selected && !closePeek);

  function openOne(id: string, { separate, isBeside }: How = {}) {
    if (isBeside) return beside(kind, id, { from: query, isToggle: true });
    open(kind, id, { from: query, separate });
  }
  const isDayAt = (cell: At) => records.column(cell)!.is.type === "date";
  /** A list that they opened before its record is there. */
  const isOpening = !!at && !!selected?.isEdited && wayOf(records, at, canEdit) === "unread";
  const special = selected && own?.[selected.column];
  /** Open the cell, unless nobody can ever change it. */
  function edit(typed?: string) {
    if (special) return special.opens(selected.id) ? cursor.edit(typed) : undefined;
    const way = at && wayOf(records, at, canEdit);
    if (!at || way === "fixed") return;
    const its = writtenAt(records, at);
    const { is, isAll } = records.column(its)!;
    if (is.type === "yes_no") {
      // A press turns it, and nothing opens. A letter counts only if it says yes or no.
      const isYes = records.cell(its).text === "true";
      const next = typed === undefined ? !isYes : readValue(is, typed);
      if (way === "free" && records.get(its.id) && typeof next === "boolean" && next !== isYes)
        records.set(its, String(next));
      return;
    }
    if (isChosen(is) || isAll || isDayAt(at)) {
      // A list opens once its record is there, with every letter until then.
      const before = isOpening ? selected?.typed : undefined;
      return cursor.edit(`${before ?? ""}${typed ?? ""}`);
    }
    // There is no place yet for what they type, such as at a company that is being added.
    if (way === "unread") return;
    // It takes the place of what is there. From here on the engine has it, whatever becomes of
    // the cell.
    if (typed !== undefined && way === "free") records.type(its, typed);
    cursor.edit();
  }
  // The cells keep the same functions, or each of them would be drawn again with the table.
  const acts = {
    select: (id: string, column: string) => {
      say("");
      cursor.select({ id, column });
    },
    edit: () => edit(),
    press: openOne,
    leave: (to: Leaving) => {
      if (!selected) return;
      // The editor loses the keyboard by this, which leaves the cell too.
      if (to !== "away") toTable();
      cursor.leave(to);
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

  /** What a menu of this row is about: all that are ticked, if it is one of them. */
  const aboutRow = (id: string) =>
    ticks?.ids.has(id) ? ids.filter((one) => ticks.ids.has(one)) : [id];
  /** False if the key leads out of the table. */
  function act(what: Act) {
    if (isStep(what)) return cursor.select(what);
    // They want something else than a row that is on its way.
    cursor.select(selected);
    switch (what.do) {
      case "enter":
        return at && at.column === "name" ? openOne(at.id) : edit();
      case "edit":
        return edit();
      case "write":
        return edit(what.text);
      case "begin":
        return flushSync(() => edit(""));
      case "clear":
        if (!at) return;
        if (special) return say(special.keeps(at.id) ?? "");
        if (wayOf(records, at, canEdit) !== "free") return edit();
        if (!records.column(at)!.needed) emptyIn(records, writtenAt(records, at));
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
        return cursor.leave("table");
    }
  }
  function keydown(event: KeyboardEvent) {
    // A button in here has its own keys, and Escape leads back from it.
    if (event.target !== event.currentTarget) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      return toTable();
    }
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape" && isTicking) {
      event.preventDefault();
      return ticks.clear();
    }
    const isValue = at && at.column !== "name";
    const spot = !at
      ? "nowhere"
      : isValue &&
          (special
            ? special.opens(at.id)
            : ["free", "unread"].includes(wayOf(records, at, canEdit)))
        ? "value"
        : "command";
    const what = actOf(event.nativeEvent, spot);
    // These rows make way for others, and nothing of them can be used any more. All of them are
    // those that come.
    if (isMoving && what?.do !== "all") return;
    // The question or the note below the cell comes first.
    const note =
      event.key === "Tab" && !event.shiftKey && box.current!.querySelector<HTMLElement>(inNote);
    if (note) note.focus();
    // After the last cell the keyboard leaves the table.
    else if (!what || act(what) === false) return;
    if (what?.do !== "clear") say("");
    if (what?.do !== "begin") event.preventDefault();
  }
  // The arrows, J and K begin in the table while nothing else has the keyboard.
  const onPageKey = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (!isFree() || isMoving || event.defaultPrevented || isElsewhere(event)) return;
    // They go on from the record beside the table, also where its row is not known.
    if (opened !== undefined && opened !== selected?.id) return;
    const what = actOf(event, at ? "command" : "nowhere");
    if (what?.do !== "move") return;
    event.preventDefault();
    toTable();
    cursor.select(what);
  });
  useEffect(() => {
    const hear = (event: globalThis.KeyboardEvent) => onPageKey(event);
    window.addEventListener("keydown", hear);
    return () => window.removeEventListener("keydown", hear);
  }, []);
  useClipboard(box, isMoving ? undefined : at, edit, special);

  /** The keyboard goes on in the table after a press on a box. */
  const keepKeyboard = {
    onMouseDown: (event: MouseEvent) => event.preventDefault(),
    onClick: toTable,
  };
  // The row in which somebody works is drawn wherever they scroll, so that their cursor stays.
  const drawn = shown.map((id, index) => ({ id, index: from + index }));
  if (selected?.isKnown && (selected.row < from || selected.row >= to))
    drawn.push({ id: selected.id, index: selected.row });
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
          if (target === currentTarget && currentTarget.matches(":focus-visible"))
            cursor.select("start");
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
              cursor.select(undefined);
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
                {...{ kind, id, index, height, names, own, hasKeyboard, found, look }}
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
            {...{ kind, count, sums, failed }}
            sumAt={columns.findIndex(({ name }) => name === records.sumOf(kind))}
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

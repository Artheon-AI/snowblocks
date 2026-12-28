import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { flushSync } from "react-dom";

import { isLeft, type Leaving } from "@/features/records/leaving";
import { chooseIn } from "@/features/records/picker";
import { useSource, wordsOf } from "@/features/records/source";
import { linkedFrom, wayOf } from "@/features/records/way";
import type { RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import type { At } from "@/sync/records/edits";
import type { Query } from "@/sync/records/types";
import { useShown } from "@/sync/records/use-records";
import { inNote, TableCell } from "./cell";
import { copied, OWN, pasted, theOne } from "./clipboard";
import { Headings } from "./head";
import { actOf, type Act } from "./keys";
import { sortWords, type Shown, type TableLayout } from "./layout";
import { useHold, type RowsHeld } from "./use-rows-held";
import { useRows } from "./use-rows";

type Selected = { id: string; column: string; isEdited: boolean; typed?: string };

/** All records of a kind. Only the rows in sight are drawn. */
export function RecordTable({
  kind,
  query,
  rows,
  columns: arranged,
  sort,
  arrange,
  label,
  asked,
}: {
  kind: string;
  /** The list that somebody goes through who opens a record. */
  query: Query;
  rows: RowsHeld;
  /** The first one is the name. The fields of all are known by now. */
  columns: Shown[];
  sort: TableLayout["sort"];
  arrange: (change: TableLayout) => void;
  label: string;
  /** A cell to go to. Each time it is another object. */
  asked: At | undefined;
}) {
  const source = useSource();
  const { records, canEdit, open, members } = source;
  const { list, ids, count = 0, added, isReading, canUpdate: isWaiting } = rows;
  /** A column whose edge they have in their hand. */
  const [pulled, pull] = useState<Shown>();
  const columns = pulled
    ? arranged.map((one) => (one.name === pulled.name ? pulled : one))
    : arranged;
  const box = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  // Beyond the IDs that are known the table is as long as it will be.
  const length = Math.max(count, ids.length);
  const { height, from, to, measure } = useRows(box, probe, length);
  const shown = ids.slice(from, to);
  useShown(records, shown);

  const [selected, setSelected] = useState<Selected>();
  const [hasMenu, setMenu] = useState(false);
  const isWorking = !!selected || hasMenu;
  // Nothing moves under the hands of a person.
  useHold(list, isWorking);
  const at = selected && { kind, id: selected.id, column: selected.column };
  const row = selected ? ids.indexOf(selected.id) : -1;
  const names = columns.map(({ name }) => name);
  const place = selected ? names.indexOf(selected.column) : 0;
  /** What the last key could not do. */
  const [said, say] = useState("");

  /** The column whose last row they want to see, once all rows are known. */
  const [wanted, want] = useState<number>();
  useEffect(
    () => void list.reach(wanted === undefined ? to : length),
    [list, to, ids, wanted, length],
  );

  function reveal(id: string, column: string) {
    const [{ scrollTop, clientHeight, scrollLeft, clientWidth }, index] = [
      box.current!,
      ids.indexOf(id),
    ];
    const top = index * height;
    // The line with the names of the columns lies over the first row in sight.
    const least = top + 2 * height - clientHeight;
    if (index >= 0 && top < scrollTop) box.current!.scrollTop = top;
    else if (least > scrollTop) box.current!.scrollTop = least;
    // The names lie over the first columns, where there is room for them.
    const at = names.indexOf(column);
    if (at <= 0) return;
    const start = columns.slice(0, at).reduce((sum, { width }) => sum + width, 0);
    const over = window.matchMedia("(min-width: 40rem)").matches ? columns[0]!.width : 0;
    const end = start + columns[at]!.width - clientWidth;
    if (start - over < scrollLeft) box.current!.scrollLeft = start - over;
    else if (end > scrollLeft) box.current!.scrollLeft = Math.min(end, start - over);
  }
  function go(index: number, column: number) {
    const id = ids[Math.max(0, Math.min(ids.length - 1, index))];
    const name = names[Math.max(0, Math.min(names.length - 1, column))];
    if (!id || !name) return;
    setSelected({ id, column: name, isEdited: false });
    reveal(id, name);
  }
  /** To the cell beside it, and from the end of a row into the next one. */
  function next(by: 1 | -1) {
    const cell = row * names.length + place + by;
    if (cell < 0 || cell >= ids.length * names.length) return go(row, place);
    go(Math.floor(cell / names.length), cell % names.length);
  }
  /** A cell to select and to show. Each time it is another object. */
  const [goal, setGoal] = useState<Pick<At, "id" | "column">>();
  function goTo({ id, column }: Pick<At, "id" | "column">) {
    setGoal({ id, column });
    setSelected({ id, column, isEdited: false });
  }
  if (wanted !== undefined && ids.length >= count) {
    want(undefined);
    if (ids.length) goTo({ id: ids.at(-1)!, column: names[wanted]! });
  }

  // When the list gets another order, the row in which somebody works stays where it is, or else
  // the first one in sight.
  const last = useRef({ list, ids });
  useLayoutEffect(() => {
    const [{ list: from, ids: before }, at] = [last.current, box.current!];
    last.current = { list, ids };
    // Another list begins at its first row.
    if (from !== list) return void (at.scrollTop = 0);
    if (before === ids) return;
    const first = Math.floor(at.scrollTop / height);
    const own = before.indexOf(selected?.id ?? "");
    const isInSight = own >= first && own * height < at.scrollTop + at.clientHeight;
    const was = isInSight ? own : first;
    const now = ids.indexOf(before[was] ?? "");
    // At the top they want to see what comes first.
    if (now >= 0 && (isInSight || first)) at.scrollTop += (now - was) * height;
  }, [list, ids, height, selected?.id]);

  // Another list has other rows, and "Update rows" can put this one out of the list. What they
  // typed is saved by then.
  const [shownList, setShownList] = useState(list);
  const isGone = selected !== undefined && row < 0 && !isReading;
  if (shownList !== list || isGone) {
    setShownList(list);
    setSelected(undefined);
  }

  function finish() {
    if (selected?.isEdited) records.finish(selected.id);
  }
  // Whoever goes to another page while they type leaves the cell.
  const onEnd = useEffectEvent(finish);
  useEffect(() => () => onEnd(), []);

  /** Open the cell, unless nobody can ever change it. */
  function edit(typed?: string) {
    if (!at || wayOf(records, at, canEdit) === "fixed") return;
    setSelected({
      ...{ id: at.id, column: at.column, isEdited: true },
      ...(typed !== undefined && { typed }),
    });
  }
  // The cells keep the same functions, or each of them would be drawn again with the table.
  const acts = {
    select: (id: string, column: string) => {
      say("");
      want(undefined);
      if (id === selected?.id && column === selected.column) return;
      finish();
      setSelected({ id, column, isEdited: false });
    },
    edit: () => edit(),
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
    leave: (to) => latest.current.leave(to),
  }));

  const [answered, setAnswered] = useState(asked);
  if (asked !== answered) {
    setAnswered(asked);
    if (asked) goTo(asked);
  }
  const onGoal = useEffectEvent((to: Pick<At, "id" | "column">) => {
    reveal(to.id, to.column);
    box.current?.focus({ preventScroll: true });
  });
  useEffect(() => {
    if (goal) onGoal(goal);
  }, [goal]);

  function act(what: Act) {
    // In a day the browser puts the letters where they belong, and it needs all of them.
    const isDay = at && records.column(at)!.is.type === "date";
    switch (what.do) {
      case "move":
        return selected
          ? go(row + what.rows, place + what.columns)
          : go(shown.length ? first() : 0, 0);
      case "end":
        if (what.rows > 0) return want(place);
        return go(
          what.rows ? 0 : row,
          what.columns ? (what.columns > 0 ? names.length : 0) : place,
        );
      case "page":
        return go(
          row + what.by * Math.max(1, Math.floor(box.current!.clientHeight / height) - 2),
          place,
        );
      case "next":
        return next(what.by);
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
      case "open":
        return at && open(kind as RecordKind, at.id, { from: query });
      case "deselect":
        return setSelected(undefined);
      case "nothing":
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
    const spot = !at
      ? "nowhere"
      : at.column !== "name" && wayOf(records, at, canEdit) === "free"
        ? "value"
        : "command";
    const what = actOf(event.nativeEvent, spot);
    // The question or the note below the cell comes first.
    const note =
      event.key === "Tab" && !event.shiftKey && box.current!.querySelector<HTMLElement>(inNote);
    if (!what && !note) return;
    say("");
    want(undefined);
    if (note) note.focus();
    else if (what) act(what);
    const isTyped = what?.do === "begin" || (what?.do === "write" && isDayAt(at));
    if (!isTyped) event.preventDefault();
  }
  const isDayAt = (cell: At | undefined) => !!cell && records.column(cell)!.is.type === "date";

  /** The value that the selected cell shows, with what it is. */
  function valueAt(cell: At) {
    const [borrows, linked] = [records.borrows(cell), linkedFrom(records, cell)];
    if (linked === "" && !borrows) return undefined;
    const from = borrows && linked ? { ...cell, kind: borrows.kind, id: linked } : cell;
    return { is: records.column(from)!.is, text: records.cell(from).text };
  }
  function copy(event: ClipboardEvent) {
    const value = at && valueAt(at);
    if (!value || !event.clipboardData) return;
    const all = copied(value.is, value.text, wordsOf(source, value.is, value.text));
    for (const [type, text] of Object.entries(all)) event.clipboardData.setData(type, text);
  }
  async function paste(event: ClipboardEvent) {
    if (!at || !event.clipboardData) return;
    const way = wayOf(records, at, canEdit);
    if (way !== "free") return edit();
    const { is, label } = records.column(at)!;
    const given = {
      words: event.clipboardData.getData("text/plain"),
      own: event.clipboardData.getData(OWN),
    };
    const people = [...(members?.values() ?? [])].map(({ account_id, name }) => ({
      ...{ id: account_id, name },
    }));
    let what = pasted({ is, label }, given, people);
    if (what && "find" in what && is.type === "link") {
      const answer = await records.find(is.kind, what.find);
      what = answer
        ? theOne(answer.found, what.find, `No ${is.kind} is called “${what.find}”.`)
        : { problem: "Could not search. Check your connection." };
    }
    if (what && "problem" in what) say(what.problem);
    else if (what && "text" in what) chooseIn(records, at, what.text);
  }
  const onClipboard = useEffectEvent((event: ClipboardEvent) => {
    if (document.activeElement !== box.current || !at) return;
    event.preventDefault();
    if (event.type === "copy") copy(event);
    if (event.type === "paste") void paste(event);
  });
  // These happen where somebody last marked a text, and not where the keyboard is. Safari copies
  // and pastes without a marked text only once a page says beforehand that it can.
  useEffect(() => {
    const all = ["beforecopy", "copy", "beforepaste", "paste"] as const;
    const hear = (event: Event) => onClipboard(event as ClipboardEvent);
    for (const what of all) document.addEventListener(what, hear);
    return () => {
      for (const what of all) document.removeEventListener(what, hear);
    };
  }, []);

  // The row in which somebody works is drawn wherever they scroll, so that their cursor stays.
  const drawn = shown.map((id, index) => ({ id, index: from + index }));
  if (selected && row >= 0 && (row < from || row >= to))
    drawn.push({ id: selected.id, index: row });
  const byName = records.column({ kind, column: "name" })!;
  const sorted =
    names
      .map((name) => records.column({ kind, column: name })!)
      .find(({ by }) => by === sort?.field) ?? byName;
  const style = {
    "--cols": `${columns.map(({ width }) => `${String(width)}px`).join(" ")} minmax(0,1fr)`,
    minWidth: columns.reduce((sum, { width }) => sum + width, 0),
  } as CSSProperties;
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={box}
        role="grid"
        tabIndex={0}
        aria-label={label}
        aria-rowcount={length + 1}
        aria-colcount={columns.length}
        aria-activedescendant={selected && `cell-${selected.id}-${selected.column}`}
        onScroll={measure}
        onKeyDown={keydown}
        onBlur={(event) => {
          // An input that goes away takes the keyboard with it, and the table gets it back.
          if (event.relatedTarget && isLeft(event)) setSelected(undefined);
        }}
        className="page-scroll relative min-h-0 flex-1 overflow-auto outline-none"
      >
        <span ref={probe} aria-hidden className="invisible absolute h-(--line-h) w-0" />
        <Headings {...{ kind, columns, sort, arrange, pull, style }} opened={setMenu} />
        <div
          role="rowgroup"
          // Room for the question below the last row.
          // The old rows make way only for an answer that takes a while, so that a search does
          // not flicker with every key.
          inert={isReading}
          className="relative mb-32 inert:opacity-50 inert:transition-opacity inert:delay-150"
          style={{ ...style, height: length * height }}
        >
          {drawn.map(({ id, index }) => (
            <div
              key={id}
              role="row"
              aria-rowindex={index + 2}
              style={{ top: index * height }}
              className={cn(
                "group/row absolute inset-x-0 grid h-(--line-h) grid-cols-(--cols) border-b border-hair",
                // Its question lies over the rows below and over their names.
                id === selected?.id ? "z-11" : "hover:bg-(--wash-hover)",
              )}
            >
              {names.map((name, at) => {
                const isSelected = id === selected?.id && name === selected.column;
                return (
                  <TableCell
                    key={name}
                    {...{ kind, id, query, isSelected, ...steady }}
                    column={name}
                    label={records.column({ kind, column: name })!.label}
                    place={at + 1}
                    isNew={at === 0 && added.includes(id)}
                    isEdited={isSelected && selected.isEdited}
                    typed={isSelected ? selected.typed : undefined}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <p role="status" className="sr-only">
        {isWaiting && "The order changed. Update rows shows it."}
      </p>
      <p role="status" className="sr-only">
        {`Sorted by ${sorted.label.toLowerCase()}, ${sortWords(sorted.is)[sort?.descending ? 1 : 0]}.`}
      </p>
      <p
        role="status"
        className="absolute bottom-3 left-1/2 z-30 max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-lg border border-hair-2 bg-popover px-3 py-2 text-pretty wrap-anywhere shadow-(--sh-toast) empty:hidden"
      >
        {said}
      </p>
    </div>
  );
}

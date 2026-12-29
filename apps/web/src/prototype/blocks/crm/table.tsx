// PROTOTYPE ONLY. The one table of the CRM. Companies, contacts, deals and lists draw it. It works
// as a spreadsheet does: one cell is active, Shift marks a block of them, typing writes into a
// value, and a block can be copied, pasted, emptied and filled down. On the name the letters are
// commands instead: J and K move, X ticks, Space opens beside the page.
import { ChevronRight } from "lucide-react";
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

import { cn } from "@/lib/utils";

import { closePeek, inNewTab, openRecord, toggleBeside, useDevice } from "../../nav";
import { useHeldState, useProto } from "../../state";
import { Checkbox } from "../../ui/checkbox";
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "../../ui/context-menu";
import { CellMark } from "./connect/run-parts";
import { saveValue } from "./actions";
import { clearCells, copyCells, fillDown, pasteCells, writable } from "./cells";
import { valueOf, type Row } from "./derive";
import { Editor, Show, type Close } from "./fields";
import { GroupName, groupRows, type RowGroup } from "./grouping";
import { RecordMark } from "./marks";
import type { Calc, Column, Data, Kind, Sort } from "./model";
import { BesideButton } from "../../shared/beside-button";
import { fieldAt } from "./schema";
import { AddColumn, Band, Foot, Head, Sum, type Col, type HeadActs } from "./table-head";
import { Lines } from "./table-lines";
import { useWindow } from "./use-window";
import { alignsRight } from "./values";

export type TableProps = {
  data: Data;
  rows: Row[];
  kind: Kind;
  listId?: string | undefined;
  columns: Column[];
  onColumns?: ((columns: Column[]) => void) | undefined;
  sort?: Sort[];
  onSort?: ((sort: Sort[]) => void) | undefined;
  onFilter?: ((path: string) => void) | undefined;
  /** The rows stand under headings by this field. */
  group?: string | undefined;
  onGroup?: ((path: string | undefined) => void) | undefined;
  calcs?: Record<string, Calc>;
  onCalcs?: ((calcs: Record<string, Calc>) => void) | undefined;
  /** Ticked rows by record. Without it there is nothing to tick. */
  ticked?: Set<string>;
  onTick?: ((refs: Set<string>) => void) | undefined;
  /** Cells the search found, by row, and the one it stands on. */
  found?:
    | { cells: Map<string, string>; at?: { key: string; path: string } | undefined }
    | undefined;
  /** What a right press on some rows offers. */
  menu?: (rows: Row[]) => ReactNode;
  label: string;
  /** Under the last row, such as "New company". */
  after?: ReactNode;
};

type Spot = { row: number; col: number };
/** One line of what is drawn: the heading of a group or a row, with its place among the rows. */
type Item = { group: RowGroup } | { row: Row; index: number };

const TICK = 36;
const ADD = 40;

export function Table(props: TableProps) {
  const phone = useDevice() === "phone";
  return phone ? <Lines {...props} /> : <Grid {...props} />;
}

const between = (at: number, a: number, b: number) => Math.max(a, Math.min(b, at));
const spotOf = (target: EventTarget | null): Spot | undefined => {
  const cell = target instanceof Element ? target.closest<HTMLElement>("[data-c]") : null;
  return cell ? { row: Number(cell.dataset.r), col: Number(cell.dataset.c) } : undefined;
};
const inside = (target: EventTarget | null, what: string) =>
  target instanceof Element && target.closest(what) !== null;

function Grid({
  data,
  rows: given,
  kind,
  listId,
  columns,
  onColumns,
  sort = [],
  onSort,
  onFilter,
  group,
  onGroup,
  calcs,
  onCalcs,
  ticked,
  onTick,
  found,
  menu,
  label,
  after,
}: TableProps) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const [active, setActive] = useHeldState<Spot | null>("table/active", null);
  /** The other corner of a marked block. */
  const [far, setFar] = useHeldState<Spot | null>("table/far", null);
  const [editing, setEditing] = useState<{ typed?: string } | null>(null);
  const [width, setWidth] = useState<{ path: string; width: number } | null>(null);
  const [drop, setDrop] = useState<number | null>(null);
  const [folded, setFolded] = useHeldState<Set<string>>("table/folded", () => new Set());
  /** The last row a drag of the little square would fill. */
  const [fill, setFill] = useState<number | null>(null);
  const [pressed, setPressed] = useState<Row[]>([]);
  const peek = useProto((s) => s.peek);

  const cols = useMemo<Col[]>(
    () =>
      columns.flatMap((column) => {
        const field = fieldAt(data, kind, column.field, listId);
        if (!field) return [];
        const wide = width?.path === column.field ? width.width : (column.width ?? field.width);
        return [{ path: column.field, field, width: wide ?? 140 }];
      }),
    [columns, data, kind, listId, width],
  );
  const by = group ? fieldAt(data, kind, group, listId) : undefined;
  const { items, rows } = useMemo(() => {
    if (!group || !by)
      return { items: given.map((row, index): Item => ({ row, index })), rows: given };
    const all: Item[] = [];
    const inOrder: Row[] = [];
    for (const one of groupRows(data, given, group, by)) {
      all.push({ group: one });
      if (folded.has(one.id)) continue;
      for (const row of one.rows) {
        all.push({ row, index: inOrder.length });
        inOrder.push(row);
      }
    }
    return { items: all, rows: inOrder };
  }, [data, given, group, by, folded]);
  const seen = useWindow(box, probe, items.length);

  const lead = ticked ? TICK : 0;
  const template = [
    ...(ticked ? [`${String(TICK)}px`] : []),
    // The name takes what is left over, so the rules reach the edge of the page.
    ...cols.map((col, index) =>
      index === 0 ? `minmax(${String(col.width)}px, 1fr)` : `${String(col.width)}px`,
    ),
    ...(onColumns ? [`${String(ADD)}px`] : []),
  ].join(" ");
  const least = lead + cols.reduce((sum, col) => sum + col.width, 0) + (onColumns ? ADD : 0);
  const style = { "--cols": template, minWidth: least } as CSSProperties;

  const end = far ?? active;
  const block =
    active && end
      ? {
          top: Math.min(active.row, end.row),
          bottom: Math.max(active.row, end.row),
          left: Math.min(active.col, end.col),
          right: Math.max(active.col, end.col),
        }
      : null;
  const marked = far !== null && block !== null;

  /** Bring a cell into sight, also one that is not drawn yet. */
  const reveal = useCallback(
    (spot: Spot) => {
      const el = box.current;
      if (!el) return;
      const at = group
        ? items.findIndex((item) => "index" in item && item.index === spot.row)
        : spot.row;
      const top = at * seen.size;
      const over = head.current?.offsetHeight ?? 0;
      const under = calcs ? 40 : 8;
      if (top < el.scrollTop) el.scrollTop = top;
      else if (top + seen.size > el.scrollTop + el.clientHeight - over - under)
        el.scrollTop = top + seen.size - el.clientHeight + over + under;
      const cell = document.getElementById(`${id}-h-${String(spot.col)}`);
      const name = document.getElementById(`${id}-h-0`);
      if (!cell || !name || spot.col === 0) return;
      const [frame, own] = [el.getBoundingClientRect(), cell.getBoundingClientRect()];
      const from = frame.left + lead + name.offsetWidth;
      if (own.left < from) el.scrollLeft -= from - own.left;
      else if (own.right > frame.left + el.clientWidth)
        el.scrollLeft += own.right - frame.left - el.clientWidth;
    },
    [group, items, seen.size, calcs, id, lead],
  );
  const held = (spot: Spot): Spot => ({
    row: between(spot.row, 0, rows.length - 1),
    col: between(spot.col, 0, cols.length - 1),
  });
  const move = (to: Spot) => {
    const next = held(to);
    setActive(next);
    setFar(null);
    reveal(next);
  };
  const canType = (spot: Spot) => {
    const [row, col] = [rows[spot.row], cols[spot.col]];
    return row !== undefined && col !== undefined && writable(data, row, col.path, col.field);
  };

  // Ticking with Shift takes every row since the last one.
  const lastTick = useRef<string | null>(null);
  const tick = (ref: string, stretch: boolean) => {
    if (!ticked || !onTick) return;
    const next = new Set(ticked);
    const on = !ticked.has(ref);
    const [from, to] = [lastTick.current, ref].map((one) =>
      rows.findIndex((row) => row.rec.ref === one),
    );
    const refs =
      stretch && from !== undefined && to !== undefined && from !== -1
        ? rows.slice(Math.min(from, to), Math.max(from, to) + 1).map((row) => row.rec.ref)
        : [ref];
    for (const one of refs)
      if (on) next.add(one);
      else next.delete(one);
    lastTick.current = ref;
    onTick(next);
  };
  const edit = (spot: Spot, typed?: string) => {
    if (!canType(spot)) return;
    const [row, col] = [rows[spot.row], cols[spot.col]];
    setActive(spot);
    setFar(null);
    if (row && col?.field.type === "check")
      saveValue(row, col.path, valueOf(data, row, col.path) !== true);
    else setEditing(typed === undefined ? {} : { typed });
  };
  const focus = () => box.current?.focus({ preventScroll: true });
  const close: Close = (to) => {
    setEditing(null);
    focus();
    if (!active) return;
    if (to === "down") move({ ...active, row: active.row + 1 });
    if (to === "right") move({ ...active, col: active.col + 1 });
    if (to === "left") move({ ...active, col: active.col - 1 });
  };
  const marking = () =>
    block
      ? {
          rows: rows.slice(block.top, block.bottom + 1),
          cols: cols.slice(block.left, block.right + 1),
        }
      : { rows: [], cols: [] };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget || event.altKey) return;
    const at = active ?? { row: -1, col: 0 };
    const row = active ? rows[active.row] : undefined;
    const command = event.metaKey || event.ctrlKey;
    const done = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    const from = event.shiftKey && far ? far : at;
    const far1 = command ? Infinity : 1;
    const typing = active !== null && active.col > 0 && canType(active);
    const page = Math.max(1, Math.floor((box.current?.clientHeight ?? 0) / seen.size) - 2);
    const steps: Record<string, Spot> = {
      ArrowDown: { row: from.row + far1, col: from.col },
      ArrowUp: { row: from.row - far1, col: from.col },
      ArrowRight: { row: Math.max(0, from.row), col: from.col + far1 },
      ArrowLeft: { row: Math.max(0, from.row), col: from.col - far1 },
      PageDown: { row: from.row + page, col: from.col },
      PageUp: { row: from.row - page, col: from.col },
      Home: { row: command ? 0 : Math.max(0, from.row), col: 0 },
      End: { row: command ? Infinity : Math.max(0, from.row), col: Infinity },
      ...(typing || command
        ? {}
        : {
            j: { row: at.row + 1, col: at.col },
            k: { row: at.row - 1, col: at.col },
          }),
    };
    const to = steps[event.key];
    if (to) {
      done();
      if (event.shiftKey && active && event.key.length > 1) {
        const next = held(to);
        setFar(next);
        reveal(next);
        return;
      }
      move(to);
      const next = rows[held(to).row];
      // A record that is open beside the table follows the keys.
      if (peek && next && to.row !== at.row) openRecord(next.rec.ref, { beside: true, step: true });
      return;
    }
    if (command && event.key === "a" && onTick) {
      done();
      onTick(new Set(rows.map((one) => one.rec.ref)));
      return;
    }
    if (command && event.key === "d" && block) {
      done();
      // One row is filled from the row over it, a block from its first row.
      const start = marked && block.top < block.bottom ? block.top : Math.max(0, block.top - 1);
      fillDown(rows.slice(start, block.bottom + 1), marking().cols, 1);
      return;
    }
    if (event.key === "Escape" && (active || ticked?.size)) {
      done();
      if (far) setFar(null);
      else if (ticked?.size) onTick?.(new Set());
      else if (peek) closePeek();
      else setActive(null);
      return;
    }
    if (command || !row || !active) return;
    if (event.key === "Tab") {
      const next = event.shiftKey ? active.col - 1 : active.col + 1;
      // At either end the next row goes on, and after the last cell the focus leaves the table.
      if (next >= 0 && next < cols.length) move({ ...active, col: next });
      else if (event.shiftKey && active.row > 0) move({ row: active.row - 1, col: Infinity });
      else if (!event.shiftKey && active.row < rows.length - 1)
        move({ row: active.row + 1, col: 0 });
      else return;
      done();
    } else if (event.key === "Enter") {
      done();
      if (active.col === 0) openRecord(row.rec.ref);
      else edit(active);
    } else if (event.key === "F2") {
      done();
      edit(active);
    } else if (event.key === " ") {
      done();
      toggleBeside(row.rec.ref);
    } else if (event.key === "Backspace" || event.key === "Delete") {
      done();
      const what = marking();
      clearCells(what.rows, what.cols);
    } else if (event.key.toLowerCase() === "x" && !typing && ticked) {
      done();
      if (!marked || !block) return tick(row.rec.ref, event.shiftKey);
      onTick?.(new Set([...ticked, ...marking().rows.map((one) => one.rec.ref)]));
    } else if (event.key.length === 1 && typing) {
      done();
      edit(active, event.key);
    }
  };

  // ---------------------------------------------------------------- the pointer

  const drag = useRef<{ from: Spot; again: boolean; moved: boolean } | null>(null);
  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || inside(event.target, "button, input, a, [role=checkbox], [data-own]"))
      return;
    const spot = spotOf(event.target);
    if (!spot) return;
    if (editing) return;
    if (event.pointerType !== "mouse") {
      // A finger scrolls. Only a press without moving chooses, see onClick.
      drag.current = { from: spot, again: false, moved: true };
      return;
    }
    event.preventDefault();
    focus();
    if (event.shiftKey && active) {
      setFar(spot);
      return;
    }
    const again = !far && active?.row === spot.row && active.col === spot.col;
    setActive(spot);
    setFar(null);
    drag.current = { from: spot, again, moved: false };
    const onMove = (next: globalThis.PointerEvent) => {
      const over = spotOf(document.elementFromPoint(next.clientX, next.clientY));
      const now = drag.current;
      if (!over || !now) return;
      if (!now.moved && over.row === spot.row && over.col === spot.col) return;
      now.moved = true;
      setFar(over.row === spot.row && over.col === spot.col ? null : over);
      latest.current.reveal(over);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (drag.current?.again && !drag.current.moved) latest.current.edit(spot);
      drag.current = null;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };
  const startFill = (event: PointerEvent) => {
    if (!block) return;
    event.preventDefault();
    event.stopPropagation();
    const { top, bottom, left, right } = block;
    let to = bottom;
    const onMove = (next: globalThis.PointerEvent) => {
      const over = spotOf(document.elementFromPoint(next.clientX, next.clientY));
      if (!over) return;
      to = Math.max(bottom, over.row);
      setFill(to);
      latest.current.reveal({ row: over.row, col: right });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setFill(null);
      if (to <= bottom) return;
      fillDown(
        latest.current.rows.slice(top, to + 1),
        cols.slice(left, right + 1),
        bottom - top + 1,
      );
      setActive({ row: top, col: left });
      setFar({ row: to, col: right });
      focus();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const latest = useRef({
    edit,
    tick,
    close,
    reveal,
    rows,
    startFill,
    marking,
    block,
    canType,
    active,
  });
  useEffect(() => {
    latest.current = {
      edit,
      tick,
      close,
      reveal,
      rows,
      startFill,
      marking,
      block,
      canType,
      active,
    };
  });
  /** The row somebody opens is the one the keys go on from. */
  const stand = useCallback(
    (row: number) => {
      setActive({ row, col: 0 });
      setFar(null);
      box.current?.focus({ preventScroll: true });
    },
    [setActive, setFar],
  );
  // The side view can go on by itself, with its own arrows, and the table goes along.
  const shown = useRef(active ? peek : null);
  useEffect(() => {
    if (peek === shown.current) return;
    shown.current = peek;
    const { rows: now, active: at, reveal: show } = latest.current;
    const row = peek ? now.findIndex((one) => one.rec.ref === peek) : -1;
    if (row === -1) return;
    if (at?.row !== row) {
      setActive({ row, col: at?.col ?? 0 });
      setFar(null);
    }
    show({ row, col: 0 });
  }, [peek, setActive, setFar]);
  // The same functions for every row, so that a row draws again only when it changes itself.
  const act = useMemo<RowActs>(
    () => ({
      tick: (ref, stretch) => latest.current.tick(ref, stretch),
      close: (to) => latest.current.close(to),
      fill: (event) => latest.current.startFill(event),
      stand,
    }),
    [stand],
  );

  // Copying goes through the browser's own events, so that other programs understand the cells.
  useEffect(() => {
    const here = () => document.activeElement === box.current && latest.current.block !== null;
    const take = (event: ClipboardEvent, cut: boolean) => {
      if (!here()) return;
      event.preventDefault();
      const what = latest.current.marking();
      event.clipboardData?.setData("text/plain", copyCells(data, what.rows, what.cols));
      if (cut) clearCells(what.rows, what.cols);
    };
    const onCopy = (event: ClipboardEvent) => take(event, false);
    const onCut = (event: ClipboardEvent) => take(event, true);
    const onPaste = (event: ClipboardEvent) => {
      const { block: at } = latest.current;
      const text = event.clipboardData?.getData("text/plain");
      if (!here() || !at || !text) return;
      event.preventDefault();
      const size = pasteCells(text, latest.current.rows, cols, {
        row: at.top,
        col: at.left,
        rows: at.bottom - at.top + 1,
        cols: at.right - at.left + 1,
      });
      if (!size) return;
      setActive({ row: at.top, col: at.left });
      setFar({
        row: Math.min(latest.current.rows.length, at.top + size.rows) - 1,
        col: Math.min(cols.length, at.left + size.cols) - 1,
      });
    };
    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCut);
    document.addEventListener("paste", onPaste);
    return () => {
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCut);
      document.removeEventListener("paste", onPaste);
    };
  }, [data, cols, setActive, setFar]);

  // The search stands on a cell: it is brought into sight, and the keys go on from there.
  const { key: foundKey, path: foundPath } = found?.at ?? {};
  useEffect(() => {
    if (!foundKey) return;
    const spot = {
      row: latest.current.rows.findIndex((row) => row.key === foundKey),
      col: Math.max(
        0,
        cols.findIndex((col) => col.path === foundPath),
      ),
    };
    if (spot.row === -1) return;
    setActive(spot);
    setFar(null);
    latest.current.reveal(spot);
    // Only a step of the search moves it.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [foundKey, foundPath]);

  const all =
    ticked !== undefined && given.length > 0 && given.every((row) => ticked.has(row.rec.ref));
  const some = ticked !== undefined && ticked.size > 0;
  const acts: HeadActs = {
    onSort,
    onFilter,
    onGroup,
    onColumns,
    onCalc:
      calcs && onCalcs
        ? (path, calc) => {
            const { [path]: _old, ...rest } = calcs;
            onCalcs(calc ? { ...rest, [path]: calc } : rest);
          }
        : undefined,
  };
  const list = listId ? data.lists[listId] : undefined;
  const typing = active !== null && active.col > 0 && !editing && canType(active);

  const body = (
    <div
      role="rowgroup"
      className="flex-1 select-none"
      onPointerDown={onPointerDown}
      onClick={(event) => {
        const pressedOn = drag.current;
        drag.current = null;
        const spot = spotOf(event.target);
        if (!pressedOn || !spot || inside(event.target, "button, a")) return;
        if (active?.row === spot.row && active.col === spot.col) edit(spot);
        else move(spot);
      }}
      onDoubleClick={(event) => {
        const spot = spotOf(event.target);
        if (spot && !editing && !inside(event.target, "button, a, input")) edit(spot);
      }}
      onContextMenu={(event) => {
        const spot = spotOf(event.target);
        const row = spot && rows[spot.row];
        if (!spot || !row) return;
        const many = ticked?.has(row.rec.ref) ? given.filter((one) => ticked.has(one.rec.ref)) : [];
        setPressed(many.length > 0 ? many : [row]);
        if (!block || spot.row < block.top || spot.row > block.bottom) move(spot);
      }}
    >
      {seen.before > 0 && <div aria-hidden style={{ height: seen.before }} />}
      {items.slice(seen.from, seen.to).map((item) => {
        if ("group" in item)
          return (
            <GroupLine
              key={`group-${item.group.id}`}
              data={data}
              field={by}
              group={item.group}
              cols={cols}
              calcs={calcs}
              lead={lead}
              ticked={ticked}
              onTick={onTick}
              folded={folded.has(item.group.id)}
              onFold={() => {
                const next = new Set(folded);
                if (!next.delete(item.group.id)) next.add(item.group.id);
                setFolded(next);
                setActive(null);
                setFar(null);
              }}
            />
          );
        const { row, index } = item;
        const here = active?.row === index;
        const within = marked && index >= block.top && index <= block.bottom;
        const filling = fill !== null && block !== null && index > block.bottom && index <= fill;
        return (
          <Line
            key={row.key}
            data={data}
            row={row}
            index={index}
            id={id}
            cols={cols}
            lead={lead}
            act={act}
            col={here ? active.col : -1}
            left={within || filling ? (block?.left ?? -1) : -1}
            right={within || filling ? (block?.right ?? -1) : -1}
            corner={block?.bottom === index && fill === null && !editing ? block.right : -1}
            editing={editing !== null && here}
            typed={here ? editing?.typed : undefined}
            found={found?.cells.get(row.key)}
            open={peek === row.rec.ref}
            tick={ticked ? ticked.has(row.rec.ref) : undefined}
            ticking={some}
          />
        );
      })}
      {seen.after > 0 && <div aria-hidden style={{ height: seen.after }} />}
      {after}
    </div>
  );

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <span ref={probe} aria-hidden className="invisible absolute h-(--line-h) w-0" />
      <div
        ref={box}
        role="grid"
        tabIndex={0}
        aria-label={label}
        aria-multiselectable={ticked ? true : undefined}
        aria-rowcount={rows.length + 1}
        aria-colcount={cols.length}
        aria-activedescendant={
          active ? `${id}-${String(active.row)}-${String(active.col)}` : undefined
        }
        onKeyDown={onKeyDown}
        onFocus={(event) => {
          if (
            event.target === event.currentTarget &&
            !active &&
            event.currentTarget.matches(":focus-visible")
          )
            setActive({ row: 0, col: 0 });
        }}
        className="group/grid min-h-0 flex-1 overflow-auto overscroll-none text-sm outline-none"
        data-crm-grid=""
        data-keep="table"
        // Letters belong to the cell here, see keys.ts.
        data-typing={typing ? "" : undefined}
      >
        <div className="flex min-h-full flex-col" style={style}>
          <div ref={head} className="sticky top-0 z-20 bg-panel">
            {list && cols.some((col) => col.path.startsWith("list.")) && (
              <Band
                cols={cols}
                kind={kind}
                lead={lead}
                ticks={ticked !== undefined}
                adds={onColumns !== undefined}
              />
            )}
            <div
              role="row"
              className="grid h-(--th-h) grid-cols-(--cols) border-b border-hair text-xs text-text-2"
            >
              {ticked && (
                <div
                  role="columnheader"
                  className="sticky left-0 z-10 grid place-items-center bg-panel pl-1.5"
                >
                  <Checkbox
                    aria-label="Select every row"
                    checked={all}
                    indeterminate={some && !all}
                    onCheckedChange={() =>
                      onTick?.(new Set(all ? [] : given.map((row) => row.rec.ref)))
                    }
                  />
                </div>
              )}
              {cols.map((col, index) => (
                <Head
                  key={col.path}
                  id={id}
                  kind={kind}
                  listId={listId}
                  col={col}
                  index={index}
                  lead={lead}
                  count={cols.length}
                  columns={columns}
                  sort={sort}
                  group={group}
                  calc={calcs?.[col.path]}
                  drop={drop}
                  onDrop={setDrop}
                  onDrag={setWidth}
                  acts={acts}
                />
              ))}
              {onColumns && (
                <AddColumn
                  kind={kind}
                  listId={listId}
                  columns={columns}
                  onColumns={onColumns}
                  data={data}
                />
              )}
            </div>
          </div>
          {menu ? (
            <ContextMenu>
              <ContextMenuTrigger className="flex flex-1 flex-col">{body}</ContextMenuTrigger>
              <ContextMenuContent className="w-52">
                {pressed.length > 0 && menu(pressed)}
              </ContextMenuContent>
            </ContextMenu>
          ) : (
            body
          )}
          {calcs && onCalcs && given.length > 0 && (
            <div
              role="row"
              className="sticky bottom-0 z-20 grid h-(--th-h) grid-cols-(--cols) border-t border-hair bg-panel text-xs text-text-2"
            >
              {ticked && <div className="sticky left-0 z-10 bg-panel" />}
              {cols.map((col, index) => (
                <Foot
                  key={col.path}
                  col={col}
                  first={index === 0}
                  lead={lead}
                  values={calcs[col.path] ? given.map((row) => valueOf(data, row, col.path)) : []}
                  calc={calcs[col.path]}
                  onCalc={(calc) => acts.onCalc?.(col.path, calc)}
                />
              ))}
              {onColumns && <div />}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- the heading of a group

function GroupLine({
  data,
  field,
  group,
  cols,
  calcs,
  lead,
  ticked,
  onTick,
  folded,
  onFold,
}: {
  data: Data;
  field: Col["field"] | undefined;
  group: RowGroup;
  cols: Col[];
  calcs: Record<string, Calc> | undefined;
  lead: number;
  ticked: Set<string> | undefined;
  onTick: TableProps["onTick"];
  folded: boolean;
  onFold: () => void;
}) {
  const refs = group.rows.map((row) => row.rec.ref);
  const on = ticked !== undefined && refs.every((ref) => ticked.has(ref));
  const some = ticked !== undefined && refs.some((ref) => ticked.has(ref));
  if (!field) return null;
  return (
    <div
      role="row"
      className="group/row grid h-(--line-h) grid-cols-(--cols) border-b border-hair bg-(--wash)"
    >
      {ticked && (
        <div className="sticky left-0 z-10 grid place-items-center bg-panel bg-[linear-gradient(var(--wash),var(--wash))] pl-1.5">
          <Checkbox
            tabIndex={-1}
            aria-label={`Select ${group.name}`}
            checked={on}
            indeterminate={some && !on}
            onCheckedChange={() => {
              const next = new Set(ticked);
              for (const ref of refs)
                if (on) next.delete(ref);
                else next.add(ref);
              onTick?.(next);
            }}
            className={cn(!some && "opacity-0 group-hover/row:opacity-100")}
          />
        </div>
      )}
      <div
        role="rowheader"
        style={{ left: lead }}
        className="sticky z-10 flex min-w-0 border-r border-hair bg-panel bg-[linear-gradient(var(--wash),var(--wash))]"
      >
        <button
          type="button"
          aria-expanded={!folded}
          onClick={onFold}
          className="flex min-w-0 flex-1 items-center gap-2 px-2 text-left font-medium outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <ChevronRight
            className={cn(
              "size-3.5 shrink-0 text-icon transition-transform",
              !folded && "rotate-90",
            )}
          />
          <span className="flex min-w-0 items-center">
            <GroupName data={data} field={field} group={group} />
          </span>
          <span className="font-normal text-text-2 tabular-nums">{group.rows.length}</span>
        </button>
      </div>
      {cols.slice(1).map((col) => {
        const calc = calcs?.[col.path];
        return (
          <div
            key={col.path}
            role="gridcell"
            className={cn(
              "flex min-w-0 items-center gap-1.5 px-2 text-text-2",
              alignsRight(col.field) && "justify-end",
            )}
          >
            {calc && calc !== "count" && (
              <Sum
                field={col.field}
                calc={calc}
                values={group.rows.map((row) => valueOf(data, row, col.path))}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------- a row

type RowActs = {
  tick: (ref: string, stretch: boolean) => void;
  close: Close;
  fill: (event: PointerEvent) => void;
  stand: (row: number) => void;
};

// A cell that stays in place while the rest scrolls has to be solid, with the wash drawn over it.
const FILL =
  "bg-panel group-hover/row:bg-[linear-gradient(var(--wash-hover),var(--wash-hover))] group-data-on/row:bg-[linear-gradient(var(--wash-on),var(--wash-on))]";
const MARKED = "bg-[linear-gradient(var(--acc-soft),var(--acc-soft))]!";

const Line = memo(function Line({
  data,
  row,
  index,
  id,
  cols,
  lead,
  act,
  col: activeCol,
  left,
  right,
  corner,
  editing,
  typed,
  found,
  open,
  tick,
  ticking,
}: {
  data: Data;
  row: Row;
  index: number;
  id: string;
  cols: Col[];
  lead: number;
  act: RowActs;
  col: number;
  /** The marked cells of this row, from the first to the last. */
  left: number;
  right: number;
  /** The cell with the little square that fills the rows under it. */
  corner: number;
  editing: boolean;
  typed: string | undefined;
  /** The cells the search found here, by path. */
  found: string | undefined;
  open: boolean;
  tick: boolean | undefined;
  ticking: boolean;
}) {
  const { rec } = row;
  const shift = useRef(false);
  const hits = found?.split("|");
  return (
    <div
      role="row"
      aria-rowindex={index + 2}
      aria-selected={tick}
      data-on={open || tick ? "" : undefined}
      className="group/row grid h-(--line-h) grid-cols-(--cols) border-b border-hair hover:bg-(--wash-hover) data-on:bg-(--wash-on)"
    >
      {tick !== undefined && (
        <div
          role="gridcell"
          onPointerDownCapture={(event) => (shift.current = event.shiftKey)}
          className={cn("sticky left-0 z-10 grid place-items-center pl-1.5", FILL)}
        >
          <Checkbox
            tabIndex={-1}
            aria-label={`Select ${rec.name}`}
            checked={tick}
            onCheckedChange={() => act.tick(rec.ref, shift.current)}
            className={cn(!ticking && !tick && "opacity-0 group-hover/row:opacity-100")}
          />
        </div>
      )}
      {cols.map((col, at) => {
        const here = at === activeCol;
        const name = at === 0;
        const marked = at >= left && at <= right;
        return (
          <div
            key={col.path}
            id={`${id}-${String(index)}-${String(at)}`}
            data-r={index}
            data-c={at}
            role={name ? "rowheader" : "gridcell"}
            aria-selected={marked || here || undefined}
            style={name ? { left: lead } : undefined}
            className={cn(
              "relative flex min-w-0 cursor-default items-center px-2",
              name && "group/name sticky z-10 gap-2 border-r border-hair font-medium",
              name && FILL,
              name && lead === 0 && "pl-(--space-4)",
              alignsRight(col.field) && "justify-end",
              hits?.includes(col.path) &&
                "bg-[linear-gradient(color-mix(in_oklab,var(--mk-amber)_22%,transparent),color-mix(in_oklab,var(--mk-amber)_22%,transparent))]!",
              marked && MARKED,
              // The hit the search stands on is seen while the focus is still in the search.
              here &&
                hits?.includes(col.path) &&
                "rounded-(--r-sm) outline-2 -outline-offset-2 outline-mark-amber outline-solid",
              here &&
                !editing &&
                "rounded-(--r-sm) group-focus/grid:outline-2 group-focus/grid:-outline-offset-2 group-focus/grid:outline-ring group-focus/grid:outline-solid",
            )}
          >
            {name ? (
              <>
                <RecordMark rec={rec} />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(event) => {
                    event.stopPropagation();
                    act.stand(index);
                    openRecord(rec.ref, { newTab: inNewTab(event) });
                  }}
                  className="min-w-0 truncate rounded-sm text-left outline-none hover:underline hover:decoration-foreground/40 hover:underline-offset-[3px]"
                >
                  {rec.name}
                </button>
                <BesideButton
                  of={rec.ref}
                  name={rec.name}
                  open={open}
                  onOpen={() => act.stand(index)}
                  className={cn(
                    "ml-auto",
                    !open && "opacity-0 group-hover/row:opacity-100 pointer-coarse:opacity-100",
                  )}
                />
              </>
            ) : (
              <span
                className={cn(
                  "flex min-w-0 flex-1 items-center overflow-hidden",
                  alignsRight(col.field) && "justify-end",
                )}
              >
                <Show data={data} row={row} path={col.path} field={col.field} />
              </span>
            )}
            {here && editing && (
              <Editor
                data={data}
                row={row}
                path={col.path}
                field={col.field}
                close={act.close}
                {...(typed === undefined ? {} : { typed })}
              />
            )}
            <CellMark data={data} rec={rec} path={col.path} />
            {corner === at && !name && (
              <span
                data-own=""
                aria-hidden
                title="Drag down to fill"
                onPointerDown={act.fill}
                className="absolute -right-1 -bottom-1 z-10 hidden size-2 cursor-crosshair touch-none rounded-[2px] border border-panel bg-ring group-focus/grid:block after:absolute after:-inset-1.5"
              />
            )}
          </div>
        );
      })}
    </div>
  );
});

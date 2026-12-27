import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

import { cn } from "@/lib/utils";
import type { At } from "@/sync/records/edits";
import type { RecordsOfPage } from "@/sync/records/records";
import type { Kind } from "@/sync/records/types";
import { useList, useShown } from "@/sync/records/use-records";
import { TableCell, type Leaving } from "./cell";
import { useRows } from "./use-rows";

type Selected = { id: string; column: string; isEdited: boolean };

/** All records of a kind. Only the rows in sight are drawn. */
export function Table({
  records,
  kind,
  label,
  canEdit,
  asked,
}: {
  records: RecordsOfPage;
  kind: Kind;
  label: string;
  canEdit: boolean;
  /** A cell to go to. Each time it is another object. */
  asked: At | undefined;
}) {
  const { list, ids, count = 0 } = useList(records, { kind: kind.name });
  const box = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  // Beyond the IDs that are known the table is as long as it will be.
  const { height, from, to, measure } = useRows(box, probe, Math.max(count, ids.length));
  // The first row in sight stays where it is when the list gets another order.
  const last = useRef(ids);
  useLayoutEffect(() => {
    const [before, at] = [last.current, box.current!];
    last.current = ids;
    const first = Math.floor(at.scrollTop / height);
    // At the top they want to see what comes first.
    const now = first ? ids.indexOf(before[first] ?? "") : -1;
    if (before !== ids && now >= 0) at.scrollTop += (now - first) * height;
  }, [ids, height]);
  useEffect(() => void list.reach(to), [list, to, ids]);
  const shown = ids.slice(from, to);
  useShown(records, shown);

  const [selected, setSelected] = useState<Selected>();
  const isWorking = !!selected;
  // Nothing moves under the hands of a person.
  useEffect(() => (isWorking ? list.hold() : undefined), [list, isWorking]);
  const columns = Object.keys(kind.columns);
  const at = selected && { kind: kind.name, id: selected.id, column: selected.column };
  const row = selected ? ids.indexOf(selected.id) : -1;

  function reveal(id: string) {
    const [{ scrollTop, clientHeight }, top] = [box.current!, ids.indexOf(id) * height];
    // The line with the names of the columns lies over the first row in sight.
    const least = top + 2 * height - clientHeight;
    if (top < scrollTop) box.current!.scrollTop = top;
    else if (least > scrollTop) box.current!.scrollTop = least;
  }
  function go(index: number, column: number) {
    const id = ids[Math.max(0, Math.min(ids.length - 1, index))];
    const name = columns[Math.max(0, Math.min(columns.length - 1, column))];
    if (!id || !name) return;
    setSelected({ id, column: name, isEdited: false });
    reveal(id);
  }
  function finish() {
    if (at && selected.isEdited) records.leave(at);
  }
  // Whoever goes to another page while they type leaves the cell.
  const onEnd = useEffectEvent(finish);
  useEffect(() => () => onEnd(), []);

  // The cells keep the same functions, or each of them would be drawn again with the table.
  const acts = {
    select: (id: string, column: string) => {
      if (id === selected?.id && column === selected.column) return;
      finish();
      setSelected({ id, column, isEdited: false });
    },
    edit: () => setSelected((now) => now && { ...now, isEdited: true }),
    leave: (to: Leaving) => {
      if (!selected) return;
      finish();
      setSelected({ ...selected, isEdited: false });
      if (to === "away") return;
      box.current?.focus({ preventScroll: true });
      const column = columns.indexOf(selected.column);
      if (to === "down") go(row + 1, column);
      if (to === "right") go(row, column + 1);
      if (to === "left") go(row, column - 1);
    },
  };
  const latest = useRef(acts);
  useLayoutEffect(() => void (latest.current = acts));
  const [{ select, edit, leave }] = useState<typeof acts>(() => ({
    select: (id, column) => latest.current.select(id, column),
    edit: () => latest.current.edit(),
    leave: (to) => latest.current.leave(to),
  }));

  const [answered, setAnswered] = useState(asked);
  if (asked !== answered) {
    setAnswered(asked);
    if (asked) setSelected({ id: asked.id, column: asked.column, isEdited: false });
  }
  const onAsked = useEffectEvent((to: At) => {
    reveal(to.id);
    box.current?.focus({ preventScroll: true });
  });
  useEffect(() => {
    if (asked) onAsked(asked);
  }, [asked]);

  function keydown(event: KeyboardEvent) {
    // A button in here has its own keys.
    if (event.target !== event.currentTarget) return;
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    const column = selected ? columns.indexOf(selected.column) : 0;
    const steps: Record<string, [number, number]> = {
      ArrowDown: [1, 0],
      ArrowUp: [-1, 0],
      ArrowRight: [0, 1],
      ArrowLeft: [0, -1],
    };
    const step = steps[event.key];
    if (step) go(selected ? row + step[0] : from, column + step[1]);
    else if (event.key === "Escape") setSelected(undefined);
    else if (!at || !canEdit) return;
    else if (event.key === "Enter" || event.key === "F2") edit();
    else if (event.key.length === 1) {
      // What they type takes the place of what is there.
      records.type(at, event.key);
      edit();
    } else return;
    event.preventDefault();
  }

  // The row in which somebody works is drawn wherever they scroll, so that their cursor stays.
  const drawn = shown.map((id, index) => ({ id, index: from + index }));
  if (selected && row >= 0 && (row < from || row >= to))
    drawn.push({ id: selected.id, index: row });
  return (
    <div
      ref={box}
      role="grid"
      tabIndex={0}
      aria-label={label}
      aria-rowcount={count + 1}
      aria-colcount={columns.length}
      aria-activedescendant={selected && `cell-${selected.id}-${selected.column}`}
      onScroll={measure}
      onKeyDown={keydown}
      onBlur={({ relatedTarget, currentTarget }) => {
        if (currentTarget.contains(relatedTarget) || !document.hasFocus()) return;
        // An input that goes away takes the keyboard with it, and the table gets it back.
        if (relatedTarget) setSelected(undefined);
      }}
      className="page-scroll relative min-h-0 flex-1 overflow-auto outline-none"
    >
      <span ref={probe} aria-hidden className="invisible absolute h-(--line-h) w-0" />
      <div
        role="row"
        aria-rowindex={1}
        className="sticky top-0 z-10 grid h-(--line-h) grid-cols-[minmax(12rem,20rem)_minmax(14rem,1fr)] border-b border-hair bg-panel text-xs font-medium text-text-2"
      >
        {Object.entries(kind.columns).map(([name, column], place) => (
          <span
            key={name}
            role="columnheader"
            aria-colindex={place + 1}
            className="flex items-center border-r border-hair px-(--space-3)"
          >
            {column.label}
          </span>
        ))}
      </div>
      <div
        role="rowgroup"
        // Room for the question below the last row.
        className="relative mb-32"
        style={{ height: Math.max(count, ids.length) * height }}
      >
        {drawn.map(({ id, index }) => (
          <div
            key={id}
            role="row"
            aria-rowindex={index + 2}
            style={{ top: index * height }}
            className={cn(
              "absolute inset-x-0 grid h-(--line-h) grid-cols-[minmax(12rem,20rem)_minmax(14rem,1fr)] border-b border-hair",
              // Its question lies over the rows below.
              id === selected?.id ? "z-1" : "hover:bg-(--wash-hover)",
            )}
          >
            {Object.entries(kind.columns).map(([name, column], place) => {
              const isSelected = id === selected?.id && name === selected.column;
              return (
                <TableCell
                  key={name}
                  {...{ records, id, select, leave }}
                  kind={kind.name}
                  column={name}
                  label={column.label}
                  place={place + 1}
                  isSelected={isSelected}
                  isEdited={isSelected && selected.isEdited}
                  edit={canEdit ? edit : undefined}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

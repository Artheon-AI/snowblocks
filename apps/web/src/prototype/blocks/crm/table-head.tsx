// PROTOTYPE ONLY. The first and the last line of a table. A press on a heading opens what can be
// done with its column, dragging it moves the column, and its edge changes the width. The foot adds
// a column up.
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  EyeOff,
  Group,
  ListFilter,
  PencilLine,
  Plus,
  Sigma,
  Trash2,
} from "lucide-react";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";

import { cn } from "@/lib/utils";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import { DeleteField, FieldForm, type FieldPlace } from "./field-form";
import { FieldList } from "./field-list";
import {
  KIND_NAME,
  type Calc,
  type Column,
  type Data,
  type Field,
  type Kind,
  type Sort,
} from "./model";
import type { Value } from "./model";
import { alignsRight, CALC_NAME, calcsFor, calculate, groups, sortWords } from "./values";

export type Col = { path: string; field: Field; width: number };

/** Where a field of the team's own belongs, for the path a column has. */
const placeOf = (kind: Kind, path: string, listId?: string): FieldPlace =>
  path.startsWith("list.") && listId ? { list: listId } : path.includes(".") ? "company" : kind;

const NARROW = 72;

export type HeadActs = {
  onSort?: ((sort: Sort[]) => void) | undefined;
  onFilter?: ((path: string) => void) | undefined;
  onGroup?: ((path: string | undefined) => void) | undefined;
  onColumns?: ((columns: Column[]) => void) | undefined;
  onCalc?: ((path: string, calc: Calc | undefined) => void) | undefined;
};

export function Head({
  id,
  kind,
  listId,
  col,
  index,
  lead,
  columns,
  count,
  sort,
  group,
  calc,
  drop,
  onDrop,
  onDrag,
  acts,
}: {
  id: string;
  kind: Kind;
  listId?: string | undefined;
  col: Col;
  index: number;
  lead: number;
  count: number;
  columns: Column[];
  sort: Sort[];
  group?: string | undefined;
  calc: Calc | undefined;
  /** Where the heading that is being dragged would land. */
  drop: number | null;
  onDrop: (to: number | null) => void;
  onDrag: (drag: { path: string; width: number } | null) => void;
  acts: HeadActs;
}) {
  const { path, field } = col;
  const { onSort, onFilter, onGroup, onColumns, onCalc } = acts;
  const name = index === 0;
  const [open, setOpen] = useState(false);
  const [change, setChange] = useState<"edit" | "delete" | null>(null);
  const sorting = sort.find((entry) => entry.field === path);
  const [up, down] = sortWords(field);
  const press = useRef({ x: 0, was: false, moved: false });
  const start = useRef({ x: 0, width: 0 });
  const place = (to: number) => {
    const own = columns.find((column) => column.field === path);
    if (own) onColumns?.(columns.filter((column) => column.field !== path).toSpliced(to, 0, own));
  };
  const widen = (width: number) =>
    onColumns?.(
      columns.map((column) =>
        column.field === path ? { ...column, width: Math.max(NARROW, Math.round(width)) } : column,
      ),
    );
  /** The gap between two headings that is nearest to the pointer. The name stays first. */
  const gapAt = (x: number) => {
    let best = 1;
    let near = Infinity;
    for (let at = 1; at <= count; at += 1) {
      const box = document
        .getElementById(`${id}-h-${String(Math.min(at, count - 1))}`)
        ?.getBoundingClientRect();
      if (!box) continue;
      const edge = at === count ? box.right : box.left;
      if (Math.abs(edge - x) < near) [best, near] = [at, Math.abs(edge - x)];
    }
    return best;
  };
  const line =
    drop === index
      ? "before:absolute before:inset-y-0 before:-left-px before:z-20 before:w-0.5 before:bg-ring"
      : drop === count && index === count - 1
        ? "before:absolute before:inset-y-0 before:right-0 before:z-20 before:w-0.5 before:bg-ring"
        : "";
  const label = (
    <>
      <span className="truncate">{field.name}</span>
      {sorting &&
        (sorting.dir === "up" ? (
          <ArrowUp className="size-3 shrink-0" aria-label={up} />
        ) : (
          <ArrowDown className="size-3 shrink-0" aria-label={down} />
        ))}
    </>
  );
  return (
    <div
      id={`${id}-h-${String(index)}`}
      role="columnheader"
      aria-sort={sorting ? (sorting.dir === "up" ? "ascending" : "descending") : undefined}
      style={name ? { left: lead } : undefined}
      className={cn(
        "group/head relative flex min-w-0 items-center",
        name && "sticky z-10 border-r border-hair bg-panel",
        line,
      )}
    >
      <DropdownMenu open={open} onOpenChange={(next) => !next && setOpen(false)}>
        <DropdownMenuTrigger
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            press.current = { x: event.clientX, was: open, moved: false };
            if (!name && onColumns) event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
            if (!press.current.moved && Math.abs(event.clientX - press.current.x) < 5) return;
            press.current.moved = true;
            onDrop(gapAt(event.clientX));
          }}
          onPointerUp={(event) => {
            if (!press.current.moved) return;
            const to = gapAt(event.clientX);
            onDrop(null);
            place(to > index ? to - 1 : to);
          }}
          onPointerCancel={() => onDrop(null)}
          onClick={() => {
            if (!press.current.moved) setOpen(!press.current.was);
            press.current = { x: 0, was: false, moved: false };
          }}
          onContextMenu={(event) => {
            event.preventDefault();
            setOpen(true);
          }}
          render={
            <button
              type="button"
              className={cn(
                "flex h-full w-full min-w-0 touch-none items-center gap-1 px-2 text-left outline-none hover:bg-(--wash-hover) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-expanded:bg-(--wash-on) aria-expanded:text-foreground",
                name && lead === 0 && "pl-(--space-4)",
                alignsRight(field) && "justify-end",
              )}
            />
          }
        >
          {label}
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-52">
          <DropdownMenuGroup>
            {onSort && (
              <>
                <DropdownMenuItem onClick={() => onSort([{ field: path, dir: "up" }])}>
                  <ArrowUp /> {up}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onSort([{ field: path, dir: "down" }])}>
                  <ArrowDown /> {down}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            {onFilter && (
              <DropdownMenuItem onClick={() => onFilter(path)}>
                <ListFilter /> Filter
              </DropdownMenuItem>
            )}
            {onGroup && groups(field) && (
              <DropdownMenuItem onClick={() => onGroup(group === path ? undefined : path)}>
                <Group /> {group === path ? "Stop grouping" : "Group by this"}
              </DropdownMenuItem>
            )}
            {onCalc && (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <Sigma /> Calculate
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-44">
                  <CalcChoices field={field} calc={calc} onCalc={(next) => onCalc(path, next)} />
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
          </DropdownMenuGroup>
          {!name && onColumns && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuItem disabled={index <= 1} onClick={() => place(index - 1)}>
                  <ArrowLeft /> Move left
                </DropdownMenuItem>
                <DropdownMenuItem disabled={index >= count - 1} onClick={() => place(index + 1)}>
                  <ArrowRight /> Move right
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => onColumns(columns.filter((column) => column.field !== path))}
                >
                  <EyeOff /> Hide
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </>
          )}
          {field.own && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuItem onClick={() => setChange("edit")}>
                  <PencilLine /> Edit field
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onClick={() => setChange("delete")}>
                  <Trash2 /> Delete field
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {field.own && (
        <Popover open={change === "edit"} onOpenChange={(next) => !next && setChange(null)}>
          <PopoverTrigger
            nativeButton={false}
            tabIndex={-1}
            render={<span aria-hidden className="pointer-events-none absolute inset-0" />}
          />
          <PopoverContent align="start" className="w-72 p-(--space-3)">
            <FieldForm
              kind={kind}
              listId={path.startsWith("list.") ? listId : undefined}
              field={{ ...field, id: path.split(".").at(-1) ?? path, name: bare(field) }}
              onCancel={() => setChange(null)}
              onDone={() => setChange(null)}
            />
          </PopoverContent>
        </Popover>
      )}
      {change === "delete" && (
        <DeleteField
          place={placeOf(kind, path, listId)}
          field={{ ...field, id: path.split(".").at(-1) ?? path, name: bare(field) }}
          close={() => setChange(null)}
        />
      )}
      {onColumns && (
        <span
          role="separator"
          aria-orientation="vertical"
          aria-label={`Width of ${field.name}`}
          aria-valuenow={col.width}
          tabIndex={0}
          title="Drag to resize, double-click to fit"
          onDoubleClick={() => widen(fitting(id, index, col.width))}
          onKeyDown={(event) => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            event.stopPropagation();
            widen(col.width + (event.key === "ArrowLeft" ? -16 : 16));
          }}
          onPointerDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
            event.currentTarget.setPointerCapture(event.pointerId);
            // The name can be wider than it asks for, and is dragged from what it is.
            start.current = {
              x: event.clientX,
              width: event.currentTarget.parentElement?.offsetWidth ?? col.width,
            };
          }}
          onPointerMove={(event) => {
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
            onDrag({
              path,
              width: Math.max(NARROW, start.current.width + event.clientX - start.current.x),
            });
          }}
          onPointerUp={(event) => {
            event.currentTarget.releasePointerCapture(event.pointerId);
            const by = event.clientX - start.current.x;
            onDrag(null);
            if (Math.abs(by) > 1) widen(start.current.width + by);
          }}
          className="absolute inset-y-0 -right-1 z-10 w-2 cursor-col-resize touch-none outline-none after:absolute after:inset-y-1.5 after:left-1/2 after:w-px after:bg-hair-3 after:opacity-0 group-hover/head:after:opacity-100 focus-visible:after:w-0.5 focus-visible:after:bg-ring focus-visible:after:opacity-100"
        />
      )}
    </div>
  );
}

const bare = (field: Field) => field.name.replace(/^.* › /, "");

/** As wide as the widest value in sight. */
function fitting(id: string, index: number, now: number): number {
  let wide = 0;
  for (const cell of document.querySelectorAll<HTMLElement>(
    `[id^="${id}-"][data-c="${String(index)}"]`,
  )) {
    const range = document.createRange();
    range.selectNodeContents(cell);
    // What is cut off counts in full.
    const cut = [...cell.querySelectorAll<HTMLElement>(".truncate")].reduce(
      (all, part) => all + part.scrollWidth - part.clientWidth,
      0,
    );
    wide = Math.max(wide, range.getBoundingClientRect().width + cut);
  }
  const head = document.getElementById(`${id}-h-${String(index)}`)?.querySelector("span");
  wide = Math.max(wide, (head?.scrollWidth ?? 0) + 8);
  return wide > 0 ? Math.min(480, wide + 24) : now;
}

/** Another field, or a new one of the team's own. */
export function AddColumn({
  data,
  kind,
  listId,
  columns,
  onColumns,
}: {
  data: Data;
  kind: Kind;
  listId?: string | undefined;
  columns: Column[];
  onColumns: (columns: Column[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [making, setMaking] = useState<string | null>(null);
  const plus = useRef<HTMLButtonElement>(null);
  const add = (path: string) => {
    // A field of the list goes beside the others that only the list has.
    const last = path.startsWith("list.")
      ? columns.findLastIndex((column) => column.field.startsWith("list."))
      : -1;
    const at = last === -1 ? columns.length : last + 1;
    flushSync(() => {
      onColumns(columns.toSpliced(at, 0, { field: path }));
      setOpen(false);
    });
    // The new column stands at the far end, so the table goes there.
    plus.current?.scrollIntoView({ block: "nearest", inline: "end" });
  };
  return (
    <div className="grid place-items-center">
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          setMaking(null);
        }}
      >
        <PopoverTrigger
          render={
            <button
              ref={plus}
              type="button"
              aria-label="Add a column"
              title="Add a column"
              className="grid size-(--ctl-xs) place-items-center rounded-md text-icon outline-none hover:bg-(--wash-on) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-(--wash-on) [&_svg]:size-3.5"
            />
          }
        >
          <Plus />
        </PopoverTrigger>
        <PopoverContent
          align="end"
          className={cn(making === null ? "w-60 p-1" : "w-72 p-(--space-3)")}
        >
          {making === null ? (
            <FieldList
              data={data}
              kind={kind}
              listId={listId}
              hide={columns.map((column) => column.field)}
              onPick={add}
              onNew={setMaking}
            />
          ) : (
            <FieldForm
              kind={kind}
              listId={listId}
              name={making}
              onCancel={() => setMaking(null)}
              onDone={add}
            />
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}

/** Over the headings of a list: what stands in the list alone, and what belongs to the record. */
export function Band({
  cols,
  kind,
  lead,
  ticks,
  adds,
}: {
  cols: Col[];
  kind: Kind;
  lead: number;
  ticks: boolean;
  adds: boolean;
}) {
  const own = (col: Col) => col.path.startsWith("list.");
  const { one } = KIND_NAME[kind];
  const runs: { own: boolean; span: number }[] = [];
  for (const col of cols.slice(1)) {
    const last = runs.at(-1);
    if (last?.own === own(col)) last.span += 1;
    else runs.push({ own: own(col), span: 1 });
  }
  return (
    <div aria-hidden className="grid h-6 grid-cols-(--cols) items-end bg-panel text-xs text-text-3">
      {ticks && <div className="sticky left-0 z-10 h-full bg-panel" />}
      <div style={{ left: lead }} className="sticky z-10 h-full border-r border-hair bg-panel" />
      {runs.map((run, index) => (
        <div
          // The runs have no name of their own, and only their order tells them apart.
          // oxlint-disable-next-line react/no-array-index-key
          key={index}
          style={{ gridColumn: `span ${String(run.span)}` }}
          className={cn(
            "flex h-full min-w-0 items-end px-2",
            run.own && "border-x border-hair bg-(--wash) text-text-2",
            index > 0 && !run.own && "border-l-0",
          )}
        >
          <span className="truncate">{run.own ? "Only in this list" : `From the ${one}`}</span>
        </div>
      ))}
      {adds && <div />}
    </div>
  );
}

function CalcChoices({
  field,
  calc,
  onCalc,
}: {
  field: Field;
  calc: Calc | undefined;
  onCalc: (calc: Calc | undefined) => void;
}) {
  return (
    <DropdownMenuRadioGroup
      value={calc ?? "none"}
      onValueChange={(next) => onCalc(next === "none" ? undefined : (next as Calc))}
    >
      {calcsFor(field).map((one) => (
        <DropdownMenuRadioItem key={one} value={one} closeOnClick>
          {CALC_NAME[one]}
        </DropdownMenuRadioItem>
      ))}
      <DropdownMenuRadioItem value="none" closeOnClick>
        Nothing
      </DropdownMenuRadioItem>
    </DropdownMenuRadioGroup>
  );
}

/** What a column comes to, in words that need no heading. */
export function Sum({ field, calc, values }: { field: Field; calc: Calc; values: Value[] }) {
  return (
    <>
      {(calc === "count" || calc === "average") && (
        <span className="text-text-3">{calc === "average" ? "Average" : CALC_NAME[calc]}</span>
      )}
      <span className="truncate font-medium text-foreground tabular-nums">
        {calculate(field, calc, values)}
      </span>
    </>
  );
}

export function Foot({
  col,
  first,
  lead,
  values,
  calc,
  onCalc,
}: {
  col: Col;
  first: boolean;
  lead: number;
  values: Value[];
  calc: Calc | undefined;
  onCalc: (calc: Calc | undefined) => void;
}) {
  return (
    <div
      style={first ? { left: lead } : undefined}
      className={cn("min-w-0", first && "sticky z-10 border-r border-hair bg-panel")}
    >
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              aria-label={`Calculation for ${col.field.name}`}
              className={cn(
                "group/foot flex h-full w-full min-w-0 items-center gap-1.5 px-2 outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-expanded:bg-(--wash-on)",
                alignsRight(col.field) && "justify-end",
              )}
            />
          }
        >
          {calc ? (
            <Sum field={col.field} calc={calc} values={values} />
          ) : (
            <span className="text-text-3 opacity-0 group-hover/foot:opacity-100 group-focus-visible/foot:opacity-100">
              Calculate
            </span>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-44" side="top">
          <DropdownMenuGroup>
            <DropdownMenuLabel>{col.field.name}</DropdownMenuLabel>
            <CalcChoices field={col.field} calc={calc} onCalc={onCalc} />
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

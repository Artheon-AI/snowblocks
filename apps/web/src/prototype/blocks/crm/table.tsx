// PROTOTYPE ONLY. The one table of the CRM. Companies, contacts, deals, lists and the related
// records of a page all draw it. One cell is active at a time and has the keys: the arrows and
// J and K move, Enter changes a value or opens the name, Space opens beside the page, X ticks.
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, EyeOff, Filter, Plus } from "lucide-react";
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
  type ReactNode,
} from "react";

import { cn } from "@/lib/utils";

import { openRecord, useDevice } from "../../nav";
import { useProto } from "../../state";
import { Checkbox } from "../../ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import { canEdit, saveValue } from "./actions";
import { valueOf, type Row } from "./derive";
import { Editor, Show, type Close } from "./fields";
import { FieldList } from "./field-list";
import { RecordMark } from "./marks";
import type { Calc, Column, Data, Field, Kind, Sort } from "./model";
import { fieldAt } from "./schema";
import { alignsRight, CALC_NAME, calcsFor, calculate } from "./values";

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
  calcs?: Record<string, Calc>;
  onCalcs?: ((calcs: Record<string, Calc>) => void) | undefined;
  /** Ticked rows by record. Without it there is nothing to tick. */
  ticked?: Set<string>;
  onTick?: ((refs: Set<string>) => void) | undefined;
  label: string;
  /** Under the last row, such as "Add a company". */
  after?: ReactNode;
};

type Col = { path: string; field: Field; width: number };
type Spot = { row: number; col: number };

const TICK = 36;
const ADD = 40;

export function Table(props: TableProps) {
  const phone = useDevice() === "phone";
  return phone ? <Lines {...props} /> : <Grid {...props} />;
}

// ---------------------------------------------------------------- the grid

function Grid({
  data,
  rows,
  kind,
  listId,
  columns,
  onColumns,
  sort = [],
  onSort,
  onFilter,
  calcs,
  onCalcs,
  ticked,
  onTick,
  label,
  after,
}: TableProps) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<Spot | null>(null);
  const [editing, setEditing] = useState(false);
  const [dragged, setDragged] = useState<{ path: string; width: number } | null>(null);
  const peek = useProto((s) => s.peek);

  const cols = useMemo<Col[]>(
    () =>
      columns.flatMap((column) => {
        const field = fieldAt(data, kind, column.field, listId);
        if (!field) return [];
        const width =
          dragged?.path === column.field ? dragged.width : (column.width ?? field.width ?? 140);
        return [{ path: column.field, field, width }];
      }),
    [columns, data, kind, listId, dragged],
  );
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

  const move = useCallback(
    (to: Spot) => {
      const next = {
        row: Math.max(0, Math.min(rows.length - 1, to.row)),
        col: Math.max(0, Math.min(cols.length - 1, to.col)),
      };
      setActive(next);
      const cell = document.getElementById(`${id}-${String(next.row)}-${String(next.col)}`);
      cell?.scrollIntoView({ block: "nearest", inline: "nearest" });
    },
    [rows.length, cols.length, id],
  );
  const canType = (spot: Spot) => {
    const [row, col] = [rows[spot.row], cols[spot.col]];
    return row !== undefined && col !== undefined && canEdit(row.rec, col.path, col.field);
  };
  const tick = (ref: string) => {
    if (!ticked || !onTick) return;
    const next = new Set(ticked);
    if (!next.delete(ref)) next.add(ref);
    onTick(next);
  };
  const edit = (spot: Spot) => {
    if (!canType(spot)) return;
    const [row, col] = [rows[spot.row], cols[spot.col]];
    setActive(spot);
    if (row && col?.field.type === "check")
      saveValue(row, col.path, valueOf(data, row, col.path) !== true);
    else setEditing(true);
  };
  const close: Close = (to) => {
    setEditing(false);
    box.current?.focus({ preventScroll: true });
    if (!active) return;
    if (to === "down") move({ ...active, row: active.row + 1 });
    if (to === "right") move({ ...active, col: active.col + 1 });
    if (to === "left") move({ ...active, col: active.col - 1 });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget || event.metaKey || event.ctrlKey || event.altKey)
      return;
    const at = active ?? { row: -1, col: 0 };
    const row = active ? rows[active.row] : undefined;
    const done = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    const by: Record<string, Spot> = {
      ArrowDown: { row: at.row + 1, col: at.col },
      j: { row: at.row + 1, col: at.col },
      ArrowUp: { row: at.row - 1, col: at.col },
      k: { row: at.row - 1, col: at.col },
      ArrowRight: { row: Math.max(0, at.row), col: at.col + 1 },
      ArrowLeft: { row: Math.max(0, at.row), col: at.col - 1 },
      Home: { row: 0, col: at.col },
      End: { row: rows.length - 1, col: at.col },
    };
    const to = by[event.key];
    if (to) {
      done();
      move(to);
      const next = rows[Math.max(0, Math.min(rows.length - 1, to.row))];
      // A record that is open beside the table follows the keys.
      if (peek && next && to.row !== at.row) openRecord(next.rec.ref);
      return;
    }
    if (!row || !active) return;
    if (event.key === "Enter") {
      done();
      if (active.col === 0) openRecord(row.rec.ref);
      else edit(active);
    } else if (event.key === "F2") {
      done();
      edit(active);
    } else if (event.key === " ") {
      done();
      openRecord(row.rec.ref, { force: "peek" });
    } else if (event.key === "x" && ticked) {
      done();
      tick(row.rec.ref);
    } else if (
      (event.key === "Backspace" || event.key === "Delete") &&
      active.col > 0 &&
      canType(active)
    ) {
      const col = cols[active.col];
      if (!col || col.field.type === "status" || col.field.type === "step") return;
      done();
      saveValue(row, col.path, null);
    }
  };

  const latest = useRef({ move, edit, tick, close, active });
  useEffect(() => {
    latest.current = { move, edit, tick, close, active };
  });
  // The same functions for every row, so that a row draws again only when it changes itself.
  const act = useMemo<RowActs>(
    () => ({
      press: (row, col) => {
        const { active: now, edit: change, move: go } = latest.current;
        if (now?.row === row && now.col === col) change({ row, col });
        else go({ row, col });
        box.current?.focus({ preventScroll: true });
      },
      edit: (row, col) => latest.current.edit({ row, col }),
      tick: (ref) => latest.current.tick(ref),
      close: (to) => latest.current.close(to),
    }),
    [],
  );

  const all =
    ticked !== undefined && rows.length > 0 && rows.every((row) => ticked.has(row.rec.ref));
  const some = ticked !== undefined && rows.some((row) => ticked.has(row.rec.ref));

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div
        ref={box}
        role="grid"
        tabIndex={0}
        aria-label={label}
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
      >
        <div className="flex min-h-full flex-col" style={style}>
          <div
            role="row"
            className="sticky top-0 z-20 grid h-(--th-h) grid-cols-(--cols) border-b border-hair bg-panel text-xs text-text-2"
          >
            {ticked && (
              <div
                role="columnheader"
                className="sticky left-0 z-10 grid place-items-center bg-panel pl-1.5"
              >
                <Checkbox
                  aria-label="Tick every row"
                  checked={all}
                  indeterminate={some && !all}
                  onCheckedChange={() =>
                    onTick?.(new Set(all ? [] : rows.map((row) => row.rec.ref)))
                  }
                />
              </div>
            )}
            {cols.map((col, index) => (
              <Head
                key={col.path}
                col={col}
                index={index}
                lead={lead}
                count={cols.length}
                columns={columns}
                sort={sort}
                onSort={onSort}
                onFilter={onFilter}
                onColumns={onColumns}
                onDrag={setDragged}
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
          <div role="rowgroup" className="flex-1">
            {rows.map((row, index) => (
              <Line
                key={row.key}
                data={data}
                row={row}
                index={index}
                id={id}
                cols={cols}
                lead={lead}
                act={act}
                col={active?.row === index ? active.col : -1}
                editing={editing && active?.row === index}
                open={peek === row.rec.ref}
                tick={ticked ? ticked.has(row.rec.ref) : undefined}
                ticking={some}
                far={rows.length > 100}
              />
            ))}
            {after}
          </div>
          {calcs && onCalcs && rows.length > 0 && (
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
                  values={calcs[col.path] ? rows.map((row) => valueOf(data, row, col.path)) : []}
                  calc={calcs[col.path]}
                  onCalc={(calc) => {
                    const { [col.path]: _old, ...rest } = calcs;
                    onCalcs(calc ? { ...rest, [col.path]: calc } : rest);
                  }}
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

// ---------------------------------------------------------------- a row

type RowActs = {
  press: (row: number, col: number) => void;
  edit: (row: number, col: number) => void;
  tick: (ref: string) => void;
  close: Close;
};

// A cell that stays in place while the rest scrolls has to be solid, with the wash drawn over it.
const FILL =
  "bg-panel group-hover/row:bg-[linear-gradient(var(--wash-hover),var(--wash-hover))] group-data-on/row:bg-[linear-gradient(var(--wash-on),var(--wash-on))]";

const Line = memo(function Line({
  data,
  row,
  index,
  id,
  cols,
  lead,
  act,
  col: activeCol,
  editing,
  open,
  tick,
  ticking,
  far,
}: {
  data: Data;
  row: Row;
  index: number;
  id: string;
  cols: Col[];
  lead: number;
  act: RowActs;
  col: number;
  editing: boolean;
  open: boolean;
  tick: boolean | undefined;
  ticking: boolean;
  far: boolean;
}) {
  const { rec } = row;
  return (
    <div
      role="row"
      aria-rowindex={index + 2}
      aria-selected={tick}
      data-on={open || tick ? "" : undefined}
      className={cn(
        "group/row grid h-(--line-h) grid-cols-(--cols) border-b border-hair hover:bg-(--wash-hover) data-on:bg-(--wash-on)",
        // Rows far out of sight are not laid out, which keeps long tables quick.
        far && "[contain-intrinsic-size:auto_var(--line-h)] [content-visibility:auto]",
      )}
    >
      {tick !== undefined && (
        <div
          role="gridcell"
          className={cn("sticky left-0 z-10 grid place-items-center pl-1.5", FILL)}
        >
          <Checkbox
            tabIndex={-1}
            aria-label={`Tick ${rec.name}`}
            checked={tick}
            onCheckedChange={() => act.tick(rec.ref)}
            className={cn(!ticking && !tick && "opacity-0 group-hover/row:opacity-100")}
          />
        </div>
      )}
      {cols.map((col, at) => {
        const here = at === activeCol;
        const name = at === 0;
        return (
          <div
            key={col.path}
            id={`${id}-${String(index)}-${String(at)}`}
            role={name ? "rowheader" : "gridcell"}
            style={name ? { left: lead } : undefined}
            onClick={() => act.press(index, at)}
            onDoubleClick={() => act.edit(index, at)}
            className={cn(
              "relative flex min-w-0 items-center overflow-hidden px-2",
              name && "sticky z-10 gap-2 border-r border-hair font-medium",
              name && FILL,
              name && lead === 0 && "pl-(--space-4)",
              alignsRight(col.field) && "justify-end",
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
                    act.press(index, -1);
                    openRecord(rec.ref);
                  }}
                  className="min-w-0 truncate rounded-sm text-left outline-none hover:underline hover:decoration-foreground/40 hover:underline-offset-[3px]"
                >
                  {rec.name}
                </button>
              </>
            ) : (
              <Show data={data} row={row} path={col.path} field={col.field} />
            )}
            {here && editing && (
              <Editor data={data} row={row} path={col.path} field={col.field} close={act.close} />
            )}
          </div>
        );
      })}
    </div>
  );
});

// ---------------------------------------------------------------- the head

function Head({
  col,
  index,
  lead,
  count,
  columns,
  sort,
  onSort,
  onFilter,
  onColumns,
  onDrag,
}: {
  col: Col;
  index: number;
  lead: number;
  count: number;
  columns: Column[];
  sort: Sort[];
  onSort: TableProps["onSort"];
  onFilter: TableProps["onFilter"];
  onColumns: TableProps["onColumns"];
  onDrag: (drag: { path: string; width: number } | null) => void;
}) {
  const { path, field } = col;
  const name = index === 0;
  const sorting = sort.find((entry) => entry.field === path);
  const place = (to: number) => {
    const next = columns.filter((column) => column.field !== path);
    const own = columns.find((column) => column.field === path);
    if (own) onColumns?.(next.toSpliced(to, 0, own));
  };
  const widen = (width: number) =>
    onColumns?.(
      columns.map((column) =>
        column.field === path ? { ...column, width: Math.max(72, Math.round(width)) } : column,
      ),
    );
  const start = useRef({ x: 0, width: 0 });
  const label = (
    <>
      <span className="truncate">{field.name}</span>
      {sorting &&
        (sorting.dir === "up" ? (
          <ArrowUp className="size-3 shrink-0" aria-label="Sorted up" />
        ) : (
          <ArrowDown className="size-3 shrink-0" aria-label="Sorted down" />
        ))}
    </>
  );
  return (
    <div
      role="columnheader"
      aria-sort={sorting ? (sorting.dir === "up" ? "ascending" : "descending") : undefined}
      style={name ? { left: lead } : undefined}
      className={cn(
        "group/head relative flex min-w-0 items-center",
        name && "sticky z-10 border-r border-hair bg-panel",
      )}
    >
      {onSort ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <button
                type="button"
                className={cn(
                  "flex h-full w-full min-w-0 items-center gap-1 px-2 text-left outline-none hover:bg-(--wash-hover) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-expanded:bg-(--wash-on) aria-expanded:text-foreground",
                  alignsRight(field) && "justify-end",
                )}
              />
            }
          >
            {label}
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-48">
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={() => onSort([{ field: path, dir: "up" }])}>
                <ArrowUp /> Sort up
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onSort([{ field: path, dir: "down" }])}>
                <ArrowDown /> Sort down
              </DropdownMenuItem>
              {onFilter && (
                <DropdownMenuItem onClick={() => onFilter(path)}>
                  <Filter /> Filter
                </DropdownMenuItem>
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
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <span
          className={cn(
            "flex w-full min-w-0 items-center gap-1 px-2",
            name && lead === 0 && "pl-(--space-4)",
            alignsRight(field) && "justify-end",
          )}
        >
          {label}
        </span>
      )}
      {onColumns && (
        <span
          role="separator"
          aria-orientation="vertical"
          aria-label={`Width of ${field.name}`}
          aria-valuenow={col.width}
          tabIndex={0}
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
              width: Math.max(72, start.current.width + event.clientX - start.current.x),
            });
          }}
          onPointerUp={(event) => {
            event.currentTarget.releasePointerCapture(event.pointerId);
            const by = event.clientX - start.current.x;
            onDrag(null);
            if (by !== 0) widen(start.current.width + by);
          }}
          className="absolute inset-y-0 -right-1 z-10 w-2 cursor-col-resize outline-none after:absolute after:inset-y-1.5 after:left-1/2 after:w-px after:bg-hair-3 after:opacity-0 group-hover/head:after:opacity-100 focus-visible:after:w-0.5 focus-visible:after:bg-ring focus-visible:after:opacity-100"
        />
      )}
    </div>
  );
}

function AddColumn({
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
  return (
    <div className="grid place-items-center">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <button
              type="button"
              aria-label="Add a column"
              title="Add a column"
              className="grid size-6 place-items-center rounded-md text-icon outline-none hover:bg-(--wash-on) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-(--wash-on) [&_svg]:size-3.5"
            />
          }
        >
          <Plus />
        </PopoverTrigger>
        <PopoverContent align="end" className="w-60 p-1">
          <FieldList
            data={data}
            kind={kind}
            listId={listId}
            hide={columns.map((column) => column.field)}
            onPick={(path) => {
              onColumns([...columns, { field: path }]);
              setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}

// ---------------------------------------------------------------- the foot

function Foot({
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
  values: Parameters<typeof calculate>[2];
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
              aria-label={`Foot of ${col.field.name}`}
              className={cn(
                "group/foot flex h-full w-full min-w-0 items-center gap-1.5 px-2 outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-expanded:bg-(--wash-on)",
                alignsRight(col.field) && "justify-end",
              )}
            />
          }
        >
          {calc ? (
            <>
              {(calc === "count" || calc === "average") && (
                <span className="text-text-3">{CALC_NAME[calc]}</span>
              )}
              <span className="truncate font-medium text-foreground tabular-nums">
                {calculate(col.field, calc, values)}
              </span>
            </>
          ) : (
            <span className="text-text-3 opacity-0 group-hover/foot:opacity-100 group-focus-visible/foot:opacity-100">
              Calculate
            </span>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-40" side="top">
          <DropdownMenuGroup>
            <DropdownMenuLabel>{col.field.name}</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={calc ?? "none"}
              onValueChange={(next) => onCalc(next === "none" ? undefined : (next as Calc))}
            >
              {calcsFor(col.field).map((one) => (
                <DropdownMenuRadioItem key={one} value={one} closeOnClick>
                  {CALC_NAME[one]}
                </DropdownMenuRadioItem>
              ))}
              <DropdownMenuRadioItem value="none" closeOnClick>
                Nothing
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

// ---------------------------------------------------------------- on a phone

/** A phone shows a line for each record: its name, and what the first columns say under it. */
function Lines({ data, rows, columns, kind, listId, label, after }: TableProps) {
  const cols = columns.slice(1).flatMap(({ field: path }) => {
    const field = fieldAt(data, kind, path, listId);
    return field ? [{ path, field }] : [];
  });
  const money = cols.find(({ field }) => field.type === "value" || field.type === "money");
  const under = cols
    .filter((col) => col !== money && col.field.type !== "step" && col.field.type !== "email")
    .slice(0, 2);
  const step = cols.find(({ field }) => field.type === "step");
  return (
    <ul aria-label={label} className="min-h-0 flex-1 overflow-y-auto">
      {rows.map((row) => (
        <li key={row.key} className="border-b border-hair">
          <button
            type="button"
            onClick={() => openRecord(row.rec.ref)}
            className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <RecordMark rec={row.rec} size="md" />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex items-baseline gap-2">
                <span className="min-w-0 flex-1 truncate text-base font-medium">
                  {row.rec.name}
                </span>
                {money && <Show data={data} row={row} path={money.path} field={money.field} />}
              </span>
              <span className="flex min-w-0 items-center gap-3 text-text-2">
                {under.map(({ path, field }) => {
                  const value = valueOf(data, row, path);
                  return value ? (
                    <span key={path} className="flex min-w-0 shrink-0 items-center last:shrink">
                      {field.type === "record" ? (
                        <span className="truncate">{data.records[String(value)]?.name}</span>
                      ) : (
                        <Show data={data} row={row} path={path} field={field} />
                      )}
                    </span>
                  ) : null;
                })}
              </span>
              {step && (
                <span className="truncate text-text-2">
                  {data.tasks[String(valueOf(data, row, step.path) ?? "")]?.title ?? ""}
                </span>
              )}
            </span>
          </button>
        </li>
      ))}
      {after}
    </ul>
  );
}

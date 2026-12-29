// PROTOTYPE ONLY. A table on a phone: a line for each record with its name and what the first
// columns say. What the rows are sorted by stands at the right, so that the order explains itself.
// A press on the mark ticks, a press on the rest opens.
import { Check, ChevronRight } from "lucide-react";
import { useMemo, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { openRecord } from "../../nav";
import { valueOf, type Row } from "./derive";
import { Show } from "./fields";
import { GroupName, groupRows, type RowGroup } from "./grouping";
import { RecordMark } from "./marks";
import { fieldAt } from "./schema";
import type { TableProps } from "./table";
import { useWindow } from "./use-window";

export function Lines({
  data,
  rows,
  columns,
  kind,
  listId,
  sort = [],
  group,
  ticked,
  onTick,
  label,
  after,
}: TableProps) {
  const box = useRef<HTMLUListElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const cols = useMemo(() => {
    const paths = [sort[0]?.field, ...columns.slice(1).map((column) => column.field)];
    return [...new Set(paths)].flatMap((path) => {
      const field = path && path !== "name" ? fieldAt(data, kind, path, listId) : undefined;
      return path && field ? [{ path, field }] : [];
    });
  }, [columns, data, kind, listId, sort]);
  const by = group ? fieldAt(data, kind, group, listId) : undefined;
  const items = useMemo(() => {
    if (!group || !by) return rows.map((row): Row | RowGroup => row);
    return groupRows(data, rows, group, by).flatMap((one): (Row | RowGroup)[] =>
      folded.has(one.id) ? [one] : [one, ...one.rows],
    );
  }, [data, rows, group, by, folded]);
  const seen = useWindow(box, probe, items.length);
  // Money is what a sales team looks for first, unless the rows are sorted by something else.
  const lead =
    cols.find((col) => col.path === sort[0]?.field) ??
    cols.find(({ field }) => field.type === "value" || field.type === "money");
  const step = cols.find((col) => col.field.type === "step" && col !== lead);
  const under = cols
    .filter(
      (col) => col !== lead && col !== step && col.field.type !== "email" && col.path !== group,
    )
    .slice(0, 2);
  const picking = (ticked?.size ?? 0) > 0;
  const tick = (ref: string) => {
    const next = new Set(ticked);
    if (!next.delete(ref)) next.add(ref);
    onTick?.(next);
  };
  return (
    <ul
      ref={box}
      data-keep="lines"
      aria-label={label}
      className="relative min-h-0 flex-1 overflow-y-auto pb-20"
    >
      <span
        ref={probe}
        aria-hidden
        className={cn("invisible absolute w-0", step ? "h-[84px]" : "h-16")}
      />
      {seen.before > 0 && <li aria-hidden style={{ height: seen.before }} />}
      {items.slice(seen.from, seen.to).map((item) => {
        if (!("rec" in item))
          return (
            <li
              key={`group-${item.id}`}
              className={cn("border-b border-hair bg-(--wash)", step ? "h-[84px]" : "h-16")}
            >
              <button
                type="button"
                aria-expanded={!folded.has(item.id)}
                onClick={() => {
                  const next = new Set(folded);
                  if (!next.delete(item.id)) next.add(item.id);
                  setFolded(next);
                }}
                className="flex size-full items-center gap-2 px-4 text-left font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <ChevronRight
                  className={cn("size-4 text-icon", !folded.has(item.id) && "rotate-90")}
                />
                {by && <GroupName data={data} field={by} group={item} />}
                <span className="font-normal text-text-2 tabular-nums">{item.rows.length}</span>
              </button>
            </li>
          );
        const { rec } = item;
        const on = ticked?.has(rec.ref) ?? false;
        return (
          <li
            key={item.key}
            className={cn(
              "flex border-b border-hair",
              step ? "h-[84px]" : "h-16",
              on && "bg-(--wash-on)",
            )}
          >
            {onTick && (
              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                aria-label={`Select ${rec.name}`}
                onClick={() => tick(rec.ref)}
                className="grid w-14 shrink-0 place-items-center pl-2 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                {on ? (
                  <span className="grid size-8 place-items-center rounded-full bg-acc-fill text-on-acc">
                    <Check className="size-4" />
                  </span>
                ) : (
                  <RecordMark rec={rec} size="md" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => (picking ? tick(rec.ref) : openRecord(rec.ref))}
              className={cn(
                "flex min-w-0 flex-1 flex-col justify-center gap-0.5 py-2 pr-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                !onTick && "pl-4",
              )}
            >
              <span className="flex w-full items-baseline gap-3">
                <span className="min-w-0 flex-1 truncate text-base font-medium">{rec.name}</span>
                {lead && (
                  <span className="max-w-1/2 shrink-0 truncate text-text-2">
                    <Show data={data} row={item} path={lead.path} field={lead.field} plain />
                  </span>
                )}
              </span>
              <span className="flex h-5 w-full min-w-0 items-center gap-3 text-text-2">
                {under.map(({ path, field }) => {
                  const value = valueOf(data, item, path);
                  return value ? (
                    <span key={path} className="flex min-w-0 shrink-0 items-center last:shrink">
                      {field.type === "record" ? (
                        <span className="truncate">{data.records[String(value)]?.name}</span>
                      ) : (
                        <Show data={data} row={item} path={path} field={field} plain />
                      )}
                    </span>
                  ) : null;
                })}
              </span>
              {step && (
                <span className="h-5 w-full truncate text-text-2">
                  {data.tasks[String(valueOf(data, item, step.path) ?? "")]?.title ??
                    "No next step"}
                </span>
              )}
            </button>
          </li>
        );
      })}
      {seen.after > 0 && <li aria-hidden style={{ height: seen.after }} />}
      {after && <li>{after}</li>}
    </ul>
  );
}

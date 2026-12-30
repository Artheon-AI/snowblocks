import { ArrowDown, ArrowUp, ArrowUpDown, Plus, X } from "lucide-react";
import { useState } from "react";

import { Grip, useReorder } from "@/components/reorder";
import { Button, buttonVariants } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useSource } from "@/features/records/source";
import { cn } from "@/lib/utils";
import { FieldList } from "./field-list";
import { MOST_SORTS, sortWords, type Sort, type TableLayout } from "./layout";

/** Amounts are read from the top, and names from A. */
const fromTheTop = ["number", "money"];

/** What the list is sorted by, one field after the other. */
export function SortButton({
  kind,
  sort,
  arrange,
}: {
  kind: string;
  /** Only fields that the kind has. */
  sort: Sort[];
  arrange: (change: TableLayout) => void;
}) {
  const { records } = useSource();
  const [isAdding, add] = useState(false);
  const columnOf = (field: string) =>
    records
      .cellsOf(kind)
      .map((name) => records.column({ kind, column: name })!)
      .find(({ by }) => by === field)!;
  const change = (next: Sort[]) => arrange({ sort: next });
  const { list, held, gripOf } = useReorder(
    sort.map(({ field }) => field),
    (field, to) => {
      const from = sort.findIndex((one) => one.field === field);
      change(sort.toSpliced(from, 1).toSpliced(to, 0, sort[from]!));
    },
  );
  const [first] = sort;
  const Arrow = !first ? ArrowUpDown : first.descending ? ArrowDown : ArrowUp;
  return (
    <Popover onOpenChange={() => add(false)}>
      <PopoverTrigger
        aria-label="Sort"
        className={cn(
          buttonVariants({ variant: "tool", size: "sm" }),
          "min-w-0 px-2 @max-lg/page:w-(--ctl-sm) @max-lg/page:px-0! max-sm:h-11! max-sm:w-[34px]!",
        )}
      >
        <Arrow aria-hidden />
        <span className="truncate @max-lg/page:hidden">
          {first ? columnOf(first.field).label : "Sort"}
          {sort.length > 1 && ` +${String(sort.length - 1)}`}
        </span>
      </PopoverTrigger>
      <PopoverContent aria-label="Sort" className="w-80 gap-1">
        {isAdding || !first ? (
          <FieldList
            kind={kind}
            search="Sort by"
            hide={records
              .cellsOf(kind)
              .filter((name) =>
                sort.some(({ field }) => field === records.column({ kind, column: name })!.by),
              )}
            pick={(name) => {
              const { by, is } = records.column({ kind, column: name })!;
              change([...sort, { field: by, descending: fromTheTop.includes(is.type) }]);
              add(false);
            }}
          />
        ) : (
          <>
            <ul ref={list} aria-label="Sorted by" className="flex flex-col gap-0.5">
              {sort.map(({ field, descending }, at) => {
                const { label, is } = columnOf(field);
                const Way = descending ? ArrowDown : ArrowUp;
                return (
                  <li
                    key={field}
                    className={cn(
                      "flex min-h-(--ctl-sm) items-center gap-1 rounded-md pr-0.5 max-sm:min-h-11",
                      held === field && "bg-(--wash-on)",
                    )}
                  >
                    {sort.length > 1 ? (
                      <Grip name={label} of={gripOf(field)} />
                    ) : (
                      <span className="w-1" />
                    )}
                    <span className="min-w-0 flex-1 truncate">{label}</span>
                    <button
                      type="button"
                      onClick={() =>
                        change(sort.toSpliced(at, 1, { field, descending: !descending }))
                      }
                      className="flex h-(--ctl-xs) shrink-0 items-center gap-1 rounded-md px-1.5 text-xs text-text-2 hover:bg-(--wash-on) hover:text-foreground max-sm:h-11"
                    >
                      {sortWords(is)[descending ? 1 : 0]}
                      <Way aria-hidden className="size-3" />
                    </button>
                    <Button
                      variant="tool"
                      size="icon-xs"
                      aria-label={`Do not sort by ${label}`}
                      onClick={() => change(sort.toSpliced(at, 1))}
                    >
                      <X aria-hidden />
                    </Button>
                  </li>
                );
              })}
            </ul>
            {sort.length < MOST_SORTS && (
              <Button
                variant="tool"
                size="sm"
                className="self-start px-2 text-text-2 max-sm:h-11"
                onClick={() => add(true)}
              >
                <Plus aria-hidden /> Then by another field
              </Button>
            )}
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** Says to a screen reader how the table is sorted. */
export function SortedBy({ kind, sort }: { kind: string; sort: Sort[] }) {
  const { records } = useSource();
  const columns = records.cellsOf(kind).map((name) => records.column({ kind, column: name })!);
  const orders = (sort.length ? sort : [{ field: "name", descending: false }]).flatMap((one) => {
    const by = columns.find((column) => column.by === one.field);
    return by ? `${by.label.toLowerCase()}, ${sortWords(by.is)[one.descending ? 1 : 0]}` : [];
  });
  return (
    <p role="status" className="sr-only">
      {`Sorted by ${orders.join(", then by ")}.`}
    </p>
  );
}

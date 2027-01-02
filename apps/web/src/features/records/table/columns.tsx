import { Columns3, Plus, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

import { Grip, useReorder } from "@/components/reorder";
import { Button, buttonVariants } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useSource } from "@/features/records/source";
import { FieldForm, formWidth, mayClose } from "@/features/records/fields/field-form";
import { cn } from "@/lib/utils";
import { FieldIcon, FieldList } from "./field-list";
import type { Shown, TableLayout } from "./layout";

type Columns = {
  kind: string;
  /** The first one is the name, which is always there. */
  columns: Shown[];
  /** How wide one is that somebody adds. */
  widthOf: (name: string) => number;
  arrange: (change: TableLayout) => void;
};

/** Chooses which columns the table has, and their order. */
export function ColumnsButton(props: Columns) {
  const { kind, columns, arrange } = props;
  const { records } = useSource();
  const [isOpen, setOpen] = useState(false);
  const [isAdding, add] = useState(false);
  const [making, make] = useState<string>();
  const start = () => {
    add(false);
    make(undefined);
  };
  const [name, ...rest] = columns;
  const put = (next: Shown[]) => arrange({ columns: [name!, ...next] });
  const { list, held, gripOf } = useReorder(
    rest.map((one) => one.name),
    (id, to) => {
      const from = rest.findIndex((one) => one.name === id);
      put(rest.toSpliced(from, 1).toSpliced(to, 0, rest[from]!));
    },
  );
  return (
    <Popover
      open={isOpen}
      onOpenChange={(open, how) => {
        if (!open && !mayClose(how)) return;
        setOpen(open);
        start();
      }}
    >
      <PopoverTrigger
        aria-label="Columns"
        title="Columns"
        className={buttonVariants({ variant: "tool", size: "icon-sm" })}
      >
        <Columns3 aria-hidden />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label="Columns"
        className={making === undefined ? "w-64" : formWidth}
      >
        {isAdding ? (
          <Added {...{ ...props, making, make }} added={start} />
        ) : (
          <>
            <ul ref={list} aria-label="Shown" className="flex max-h-96 flex-col overflow-y-auto">
              {rest.map((column, at) => {
                const { label, is, of } = records.column({ kind, column: column.name })!;
                return (
                  <li
                    key={column.name}
                    className={cn(
                      "flex min-h-(--ctl-sm) shrink-0 items-center gap-1.5 rounded-md pr-0.5",
                      held === column.name && "bg-(--wash-on)",
                    )}
                  >
                    <Grip name={label} of={gripOf(column.name)} />
                    <FieldIcon {...{ is, of }} />
                    <span className="min-w-0 flex-1 truncate">{label}</span>
                    <Button
                      variant="tool"
                      size="icon-xs"
                      aria-label={`Hide ${label}`}
                      title="Hide"
                      onClick={() => put(rest.toSpliced(at, 1))}
                    >
                      <X aria-hidden />
                    </Button>
                  </li>
                );
              })}
            </ul>
            <div className={cn(rest.length > 0 && "mt-1 border-t border-hair pt-1")}>
              <Button
                variant="tool"
                size="sm"
                className="w-full justify-start px-2"
                onClick={() => add(true)}
              >
                <Plus aria-hidden /> Add a column
              </Button>
            </div>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** Puts one more at the end of the table. */
export function AddColumn(props: Columns) {
  const [isOpen, setOpen] = useState(false);
  const [making, make] = useState<string>();
  const plus = useRef<HTMLButtonElement>(null);
  return (
    <Popover
      open={isOpen}
      onOpenChange={(open, how) => {
        if (!open && !mayClose(how)) return;
        setOpen(open);
        make(undefined);
      }}
    >
      <PopoverTrigger
        ref={plus}
        aria-label="Add a column"
        title="Add a column"
        className="m-auto grid size-(--ctl-xs) place-items-center rounded-md text-icon hover:bg-(--wash-on) hover:text-foreground aria-expanded:bg-(--wash-on)"
      >
        <Plus aria-hidden className="size-3.5" />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label="Add a column"
        className={making === undefined ? "w-60" : formWidth}
      >
        <Added
          {...{ ...props, making, make }}
          added={() => {
            setOpen(false);
            make(undefined);
            // The new column stands at the far end, so the table goes there.
            setTimeout(() => plus.current?.scrollIntoView({ block: "nearest", inline: "end" }));
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/** One of the fields that are there, or a new one, which is a column at once. */
function Added({
  kind,
  columns,
  widthOf,
  arrange,
  added,
  making,
  make,
}: Columns & {
  added: () => void;
  /** What they typed for a new field. Missing until they want one. */
  making: string | undefined;
  make: (name: string | undefined) => void;
}) {
  const { canEdit } = useSource();
  const latest = useRef({ columns, widthOf });
  useLayoutEffect(() => void (latest.current = { columns, widthOf }));
  const add = (name: string) => {
    // A new field is saved for a moment, and the table can be another one by then.
    const { columns, widthOf } = latest.current;
    arrange({ columns: [...columns, { name, width: widthOf(name) }] });
    added();
  };
  if (making !== undefined)
    return <FieldForm {...{ kind }} name={making} done={add} cancel={() => make(undefined)} />;
  return (
    <FieldList
      kind={kind}
      hide={columns.map(({ name }) => name)}
      pick={add}
      onNew={canEdit ? make : undefined}
    />
  );
}

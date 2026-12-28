import { Columns3 } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import { ComboboxList, ComboboxRoot, ComboboxTrigger, type Item } from "@/components/ui/combobox";
import { useSource } from "@/features/records/source";
import { cn } from "@/lib/utils";
import type { Shown, TableLayout } from "./layout";

/** So wide is a column that somebody adds. */
const WIDTH = 180;

/** Chooses which columns the table has. The name is always there. */
export function ColumnsButton({
  kind,
  columns,
  arrange,
}: {
  kind: string;
  columns: Shown[];
  arrange: (change: TableLayout) => void;
}) {
  const { records } = useSource();
  const items = records.cellsOf(kind).flatMap((name) => {
    if (name === columns[0]!.name) return [];
    return [{ value: name, label: records.column({ kind, column: name })!.label }];
  });
  const isShown = ({ value }: Item) => columns.some(({ name }) => name === value);
  return (
    <ComboboxRoot
      multiple
      items={items}
      value={items.filter(isShown)}
      isItemEqualToValue={(a: Item, b: Item) => a.value === b.value}
      autoHighlight
      onValueChange={(next: Item[]) => {
        const stays = ({ name }: Shown, at: number) =>
          !at || next.some(({ value }) => value === name);
        const added = next.filter((one) => !isShown(one));
        arrange({
          columns: [
            ...columns.filter(stays),
            ...added.map(({ value }) => ({ name: value, width: WIDTH })),
          ],
        });
      }}
    >
      <ComboboxTrigger
        aria-label="Columns"
        className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "max-sm:h-11")}
      >
        <Columns3 aria-hidden /> Columns
      </ComboboxTrigger>
      <ComboboxList
        align="end"
        aria-label="Columns"
        search="Find a column"
        footer={
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start max-sm:h-11"
            onClick={() => arrange({ columns: undefined })}
          >
            Reset columns
          </Button>
        }
      />
    </ComboboxRoot>
  );
}

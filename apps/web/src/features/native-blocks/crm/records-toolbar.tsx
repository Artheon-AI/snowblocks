import { Plus, RefreshCw } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { useSource } from "@/features/records/source";
import { ColumnsButton } from "@/features/records/table/columns";
import { FilterButton } from "@/features/records/table/filter";
import { SortButton } from "@/features/records/table/sort";
import type { RecordKind } from "@/lib/place";
import { recordKinds } from "./kinds";
import { More } from "./page-menus";
import { widthOf } from "./tables";

/** The line over the table of a kind: what is in it, how it looks, and what is about all of it. */
export function RecordsToolbar({
  kind,
  filter,
  sort,
  columns,
  arrange,
  isNarrow,
  update,
  add,
  trash,
  children,
}: {
  kind: RecordKind;
  filter: Omit<ComponentProps<typeof FilterButton>, "kind">;
  /** Missing where the rows stand in the right order. */
  update: (() => void) | undefined;
  /** Missing where nobody adds one on this page. */
  add: (() => void) | undefined;
  isNarrow: boolean;
  trash: () => void;
  /** The search. */
  children: ReactNode;
} & Pick<ComponentProps<typeof ColumnsButton>, "columns" | "arrange"> &
  Pick<ComponentProps<typeof SortButton>, "sort">) {
  const { canEdit } = useSource();
  const { one, many } = recordKinds[kind];
  const what = `New ${one.toLowerCase()}`;
  return (
    <div className="flex min-h-[calc(var(--line-h)+4px)] shrink-0 flex-wrap items-center justify-end gap-1 border-b border-hair py-(--space-1-5) pr-3 pl-(--space-2)">
      <div className="mr-auto flex min-w-0 flex-1 items-center gap-1">
        <FilterButton {...{ kind, ...filter }} />
        <SortButton {...{ kind, sort, arrange }} />
      </div>
      {update && (
        <Button
          variant="tool"
          size="sm"
          className="px-2 max-sm:h-11"
          title="Something changed since the rows were put in order"
          // The cell in which they work stays selected.
          data-no-focus
          onMouseDown={(event) => event.preventDefault()}
          onClick={update}
        >
          <RefreshCw aria-hidden /> <span className="@max-3xl/page:sr-only">Update rows</span>
        </Button>
      )}
      {children}
      {!isNarrow && (
        <ColumnsButton {...{ kind, columns, arrange }} widthOf={(name) => widthOf(kind, name)} />
      )}
      {canEdit && <More {...{ trash }} label={`More for ${many.toLowerCase()}`} />}
      {add && (
        <Button
          size="sm"
          className="ml-1 @max-lg/page:w-(--ctl-sm) @max-lg/page:px-0! max-sm:size-11!"
          aria-keyshortcuts="N"
          aria-label={what}
          title={`${what}  N`}
          onClick={add}
        >
          <Plus aria-hidden /> <span className="@max-lg/page:hidden">{what}</span>
        </Button>
      )}
    </div>
  );
}

import type { ReactNode } from "react";

import { Filters } from "@/features/records/table/filter";
import { RecordsToolbar } from "./records-toolbar";
import type { Looking } from "./use-view";

/** What stands over the records of a page: its tools, and the conditions that they fit. */
export function PageBars({
  looking,
  update,
  trash,
  show,
  children,
}: {
  looking: Looking;
  update?: (() => void) | undefined;
  trash: () => void;
  /** Look at them as a board, or as a table. */
  show: (isBoard: boolean) => void;
  /** The search. */
  children: ReactNode;
}) {
  const { kind, filters, chips, isAny, ask, filterButton, choose } = looking;
  return (
    <>
      <RecordsToolbar
        {...looking}
        {...{ update, trash }}
        show={(isBoard) => {
          show(isBoard);
          // The other page has buttons of its own.
          requestAnimationFrame(() =>
            document.querySelector<HTMLElement>("[data-layout][aria-pressed=true]")?.focus(),
          );
        }}
        add={looking.addOne}
        filter={{
          ...{ count: filters.length, isOpen: looking.isChoosing, setOpen: choose },
          ...{ add: looking.addFilter, buttonRef: filterButton },
        }}
      >
        {children}
      </RecordsToolbar>
      <Filters
        {...{ kind, isAny }}
        filters={chips}
        change={looking.changeChips}
        setAny={(next) => ask({ isAny: next })}
        unfinished={looking.unfinished}
        setUnfinished={looking.setUnfinished}
        added={looking.added}
        settle={looking.settle}
        toButton={() => filterButton.current?.focus()}
      />
    </>
  );
}

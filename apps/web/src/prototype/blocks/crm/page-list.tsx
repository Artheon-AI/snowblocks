// PROTOTYPE ONLY. What the CRM adds to its page list at the left: the way to a new list after
// the others.
import { Plus } from "lucide-react";

import { cn } from "@/lib/utils";

import { usePlace } from "../../nav";
import { openWindow } from "./actions";
import { FirstSteps } from "./connect/setup";
import { useCrm } from "./model";

const LINE =
  "flex h-(--row-h) w-full min-w-0 items-center gap-2 rounded-lg px-2 text-left text-sm text-text-2 outline-none hover:bg-(--wash-hover) hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid";

export function AfterPages() {
  const lists = Object.keys(useCrm().lists).length;
  const place = usePlace();
  if (place.kind !== "block") return null;
  return (
    <>
      {lists === 0 && (
        <h3 className="truncate px-2 pt-(--space-4) pb-(--space-1-5) text-xs font-medium text-faint">
          Lists
        </h3>
      )}
      <button
        data-changes
        type="button"
        className={cn(LINE, "text-text-3")}
        onClick={() => openWindow("new-list")}
      >
        <Plus className="size-4 shrink-0 text-icon" />
        New list
      </button>
      <FirstSteps line={LINE} />
    </>
  );
}

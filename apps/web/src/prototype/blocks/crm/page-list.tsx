// PROTOTYPE ONLY. What the CRM adds to its page list at the left: its saved views under a page,
// when the tweak puts them there, and the way to a new list after the others.
import { Lock, Plus } from "lucide-react";

import { cn } from "@/lib/utils";

import { go, usePlace } from "../../nav";
import { useTweak } from "../../tweaks";
import { openWindow } from "./actions";
import { FirstSteps } from "./connect/setup";
import { useCrm, type PageId } from "./model";
import { rememberView, useView } from "./view-state";
import { ViewMore } from "./views";

const LINE =
  "flex h-(--row-h) w-full min-w-0 items-center gap-2 rounded-lg px-2 text-left text-sm text-text-2 outline-none hover:bg-(--wash-hover) hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid";

function Views({ page }: { page: PageId }) {
  const { views, saved } = useView(page);
  return (
    <div className="mb-1 ml-4 flex flex-col gap-px border-l border-hair pl-2">
      {views.map((view) => (
        <div key={view.id} className="group/view relative">
          <button
            type="button"
            aria-current={view.id === saved.id ? "true" : undefined}
            onClick={() => {
              go(`b/crm/${page}`);
              rememberView(page, view.id);
            }}
            className={cn(LINE, "pr-7", view.id === saved.id && "font-medium text-foreground")}
          >
            <span className="truncate">{view.name}</span>
            {view.scope === "mine" && (
              <Lock className="size-3 shrink-0 text-icon" aria-label="Only you see it" />
            )}
          </button>
          <ViewMore view={view} only={views.length < 2} />
        </div>
      ))}
      <button
        type="button"
        onClick={() => openWindow("view", { page })}
        className={cn(LINE, "text-text-3")}
      >
        <Plus className="size-3.5 shrink-0 text-icon" />
        New view
      </button>
    </div>
  );
}

/** Under one page. Only the open page unfolds, so the list stays short. */
export function UnderPage({ page, open }: { page: PageId; open: boolean }) {
  const inList = useTweak("crmViews") === "pages";
  const has = ["companies", "contacts", "deals"].includes(page) || page.startsWith("list-");
  return inList && open && has ? <Views page={page} /> : null;
}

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

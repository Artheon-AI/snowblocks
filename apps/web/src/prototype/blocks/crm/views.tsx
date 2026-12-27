// PROTOTYPE ONLY. Saved views and the line over a table: which view is open, its filters and its
// sorting, and keeping what was changed. The "Saved views" tweak decides where the views stand.
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  Columns3,
  Kanban,
  Lock,
  MoreHorizontal,
  Search,
  Table2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { useTweak } from "../../tweaks";
import { Button } from "../../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu";
import { Input } from "../../ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import { told } from "./actions";
import { FieldList } from "./field-list";
import { Filters } from "./filters";
import {
  addView,
  deleteView,
  saveView,
  type Data,
  type Kind,
  type PageId,
  type View,
} from "./model";
import { fieldAt } from "./schema";
import { useView, type ViewState } from "./view-state";

export const LayoutIcon = ({ layout }: { layout: View["layout"] }) =>
  layout === "board" ? <Kanban /> : <Table2 />;

/** Views everyone has, and those that are only yours. */
const groupsOf = (views: View[]) =>
  [
    { name: null, views: views.filter((view) => view.scope === "everyone") },
    { name: "Only you", views: views.filter((view) => view.scope === "mine") },
  ].filter((group) => group.views.length > 0);

// ---------------------------------------------------------------- picking a view

/** The open view beside the page's title. Its menu has the others. */
export function ViewMenu({ page }: { page: PageId }) {
  const state = useView(page);
  if (state.views.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            aria-label={`View: ${state.saved.name}`}
            className="min-w-0 font-normal"
          />
        }
      >
        <LayoutIcon layout={state.view.layout} />
        <span className="truncate">{state.saved.name}</span>
        <ChevronDown data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-60">
        {groupsOf(state.views).map((group, index) => (
          <DropdownMenuGroup key={group.name ?? ""}>
            {index > 0 && <DropdownMenuSeparator />}
            {group.name && <DropdownMenuLabel>{group.name}</DropdownMenuLabel>}
            {group.views.map((view) => (
              <DropdownMenuItem key={view.id} onClick={() => state.open(view.id)}>
                <LayoutIcon layout={view.layout} />
                <span className="truncate">{view.name}</span>
                {view.id === state.saved.id && <Check className="ml-auto" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        ))}
        <DropdownMenuSeparator />
        <ManageView state={state} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ManageView({ state }: { state: ViewState }) {
  const { saved, view } = state;
  return (
    <DropdownMenuGroup>
      <DropdownMenuItem
        onClick={() => {
          const { id: _id, order: _order, ready: _ready, ...rest } = view;
          state.open(addView({ ...rest, name: `${saved.name}, copy`, scope: "mine" }));
        }}
      >
        Copy this view
      </DropdownMenuItem>
      {!saved.ready && (
        <DropdownMenuItem
          variant="destructive"
          onClick={() => {
            const first = state.views[0];
            const commit = deleteView(saved.id);
            if (first) state.open(first.id);
            told(`${saved.name} is deleted`, commit);
          }}
        >
          Delete this view
        </DropdownMenuItem>
      )}
    </DropdownMenuGroup>
  );
}

/** The views as a row of tabs over the table. */
export function ViewTabs({ page }: { page: PageId }) {
  const state = useView(page);
  return (
    <div className="flex h-(--strip-h) shrink-0 items-stretch gap-4 border-b border-hair px-(--space-4)">
      <div
        role="tablist"
        aria-label="Views"
        className="no-scrollbar flex min-w-0 items-stretch gap-4 overflow-x-auto"
      >
        {state.views.map((view) => {
          const on = view.id === state.saved.id;
          return (
            <button
              key={view.id}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => state.open(view.id)}
              className={cn(
                "relative flex shrink-0 items-center gap-1.5 rounded-sm text-text-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [&_svg]:size-3.5 [&_svg]:text-icon",
                on &&
                  "font-medium text-foreground after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-foreground",
              )}
            >
              {view.layout === "board" ? <Kanban /> : view.scope === "mine" ? <Lock /> : null}
              {view.name}
            </button>
          );
        })}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-xs"
              className="my-auto"
              aria-label="More for this view"
            />
          }
        >
          <MoreHorizontal />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-44">
          <ManageView state={state} />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

// ---------------------------------------------------------------- sorting

function SortMenu({
  data,
  kind,
  listId,
  state,
}: {
  data: Data;
  kind: Kind;
  listId?: string | undefined;
  state: ViewState;
}) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const { sort } = state.view;
  const named = sort.flatMap((entry) => {
    const field = fieldAt(data, kind, entry.field, listId);
    return field ? [{ ...entry, name: field.name }] : [];
  });
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setAdding(false);
      }}
    >
      <PopoverTrigger
        render={
          <Button variant="ghost" size="sm" aria-label="Sort" className="min-w-0 font-normal" />
        }
      >
        <ArrowUpDown data-icon="inline-start" />
        {named[0] ? (
          <span className="truncate @max-lg:hidden">
            {named[0].name}
            {named.length > 1 && ` +${String(named.length - 1)}`}
          </span>
        ) : (
          <span className="@max-lg:hidden">Sort</span>
        )}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 gap-1 p-1">
        {adding || named.length === 0 ? (
          <FieldList
            data={data}
            kind={kind}
            listId={listId}
            hide={sort.map((entry) => entry.field)}
            onPick={(path) => {
              state.change({ sort: [...sort, { field: path, dir: "up" }] });
              setAdding(false);
            }}
          />
        ) : (
          <>
            {named.map((entry) => (
              <div key={entry.field} className="flex items-center gap-1 pl-2">
                <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() =>
                    state.change({
                      sort: sort.map((one) =>
                        one.field === entry.field
                          ? { ...one, dir: one.dir === "up" ? "down" : "up" }
                          : one,
                      ),
                    })
                  }
                >
                  {entry.dir === "up" ? "Up" : "Down"}
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Do not sort by ${entry.name}`}
                  onClick={() =>
                    state.change({ sort: sort.filter((one) => one.field !== entry.field) })
                  }
                >
                  <X />
                </Button>
              </div>
            ))}
            <Button
              variant="ghost"
              size="sm"
              className="justify-start font-normal text-text-2"
              onClick={() => setAdding(true)}
            >
              Sort by another field
            </Button>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}

// ---------------------------------------------------------------- the search of a page

/** Closed it is an icon. `/` and ⌘F open it, see keys.ts. */
function PageSearch({ state, label }: { state: ViewState; label: string }) {
  const [open, setOpen] = useState(state.search !== "");
  const input = useRef<HTMLInputElement>(null);
  const shown = open || state.search !== "";
  useEffect(() => {
    const start = () => {
      setOpen(true);
      requestAnimationFrame(() => input.current?.focus());
    };
    window.addEventListener("crm-search", start);
    return () => window.removeEventListener("crm-search", start);
  }, []);
  if (!shown)
    return (
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Search ${label}`}
        title={`Search ${label}  /`}
        onClick={() => {
          setOpen(true);
          requestAnimationFrame(() => input.current?.focus());
        }}
      >
        <Search />
      </Button>
    );
  return (
    <label className="surface-field flex h-(--ctl-sm) w-52 min-w-0 items-center gap-1.5 rounded-lg px-2">
      <Search className="size-3.5 shrink-0 text-icon" />
      <input
        ref={input}
        value={state.search}
        aria-label={`Search ${label}`}
        placeholder={`Search ${label}`}
        onChange={(event) => state.setSearch(event.target.value)}
        onBlur={() => state.search === "" && setOpen(false)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            state.setSearch("");
            setOpen(false);
          }
          if (event.key === "Enter" || event.key === "ArrowDown") {
            event.preventDefault();
            document.querySelector<HTMLElement>("[data-crm-grid]")?.focus();
          }
        }}
        className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-faint"
      />
      {state.search && (
        <button
          type="button"
          aria-label="Clear the search"
          onClick={() => {
            state.setSearch("");
            input.current?.focus();
          }}
          className="grid size-4 place-items-center rounded-sm text-icon outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-3" />
        </button>
      )}
    </label>
  );
}

// ---------------------------------------------------------------- the line over the table

function SaveChanges({ state }: { state: ViewState }) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const { saved, view } = state;
  const keep = () => {
    const commit = saveView({ ...view, ready: saved.ready ?? false });
    state.discard();
    told(`${saved.name} is saved`, commit);
  };
  const add = () => {
    if (!name.trim()) return;
    const { id: _id, order: _order, ready: _ready, ...rest } = view;
    const id = addView({ ...rest, name: name.trim(), scope: "mine" });
    state.discard();
    state.open(id);
    setNaming(false);
  };
  return (
    <div className="flex shrink-0 items-center gap-1">
      <Button variant="ghost" size="sm" className="font-normal" onClick={state.discard}>
        Discard
      </Button>
      <Popover open={naming} onOpenChange={setNaming}>
        <PopoverTrigger
          render={<Button variant="ghost" size="sm" className="font-normal @max-2xl:hidden" />}
        >
          Save as new view
        </PopoverTrigger>
        <PopoverContent align="end" className="w-60">
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              add();
            }}
          >
            <Input
              autoFocus
              aria-label="Name of the view"
              placeholder="Name"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <Button type="submit">Save</Button>
          </form>
        </PopoverContent>
      </Popover>
      <Button variant="outline" size="sm" onClick={keep}>
        {saved.scope === "mine" ? "Save" : "Save for everyone"}
      </Button>
    </div>
  );
}

export function Toolbar({
  data,
  page,
  kind,
  listId,
  label,
  fresh,
  onFresh,
  children,
}: {
  data: Data;
  page: PageId;
  kind: Kind;
  listId?: string | undefined;
  label: string;
  fresh: string | null;
  onFresh: (id: string | null) => void;
  /** The main action, at the end. */
  children?: ReactNode;
}) {
  const state = useView(page);
  const place = useTweak("crmViews");
  const { view } = state;
  const hidden = view.columns.map((column) => column.field);
  return (
    <>
      {place === "tabs" && <ViewTabs page={page} />}
      <div className="flex min-h-[calc(var(--line-h)+4px)] shrink-0 items-center gap-1 border-b border-hair py-(--space-1-5) pr-3 pl-(--space-2)">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
          <Filters
            data={data}
            kind={kind}
            listId={listId}
            filters={view.filters}
            onChange={(filters) => state.change({ filters })}
            fresh={fresh}
            onFresh={onFresh}
          />
          <SortMenu data={data} kind={kind} listId={listId} state={state} />
        </div>
        {state.dirty && <SaveChanges state={state} />}
        <PageSearch state={state} label={label} />
        <Popover>
          <PopoverTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Fields that show"
                title="Fields that show"
                className="max-sm:hidden"
              />
            }
          >
            <Columns3 />
          </PopoverTrigger>
          <PopoverContent align="end" className="max-h-96 w-64 gap-0 overflow-y-auto p-1">
            {view.columns.slice(1).map((column) => {
              const field = fieldAt(data, kind, column.field, listId);
              return field ? (
                <div
                  key={column.field}
                  className="flex h-(--row-h) items-center gap-2 rounded-md pr-1 pl-2"
                >
                  <span className="min-w-0 flex-1 truncate">{field.name}</span>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Hide ${field.name}`}
                    onClick={() =>
                      state.change({
                        columns: view.columns.filter((one) => one.field !== column.field),
                      })
                    }
                  >
                    <X />
                  </Button>
                </div>
              ) : null;
            })}
            <div className="mt-1 border-t border-hair pt-1">
              <FieldList
                data={data}
                kind={kind}
                listId={listId}
                hide={hidden}
                onPick={(path) => state.change({ columns: [...view.columns, { field: path }] })}
              />
            </div>
          </PopoverContent>
        </Popover>
        {(kind === "deal" || listId) && (
          <div role="group" aria-label="Layout" className="flex rounded-lg bg-(--wash-on) p-0.5">
            {(["board", "table"] as const).map((layout) => (
              <button
                key={layout}
                type="button"
                aria-label={layout === "board" ? "As a board" : "As a table"}
                title={layout === "board" ? "As a board" : "As a table"}
                aria-pressed={view.layout === layout}
                onClick={() => state.change({ layout })}
                className={cn(
                  "grid h-[calc(var(--ctl-sm)-4px)] w-7 place-items-center rounded-md text-icon outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-sm:w-10 [&_svg]:size-3.5",
                  view.layout === layout && "bg-card text-foreground shadow-(--sh-card)",
                )}
              >
                <LayoutIcon layout={layout} />
              </button>
            ))}
          </div>
        )}
        {children}
      </div>
    </>
  );
}

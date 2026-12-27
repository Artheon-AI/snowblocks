// PROTOTYPE ONLY. Saved views and the line over a table: which view is open, its filters, its
// sorting and its groups, the search, and keeping what was changed. The "Saved views" tweak decides
// where the views stand.
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronUp,
  Columns3,
  Group,
  Kanban,
  ListFilter,
  Lock,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  Table2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";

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
import { openWindow, told } from "./actions";
import { FieldForm } from "./field-form";
import { FieldIcon, FieldList, pathsOf } from "./field-list";
import { CardFields } from "./card-fields";
import { lanesOf } from "./grouping";
import { FilterButton, FilterChips } from "./filters";
import {
  addView,
  saveView,
  type Data,
  type Filter,
  type Kind,
  type Match,
  type PageId,
  type View,
} from "./model";
import { useReorder } from "./options-editor";
import { fieldAt } from "./schema";
import { groups, sortWords } from "./values";
import { ViewActions } from "./view-actions";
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
        <span className="contents max-sm:hidden">
          <LayoutIcon layout={state.view.layout} />
        </span>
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
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={() => openWindow("view", { page })}>
            <Plus /> New view
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel className="truncate">{state.saved.name}</DropdownMenuLabel>
        </DropdownMenuGroup>
        <ViewActions view={state.saved} only={state.views.length < 2} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const TAB =
  "relative flex shrink-0 items-center gap-1.5 rounded-sm text-text-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [&_svg]:size-3.5 [&_svg]:text-icon";

/** The views as a row of tabs over the table. The open one has a menu of its own. */
export function ViewTabs({ page }: { page: PageId }) {
  const state = useView(page);
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    strip.current
      ?.querySelector("[data-on]")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [state.saved.id]);
  return (
    <div className="flex h-(--strip-h) shrink-0 items-stretch gap-3 border-b border-hair pr-(--space-3) pl-(--space-4)">
      <nav
        ref={strip}
        aria-label="Views"
        className="no-scrollbar flex min-w-0 items-stretch gap-4 overflow-x-auto"
      >
        {state.views.map((view) => {
          const mark =
            view.scope === "mine" ? (
              <Lock className="size-3!" aria-label="Only you see it" />
            ) : null;
          if (view.id !== state.saved.id)
            return (
              <button
                key={view.id}
                type="button"
                onClick={() => state.open(view.id)}
                className={TAB}
              >
                {view.name}
                {mark}
              </button>
            );
          return (
            <DropdownMenu key={view.id}>
              <DropdownMenuTrigger
                render={
                  <button
                    type="button"
                    data-on=""
                    aria-current="page"
                    className={cn(
                      TAB,
                      "font-medium text-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-foreground",
                    )}
                  />
                }
              >
                {view.name}
                {mark}
                <ChevronDown className="size-3!" />
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-52">
                <ViewActions view={view} only={state.views.length < 2} />
              </DropdownMenuContent>
            </DropdownMenu>
          );
        })}
      </nav>
      <Button
        variant="ghost"
        size="icon-xs"
        className="my-auto"
        aria-label="New view"
        title="New view"
        onClick={() => openWindow("view", { page })}
      >
        <Plus />
      </Button>
    </div>
  );
}

/** The menu of one view in the page list. */
export function ViewMore({ view, only }: { view: View; only: boolean }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            aria-label={`More for ${view.name}`}
            className="absolute top-1/2 right-1 grid size-(--ctl-xs) -translate-y-1/2 place-items-center rounded-md text-icon opacity-0 outline-none group-hover/view:opacity-100 hover:bg-(--wash-on) hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring aria-expanded:opacity-100"
          />
        }
      >
        <MoreHorizontal className="size-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-52">
        <ViewActions view={view} only={only} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ---------------------------------------------------------------- sorting and groups

type Of = { data: Data; kind: Kind; listId?: string | undefined; state: ViewState };

function SortMenu({ data, kind, listId, state }: Of) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const { sort } = state.view;
  const named = sort.flatMap((entry) => {
    const field = fieldAt(data, kind, entry.field, listId);
    return field ? [{ ...entry, of: field }] : [];
  });
  const { list, held, grip } = useReorder(
    sort.map((entry) => entry.field),
    (path, to) => {
      const one = sort.find((entry) => entry.field === path);
      if (one) state.change({ sort: sort.filter((entry) => entry !== one).toSpliced(to, 0, one) });
    },
  );
  const [first] = named;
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
        {first ? (
          first.dir === "up" ? (
            <ArrowUp data-icon="inline-start" />
          ) : (
            <ArrowDown data-icon="inline-start" />
          )
        ) : (
          <ArrowUpDown data-icon="inline-start" />
        )}
        <span className="truncate @max-lg:hidden">
          {first ? first.of.name : "Sort"}
          {named.length > 1 && ` +${String(named.length - 1)}`}
        </span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 gap-1 p-1">
        {adding || named.length === 0 ? (
          <FieldList
            data={data}
            kind={kind}
            listId={listId}
            placeholder="Sort by"
            hide={sort.map((entry) => entry.field)}
            onPick={(path) => {
              const field = fieldAt(data, kind, path, listId);
              // Amounts and dates are read from the top, names from A.
              const down = field && ["money", "value", "number", "rating"].includes(field.type);
              state.change({ sort: [...sort, { field: path, dir: down ? "down" : "up" }] });
              setAdding(false);
            }}
          />
        ) : (
          <>
            <ul ref={list} className="flex flex-col gap-0.5">
              {named.map((entry) => (
                <li
                  key={entry.field}
                  className={cn(
                    "flex min-h-(--ctl-sm) items-center gap-1 rounded-md pr-0.5",
                    held === entry.field && "bg-(--wash-on)",
                  )}
                >
                  {named.length > 1 ? grip(entry.field, entry.of.name) : <span className="w-1" />}
                  <span className="min-w-0 flex-1 truncate">{entry.of.name}</span>
                  <Button
                    variant="ghost"
                    size="xs"
                    className="font-normal text-text-2"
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
                    {sortWords(entry.of)[entry.dir === "up" ? 0 : 1]}
                    {entry.dir === "up" ? <ArrowUp /> : <ArrowDown />}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Do not sort by ${entry.of.name}`}
                    onClick={() =>
                      state.change({ sort: sort.filter((one) => one.field !== entry.field) })
                    }
                  >
                    <X />
                  </Button>
                </li>
              ))}
            </ul>
            <Button
              variant="ghost"
              size="sm"
              className="self-start font-normal text-text-2"
              onClick={() => setAdding(true)}
            >
              <Plus data-icon="inline-start" />
              Then by another field
            </Button>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}

function GroupMenu({ data, kind, listId, state }: Of) {
  const { layout } = state.view;
  const needs = layout === "board";
  const group = state.view.group ?? (needs ? lanesOf(kind, listId) : undefined);
  const field = group ? fieldAt(data, kind, group, listId) : undefined;
  const choices = useMemo(
    () =>
      pathsOf(data, kind, listId).filter(
        ({ path, field: one }) =>
          groups(one) &&
          (!path.includes(".") || path.startsWith("list.") || path === "company.status"),
      ),
    [data, kind, listId],
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="sm" aria-label="Group" className="min-w-0 font-normal" />
        }
      >
        <Group data-icon="inline-start" />
        <span className="truncate @max-lg:hidden">{field ? field.name : "Group"}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-52">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{needs ? "A lane for each" : "Group by"}</DropdownMenuLabel>
          {choices.map(({ path, field: one }) => (
            <DropdownMenuItem key={path} onClick={() => state.change({ group: path })}>
              <FieldIcon field={one} />
              <span className="truncate">{one.name}</span>
              {path === group && <Check className="ml-auto" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        {field && !needs && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={() => state.change({ group: undefined })}>
                <X /> No groups
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ---------------------------------------------------------------- the columns

function ColumnMenu({ data, kind, listId, state }: Of) {
  const { columns } = state.view;
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [making, setMaking] = useState<string | null>(null);
  const rest = columns.slice(1);
  const put = (next: View["columns"]) =>
    state.change({ columns: [...columns.slice(0, 1), ...next] });
  const { list, held, grip } = useReorder(
    rest.map((column) => column.field),
    (path, to) => {
      const one = rest.find((column) => column.field === path);
      if (one) put(rest.filter((column) => column !== one).toSpliced(to, 0, one));
    },
  );
  const start = () => {
    setAdding(false);
    setMaking(null);
  };
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        start();
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Columns"
            title="Columns"
            className="max-sm:hidden"
          />
        }
      >
        <Columns3 />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className={cn(making === null ? "w-64 gap-0 p-1" : "w-72 p-(--space-3)")}
      >
        {making !== null ? (
          <FieldForm
            kind={kind}
            listId={listId}
            name={making}
            onCancel={start}
            onDone={(path) => {
              put([...rest, { field: path }]);
              start();
            }}
          />
        ) : adding ? (
          <FieldList
            data={data}
            kind={kind}
            listId={listId}
            hide={columns.map((column) => column.field)}
            onNew={setMaking}
            onPick={(path) => {
              put([...rest, { field: path }]);
              setAdding(false);
            }}
          />
        ) : (
          <>
            <ul ref={list} className="flex max-h-96 flex-col overflow-y-auto">
              {rest.map((column) => {
                const field = fieldAt(data, kind, column.field, listId);
                return field ? (
                  <li
                    key={column.field}
                    className={cn(
                      "flex min-h-(--ctl-sm) items-center gap-1.5 rounded-md pr-0.5",
                      held === column.field && "bg-(--wash-on)",
                    )}
                  >
                    {grip(column.field, field.name)}
                    <FieldIcon field={field} />
                    <span className="min-w-0 flex-1 truncate">{field.name}</span>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Hide ${field.name}`}
                      title="Hide"
                      onClick={() => put(rest.filter((one) => one !== column))}
                    >
                      <X />
                    </Button>
                  </li>
                ) : null;
              })}
            </ul>
            <div className="mt-1 border-t border-hair pt-1">
              <Button
                variant="ghost"
                size="sm"
                className="w-full justify-start font-normal"
                onClick={() => setAdding(true)}
              >
                <Plus data-icon="inline-start" />
                Add a column
              </Button>
            </div>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}

// ---------------------------------------------------------------- the search of a page

/** What the search found in the table, and the way from one to the next. */
export type Finds = { count: number; at: number; step: (by: number) => void };

/**
 * Closed it is an icon, and ⌘F opens it, see keys.ts. In a table it goes from one cell that fits to
 * the next, or hides every other row. On a board it hides the other cards.
 */
function PageSearch({
  state,
  label,
  finds,
}: {
  state: ViewState;
  label: string;
  finds: Finds | undefined;
}) {
  const [open, setOpen] = useState(state.search !== "");
  const input = useRef<HTMLInputElement>(null);
  const shown = open || state.search !== "";
  const start = () => {
    // At once, so that what is typed right after ⌘F is not lost.
    flushSync(() => setOpen(true));
    input.current?.focus();
    input.current?.select();
  };
  useEffect(() => {
    window.addEventListener("crm-search", start);
    return () => window.removeEventListener("crm-search", start);
  }, []);
  const close = () => {
    state.setSearch("");
    state.setOnly(false);
    setOpen(false);
    document.querySelector<HTMLElement>("[data-crm-grid]")?.focus();
  };
  if (!shown)
    return (
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Search ${label}`}
        title={`Search ${label}  ⌘F`}
        onClick={start}
      >
        <Search />
      </Button>
    );
  return (
    <div
      role="search"
      className="surface-field flex h-(--ctl-sm) w-72 min-w-0 items-center gap-0.5 rounded-lg pr-0.5 pl-2"
    >
      <Search className="mr-1 size-3.5 shrink-0 text-icon" />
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
            close();
          } else if (event.key === "Enter" && finds) {
            event.preventDefault();
            finds.step(event.shiftKey ? -1 : 1);
          } else if (event.key === "ArrowDown" || event.key === "Enter") {
            event.preventDefault();
            document.querySelector<HTMLElement>("[data-crm-grid]")?.focus();
          }
        }}
        className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-faint"
      />
      {state.search && finds && (
        <>
          <span role="status" className="shrink-0 px-1 text-xs text-text-2 tabular-nums">
            {finds.count === 0
              ? "Nothing"
              : `${String(finds.at + 1)} of ${finds.count.toLocaleString("en-GB")}`}
          </span>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Previous"
            title="Previous  ⇧↵"
            disabled={finds.count < 2}
            onClick={() => finds.step(-1)}
          >
            <ChevronUp />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Next"
            title="Next  ↵"
            disabled={finds.count < 2}
            onClick={() => finds.step(1)}
          >
            <ChevronDown />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Show only these rows"
            title="Show only these rows"
            aria-pressed={state.only}
            className="aria-pressed:bg-(--wash-press) aria-pressed:text-foreground"
            onClick={() => state.setOnly(!state.only)}
          >
            <ListFilter />
          </Button>
        </>
      )}
      {state.search && (
        <Button variant="ghost" size="icon-xs" aria-label="Close the search" onClick={close}>
          <X />
        </Button>
      )}
    </div>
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
    setName("");
  };
  return (
    <div
      role="group"
      aria-label="Changes of the view"
      className="ml-auto flex shrink-0 items-center gap-1"
    >
      <Button variant="ghost" size="sm" className="font-normal" onClick={state.discard}>
        Discard
      </Button>
      <Popover open={naming} onOpenChange={setNaming}>
        <PopoverTrigger render={<Button variant="ghost" size="sm" className="font-normal" />}>
          <span className="@max-3xl:hidden">Save as new view</span>
          <span className="@3xl:hidden">Save as</span>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-64">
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
            <Button type="submit" disabled={!name.trim()}>
              Save
            </Button>
          </form>
        </PopoverContent>
      </Popover>
      <Button
        data-changes={saved.scope === "mine" ? undefined : true}
        variant="outline"
        size="sm"
        onClick={keep}
      >
        {saved.scope === "mine" ? (
          "Save"
        ) : (
          <>
            Save<span className="@max-3xl:hidden"> for everyone</span>
          </>
        )}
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
  finds,
  settle,
  ownBoard = false,
  children,
}: {
  data: Data;
  page: PageId;
  kind: Kind;
  listId?: string | undefined;
  label: string;
  fresh: string | null;
  onFresh: (id: string | null) => void;
  finds?: Finds | undefined;
  /** Rows stand where they were before a change. This puts them where they belong now. */
  settle?: (() => void) | undefined;
  /** Its board brings lanes of its own. */
  ownBoard?: boolean;
  /** The main action, at the end. */
  children?: ReactNode;
}) {
  const state = useView(page);
  const place = useTweak("crmViews");
  const { view } = state;
  const of = { data, kind, listId, state };
  const board = view.layout === "board";
  // The board of the pipeline has places for Won and Lost, so it need not say they are left out.
  const hushed =
    board && ownBoard
      ? view.filters.filter((filter) => filter.field === "stage" && filter.op === "not")
      : [];
  const shown = view.filters.filter((filter) => !hushed.includes(filter));
  const filtering = {
    data,
    kind,
    listId,
    filters: shown,
    match: view.match,
    onChange: (filters: Filter[], match?: Match) =>
      state.change({ filters: [...hushed, ...filters], ...(match ? { match } : {}) }),
    fresh,
    onFresh,
  };
  return (
    <>
      {place === "tabs" && <ViewTabs page={page} />}
      <div className="flex min-h-[calc(var(--line-h)+4px)] shrink-0 flex-wrap items-center justify-end gap-1 border-b border-hair py-(--space-1-5) pr-3 pl-(--space-2)">
        <div className="mr-auto flex min-w-0 flex-1 items-center gap-1">
          <FilterButton {...filtering} />
          <SortMenu {...of} />
          {!(board && ownBoard) && <GroupMenu {...of} />}
        </div>
        {settle && (
          <Button
            variant="ghost"
            size="sm"
            className="font-normal"
            title="Something changed since the rows were put in order"
            onClick={settle}
          >
            <RefreshCw data-icon="inline-start" />
            <span className="@max-3xl:hidden">Update rows</span>
          </Button>
        )}
        <PageSearch state={state} label={label} finds={finds} />
        {!board && <ColumnMenu {...of} />}
        {board && ownBoard && <CardFields data={data} state={state} />}
        <div role="group" aria-label="Layout" className="flex rounded-lg bg-(--wash-on) p-0.5">
          {(["table", "board"] as const).map((layout) => (
            <button
              key={layout}
              type="button"
              aria-label={layout === "board" ? "As a board" : "As a table"}
              title={layout === "board" ? "As a board" : "As a table"}
              aria-pressed={view.layout === layout}
              onClick={() => {
                // A list comes with a view of each, so nothing has to be saved.
                const other =
                  listId && !state.dirty
                    ? state.views.find((one) => one.ready && one.layout === layout)
                    : undefined;
                if (view.layout === layout) return;
                if (other) state.open(other.id);
                else state.change({ layout });
              }}
              className={cn(
                "grid h-[calc(var(--ctl-sm)-4px)] w-7 place-items-center rounded-md text-icon outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-sm:w-10 [&_svg]:size-3.5",
                view.layout === layout && "bg-card text-foreground shadow-(--sh-card)",
              )}
            >
              <LayoutIcon layout={layout} />
            </button>
          ))}
        </div>
        {children}
      </div>
      {(shown.length > 0 || state.dirty) && (
        <div className="flex min-h-(--line-h) shrink-0 flex-wrap items-center gap-1 border-b border-hair py-1 pr-3 pl-(--space-3)">
          <FilterChips {...filtering} />
          {state.dirty && <SaveChanges state={state} />}
        </div>
      )}
    </>
  );
}

// PROTOTYPE ONLY. A page of records: its toolbar over a table or a board. Companies, contacts,
// deals and every list are this page with a kind and an id.
import { MoreHorizontal, Plus } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { useDevice } from "../../nav";
import { useHeldState, useProto } from "../../state";
import { Button } from "../../ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "../../ui/dropdown-menu";
import { moveDeals, openWindow, told } from "./actions";
import { AddLine, AddToListLine } from "./add-line";
import { Board, type Lane } from "./board";
import { BulkBar } from "./bulk";
import { changeOf, writable } from "./cells";
import { valueOf, type Row } from "./derive";
import { newFilter } from "./filter-ask";
import { groupRows, lanesOf } from "./grouping";
import { useHeld } from "./hold";
import {
  KIND_NAME,
  kindOnPage,
  setCells,
  useCrm,
  type Data,
  type PageId,
  type Value,
  type View,
} from "./model";
import { PageMore } from "./page-more";
import { rowsFor, rowsOn } from "./query";
import { RecordCard } from "./record-card";
import { RowMenu } from "./row-menu";
import { euroShort, fieldAt, ours } from "./schema";
import { Table } from "./table";
import { setTrail } from "./trail";
import { textOf } from "./values";
import { useView, type ViewState } from "./view-state";
import { Toolbar, type Finds } from "./views";

export type OwnBoard = {
  data: Data;
  state: ViewState;
  rows: Row[];
  ticked: Set<string>;
  setTicked: (ticked: Set<string>) => void;
  label: string;
};

/** The cells that say what is looked for, in the order somebody reads them. */
function useFinds(data: Data, view: View, rows: Row[], search: string) {
  const words = useDeferredValue(search.trim().toLowerCase());
  const [at, setAt] = useState({ words: "", index: 0 });
  const hits = useMemo(() => {
    if (!words) return undefined;
    const all: { key: string; path: string }[] = [];
    const cells = new Map<string, string>();
    for (const row of rows) {
      const here = view.columns.flatMap(({ field: path }) => {
        const field = fieldAt(data, row.rec.kind, path, row.list?.id);
        const value = valueOf(data, row, path);
        // What the cell leaves empty is not found.
        const said = field && value !== "None" ? textOf(data, field, value) : "";
        return said.toLowerCase().includes(words) ? [path] : [];
      });
      if (here.length === 0) continue;
      cells.set(row.key, here.join("|"));
      for (const path of here) all.push({ key: row.key, path });
    }
    return { all, cells };
  }, [data, view.columns, rows, words]);
  if (!hits) return {};
  const index = at.words === words ? Math.min(at.index, Math.max(0, hits.all.length - 1)) : 0;
  const finds: Finds = {
    count: hits.all.length,
    at: index,
    step: (by) =>
      hits.all.length > 0 &&
      setAt({ words, index: (index + by + hits.all.length) % hits.all.length }),
  };
  return { finds, found: { cells: hits.cells, at: hits.all[index] } };
}

export function RecordsPage({
  page,
  board: ownBoard,
  empty,
  actions,
}: {
  page: PageId;
  /** A page with a board of its own, as Deals has. It leaves its order for the record page itself. */
  board?: (props: OwnBoard) => ReactNode;
  /** The whole page while there is nothing on it. */
  empty: ReactNode;
  /** Instead of "New company" and the menu before it. */
  actions?: ReactNode;
}) {
  const data = useCrm();
  const ws = useProto((s) => s.ws);
  const at = useProto((s) => s.at);
  const phone = useDevice() === "phone";
  const kind = kindOnPage(page, data);
  const list = page.startsWith("list-") ? data.lists[page.slice(5)] : undefined;
  const state = useView(page);
  const { view, search } = state;
  const onBoard = view.layout === "board";
  // On a board and on a phone the search hides what does not fit. A table goes from hit to hit.
  const hides = onBoard || phone || state.only ? search : "";
  const fitting = useMemo(() => rowsFor(data, view, hides), [data, view, hides]);
  const sign = JSON.stringify([ws, view.id, view.filters, view.match, view.sort, hides]);
  const order = useHeld(data, page, fitting, sign);
  const rows = onBoard ? fitting : order.rows;
  const { finds, found } = useFinds(data, view, rows, onBoard || phone ? "" : search);
  const [ticked, setTicked] = useHeldState<Set<string>>(`${page}/ticked`, () => new Set());
  const [fresh, setFresh] = useState<string | null>(null);
  const names = KIND_NAME[kind];
  const label = list ? list.name : names.many;
  const lanePath = view.group ?? lanesOf(kind, list?.id);
  const laneField = fieldAt(data, kind, lanePath, list?.id);
  const lanes = useMemo<Lane[]>(() => {
    if (!onBoard || ownBoard || !laneField) return [];
    return groupRows(data, rows, lanePath, laneField, true).map((group) => {
      const sum = group.rows.reduce((all, row) => all + ours(valueOf(data, row, "value")), 0);
      return {
        stage: group.option
          ? {
              id: group.id,
              name: group.name,
              ...(group.option.tone ? { tone: group.option.tone } : {}),
            }
          : { id: group.id, name: group.name },
        rows: group.rows,
        ...(kind === "deal" && sum > 0 ? { sum: euroShort(sum) } : {}),
      };
    });
  }, [data, rows, lanePath, laneField, onBoard, ownBoard, kind]);

  const refs = useMemo(
    () => (lanes.length > 0 ? lanes.flatMap((lane) => lane.rows) : rows).map((row) => row.rec.ref),
    [lanes, rows],
  );
  const title = list?.name ?? `${names.many.charAt(0).toUpperCase()}${names.many.slice(1)}`;
  // Stepping through records says which view they come from, since that is what it counts.
  const from = list?.name ?? state.saved.name;
  useEffect(() => {
    // The record page has its own place, and leaves this order as it was.
    if (at.split("/").length <= 3 && !(ownBoard && onBoard))
      setTrail({ name: from, at: `b/crm/${page}`, refs });
  }, [from, page, refs, at, ownBoard, onBoard]);

  if (rowsOn(data, page).length === 0) return empty;

  const chosen = rows.filter((row) => ticked.has(row.rec.ref));
  /** What the filters ask for is what a new record starts with, so that it stays in sight. */
  const values: Record<string, Value> = {};
  for (const filter of view.filters)
    if (
      filter.op === "is" &&
      Array.isArray(filter.value) &&
      filter.value.length === 1 &&
      !filter.field.includes(".")
    )
      values[filter.field] = filter.value[0];

  /** A card in another lane has another value. */
  const toLane = (moved: Row[], id: string) => {
    if (!laneField) return;
    const refsOf = moved.map((row) => row.rec.ref);
    if (lanePath === "stage") return moveDeals(refsOf, id);
    const value: Value =
      id === "none"
        ? null
        : laneField.type === "check"
          ? id === "yes"
          : laneField.type === "rating"
            ? Number(id)
            : id;
    const can = moved.filter((row) => writable(data, row, lanePath, laneField));
    const [first] = moved;
    if (can.length === 0) {
      toast(
        lanePath === "status" && kind === "person"
          ? `${first?.rec.name ?? "This contact"} has the status of the company`
          : `${laneField.name} is calculated, so a card cannot move there`,
      );
      return;
    }
    const name = lanes.find((lane) => lane.stage.id === id)?.stage.name ?? "";
    const what = can.length === 1 ? (can[0]?.rec.name ?? "") : `${String(can.length)} cards`;
    told(
      `${what} moved to ${name}`,
      setCells(
        `Moved ${what}`,
        can.map((row) => changeOf(data, row, lanePath, value)),
      ),
    );
  };
  const tickOne = (ref: string) => {
    const next = new Set(ticked);
    if (!next.delete(ref)) next.add(ref);
    setTicked(next);
  };

  const rowMenu = (some: Row[]) => (
    <RowMenu
      data={data}
      kind={kind}
      rows={some}
      listId={list?.id}
      clear={() => setTicked(new Set())}
    />
  );

  // For these two views nothing to show is the good news.
  const allGood = state.dirty
    ? undefined
    : {
        "deals-nostep": "Every open deal has a next step.",
        "deals-quiet": "No open deal has gone quiet.",
      }[state.saved.id];
  return (
    <div className="@container relative flex min-h-0 flex-1 flex-col">
      <Toolbar
        data={data}
        page={page}
        kind={kind}
        listId={list?.id}
        label={label}
        fresh={fresh}
        onFresh={setFresh}
        finds={finds}
        settle={!onBoard && order.moved ? order.settle : undefined}
        ownBoard={ownBoard !== undefined}
      >
        {actions ?? (
          <>
            <DropdownMenu>
              <DropdownMenuTrigger
                data-changes
                render={<Button variant="ghost" size="icon-sm" aria-label={`More for ${label}`} />}
              >
                <MoreHorizontal />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <PageMore page={page} />
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              data-changes
              size="sm"
              aria-label={`New ${names.one}`}
              className="ml-1 @max-lg:w-(--ctl-sm) @max-lg:px-0 @max-lg:has-data-[icon=inline-start]:pl-0"
              onClick={() => openWindow(`new-${names.one}`, { values })}
            >
              <Plus data-icon="inline-start" />
              <span className="@max-lg:hidden">New {names.one}</span>
            </Button>
          </>
        )}
      </Toolbar>
      {rows.length === 0 && !onBoard ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-(--space-3) p-6 text-center">
          <p className="text-text-2">
            {hides ? `Nothing matches “${hides}”.` : (allGood ?? `No ${names.many} fit this view.`)}
          </p>
          {(hides || !allGood) && (
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                hides ? (state.setSearch(""), state.setOnly(false)) : state.change({ filters: [] })
              }
            >
              {hides ? "Clear the search" : "Remove the filters"}
            </Button>
          )}
        </div>
      ) : onBoard && ownBoard ? (
        ownBoard({ data, state, rows, ticked, setTicked, label })
      ) : onBoard ? (
        <Board
          id={`${page}/${lanePath}`}
          label={label}
          lanes={lanes}
          card={(row) => (
            <RecordCard row={row} columns={view.columns} group={lanePath} menu={rowMenu([row])} />
          )}
          sorted={view.sort.length > 0}
          order={rows}
          ticked={ticked}
          onTick={(row) => tickOne(row.rec.ref)}
          onMove={(_row, lane, all) => toLane(all, lane)}
          adds={list ? `Add a ${names.one}` : `New ${names.one}`}
          onAdd={(lane) =>
            list
              ? openWindow("add-to-list", {
                  list: list.id,
                  values: lanePath === "list.stage" ? { stage: lane } : {},
                })
              : openWindow(`new-${names.one}`, {
                  values: {
                    ...values,
                    ...(lane === "none" || lanePath.includes(".") ? {} : { [lanePath]: lane }),
                  },
                })
          }
        />
      ) : (
        <Table
          key={page}
          data={data}
          rows={rows}
          kind={kind}
          listId={list?.id}
          label={label}
          columns={view.columns}
          onColumns={(columns) => state.change({ columns })}
          sort={view.sort}
          onSort={(sort) => state.change({ sort })}
          onFilter={(field) => {
            const known = fieldAt(data, kind, field, list?.id);
            if (!known) return;
            const filter = newFilter(known, field);
            setFresh(filter.id);
            state.change({ filters: [...view.filters, filter] });
          }}
          group={view.group}
          onGroup={(group) => state.change({ group })}
          calcs={view.calcs}
          onCalcs={(calcs) => state.change({ calcs })}
          ticked={ticked}
          onTick={setTicked}
          found={found}
          menu={rowMenu}
          after={
            list ? (
              <AddToListLine list={list} />
            ) : kind === "deal" ? undefined : (
              <AddLine kind={kind} values={values} />
            )
          }
        />
      )}
      <BulkBar
        data={data}
        kind={kind}
        rows={chosen}
        all={rows}
        onAll={() => setTicked(new Set(rows.map((row) => row.rec.ref)))}
        columns={view.columns}
        listId={list?.id}
        name={title}
        clear={() => setTicked(new Set())}
      />
    </div>
  );
}

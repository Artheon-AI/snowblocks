// PROTOTYPE ONLY. A page of records: its toolbar over a table or a board. Companies, contacts,
// deals and every list are this page with a kind and an id.
import { Plus, Upload } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { useProto } from "../../state";
import { Button } from "../../ui/button";
import { moveDeals, openWindow, told } from "./actions";
import { Board, type Lane } from "./board";
import { BulkBar } from "./bulk";
import { valueOf, type Row } from "./derive";
import { newFilter } from "./filters";
import {
  KIND_NAME,
  kindOnPage,
  setListValue,
  useCrm,
  type PageId,
  type Stage,
  type Value,
} from "./model";
import { rowsFor, rowsOn } from "./query";
import { euroShort, fieldAt, total } from "./schema";
import { Table } from "./table";
import { setTrail } from "./trail";
import { useView } from "./view-state";
import { Toolbar } from "./views";

export function RecordsPage({
  page,
  card,
  empty,
  actions,
}: {
  page: PageId;
  /** What a card of the board says. */
  card?: (row: Row) => ReactNode;
  /** The whole page while there is nothing on it. */
  empty: ReactNode;
  /** Instead of "New company" and Import. */
  actions?: ReactNode;
}) {
  const data = useCrm();
  const at = useProto((s) => s.at);
  const kind = kindOnPage(page, data);
  const list = page.startsWith("list-") ? data.lists[page.slice(5)] : undefined;
  const state = useView(page);
  const { view, search } = state;
  const rows = useMemo(() => rowsFor(data, view, search), [data, view, search]);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [fresh, setFresh] = useState<string | null>(null);
  const names = KIND_NAME[kind];
  const label = list ? list.name : names.many;

  const refs = useMemo(() => {
    if (view.layout !== "board") return rows.map((row) => row.rec.ref);
    // On a board the next one is under the last one, and what has ended is not on it.
    const stages = list ? list.stages : data.config.all.stages.filter((stage) => !stage.end);
    return stages.flatMap((stage) =>
      rows
        .filter((row) => (row.entry?.stage ?? row.rec.values.stage) === stage.id)
        .map((row) => row.rec.ref),
    );
  }, [rows, view.layout, list, data.config.all.stages]);
  const title = list?.name ?? `${names.many.charAt(0).toUpperCase()}${names.many.slice(1)}`;
  useEffect(() => {
    // The record page has its own place, and leaves this order as it was.
    if (at.split("/").length <= 3) setTrail({ name: title, at: `b/crm/${page}`, refs });
  }, [title, page, refs, at]);

  if (rowsOn(data, page).length === 0) return empty;

  const chosen = rows.filter((row) => ticked.has(row.rec.ref));
  const board = view.layout === "board" && card !== undefined;
  const stages: Stage[] = list ? list.stages : data.config.all.stages;
  const path = list ? "list.stage" : "stage";
  const lanes: Lane[] = stages.map((stage) => {
    const own = rows.filter((row) => valueOf(data, row, path) === stage.id);
    const sum = own.reduce((all, row) => all + total(row.rec.values.value), 0);
    return { stage, rows: own, ...(kind === "deal" && sum > 0 ? { sum: euroShort(sum) } : {}) };
  });
  const values: Record<string, Value> = {};
  for (const filter of view.filters)
    if (
      filter.op === "is" &&
      Array.isArray(filter.value) &&
      filter.value.length === 1 &&
      !filter.field.includes(".")
    )
      values[filter.field] = filter.value[0];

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
      >
        {actions ?? (
          <>
            {kind !== "deal" && (
              <Button
                variant="ghost"
                size="sm"
                className="font-normal max-sm:hidden"
                aria-label="Import"
                onClick={() => openWindow("import", { kind })}
              >
                <Upload data-icon="inline-start" />
                <span className="@max-4xl:hidden">Import</span>
              </Button>
            )}
            <Button
              size="sm"
              aria-label={`New ${names.one}`}
              className="ml-1"
              onClick={() => openWindow(`new-${names.one}`, { values })}
            >
              <Plus data-icon="inline-start" />
              <span className="@max-lg:hidden">New {names.one}</span>
            </Button>
          </>
        )}
      </Toolbar>
      {rows.length === 0 && !board ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-(--space-3) p-6 text-center">
          <p className="text-text-2">
            {search
              ? `Nothing here says “${search}”.`
              : `No ${names.many} fit this view.`}
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => (search ? state.setSearch("") : state.change({ filters: [] }))}
          >
            {search ? "Clear the search" : "Remove the filters"}
          </Button>
        </div>
      ) : board ? (
        <Board
          label={label}
          lanes={lanes}
          card={card}
          onMove={(row, stage) =>
            list
              ? told(
                  `${row.rec.name} moved to ${list.stages.find((entry) => entry.id === stage)?.name ?? stage}`,
                  setListValue(list.id, [row.rec.ref], "stage", stage),
                )
              : moveDeals([row.rec.ref], stage)
          }
          onAdd={list ? undefined : (stage) => openWindow("new-deal", { values: { stage } })}
          onLane={(stage) => state.open(`deals-${stage}`)}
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
            const found = fieldAt(data, kind, field, list?.id);
            if (!found) return;
            const filter = newFilter(found, field);
            setFresh(filter.id);
            state.change({ filters: [...view.filters, filter] });
          }}
          calcs={view.calcs}
          onCalcs={(calcs) => state.change({ calcs })}
          ticked={ticked}
          onTick={setTicked}
        />
      )}
      {!board && (
        <BulkBar
          data={data}
          kind={kind}
          rows={chosen}
          columns={view.columns}
          listId={list?.id}
          name={title}
          clear={() => setTicked(new Set())}
        />
      )}
    </div>
  );
}

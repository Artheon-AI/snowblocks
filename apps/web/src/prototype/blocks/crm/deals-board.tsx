// PROTOTYPE ONLY. The pipeline as a board. Without a sorting, cards stay where somebody put them, new
// ones come first and paused ones last. Won and Lost show this month while they are narrow, and the
// last three months once they are open.
import {
  ChevronsRightLeft,
  ListChecks,
  MoreHorizontal,
  Plus,
  Settings2,
  Table2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { useManages } from "../../nav";
import { Button } from "../../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu";
import { moveDeals, openWindow } from "./actions";
import { Board, type Lane } from "./board";
import { daysSince, monthOf, TODAY } from "./dates";
import { DealCard } from "./deal-card";
import { isPaused, type Row } from "./derive";
import type { Data, Stage, Value } from "./model";
import { rowsFor } from "./query";
import { QuickDeal } from "./quick-deal";
import type { OwnBoard } from "./records-page";
import { euroShort, total } from "./schema";
import { setTrail } from "./trail";

const sumOf = (rows: Row[]) => rows.reduce((all, { rec }) => all + total(rec.values.value), 0);
const closed = (row: Row) => String(row.rec.values.closed ?? "");

const isNew = (rec: Row["rec"]) => daysSince(rec.created) === 0;
const byHand = (rows: Row[]): Row[] =>
  [...rows].sort(
    ({ rec: a }, { rec: b }) =>
      Number(isPaused(a)) - Number(isPaused(b)) ||
      (a.rank ?? -1) - (b.rank ?? -1) ||
      Number(isNew(b)) - Number(isNew(a)) ||
      String(a.values.close ?? "9").localeCompare(String(b.values.close ?? "9")) ||
      a.name.localeCompare(b.name),
  );

/** What a new card has to say to be seen here, such as the owner the view asks for. */
export function valuesFor(filters: OwnBoard["state"]["view"]["filters"]): Record<string, Value> {
  return Object.fromEntries(
    filters.flatMap((filter) =>
      filter.op === "is" &&
      Array.isArray(filter.value) &&
      filter.value.length === 1 &&
      !filter.field.includes(".")
        ? [[filter.field, filter.value[0]] as const]
        : [],
    ),
  );
}

function lanesOf(data: Data, rows: Row[], state: OwnBoard["state"]): Lane[] {
  const { view, search } = state;
  const hand = view.sort.length === 0;
  // The view leaves out what has ended, and these two columns are what has ended.
  const ended = rowsFor(
    data,
    {
      ...view,
      filters: view.filters.filter((filter) => filter.field !== "stage" || filter.op !== "not"),
    },
    search,
  );
  return data.config.all.stages.map((stage): Lane => {
    if (!stage.end) {
      const own = rows.filter((row) => row.rec.values.stage === stage.id);
      const sum = sumOf(own);
      const likely = (sum * (stage.chance ?? 0)) / 100;
      return {
        stage,
        rows: hand ? byHand(own) : own,
        ...(sum > 0 ? { sum: euroShort(sum) } : {}),
        ...(likely > 0 ? { likely: `${euroShort(likely)} expected` } : {}),
      };
    }
    const own = ended
      .filter((row) => row.rec.values.stage === stage.id)
      .sort((a, b) => closed(b).localeCompare(closed(a)));
    const recent = own.filter((row) => daysSince(closed(row)) <= 91);
    const month = own.filter((row) => closed(row).slice(0, 7) === TODAY.slice(0, 7));
    return {
      stage,
      rows: recent,
      sum: euroShort(sumOf(recent)),
      likely: "last 3 months",
      short: month.length
        ? `${String(month.length)} in ${monthOf(TODAY)}\n${euroShort(sumOf(month))}`
        : `None in ${monthOf(TODAY)}`,
      foot: (
        <Button
          variant="ghost"
          size="sm"
          className="w-full font-normal text-text-2"
          onClick={() => state.open(`deals-${stage.id}`)}
        >
          {own.length === 0 ? `None yet` : `All ${String(own.length)} ${stage.name.toLowerCase()}`}
        </Button>
      ),
    };
  });
}

export function DealsBoard({ data, state, rows, ticked, setTicked, label }: OwnBoard) {
  const { view, search } = state;
  const manages = useManages();
  const lanes = useMemo(() => lanesOf(data, rows, state), [data, rows, state]);
  const [adding, setAdding] = useState<string | null>(null);
  const refs = useMemo(
    () => lanes.flatMap((lane) => (lane.stage.end ? [] : lane.rows.map((row) => row.rec.ref))),
    [lanes],
  );
  const { name } = state.saved;
  useEffect(() => setTrail({ name, at: "b/crm/deals", refs }), [name, refs]);
  const own = view.filters.filter((filter) => filter.field !== "stage" || filter.op !== "not");
  const values = valuesFor(own);
  const toggle = (row: Row) => {
    const next = new Set(ticked);
    if (!next.delete(row.rec.ref)) next.add(row.rec.ref);
    setTicked(next);
  };
  const menu = (stage: Stage, fold: () => void) => {
    const lane = lanes.find((one) => one.stage.id === stage.id);
    const theirs = lane?.rows.map((row) => row.rec.ref) ?? [];
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              aria-label={`More for ${stage.name}`}
              className="grid size-(--ctl-xs) place-items-center rounded-md text-icon outline-none hover:bg-(--wash-on) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-(--wash-on)"
            />
          }
        >
          <MoreHorizontal className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuGroup>
            {!stage.end && (
              <DropdownMenuItem data-changes onClick={() => setAdding(stage.id)}>
                <Plus />
                New deal here
              </DropdownMenuItem>
            )}
            {theirs.length > 0 && (
              <DropdownMenuItem onClick={() => setTicked(new Set([...ticked, ...theirs]))}>
                <ListChecks />
                Select all {theirs.length}
              </DropdownMenuItem>
            )}
            {stage.end && (
              <DropdownMenuItem onClick={() => state.open(`deals-${stage.id}`)}>
                <Table2 />
                All as a table
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={fold}>
              <ChevronsRightLeft />
              Collapse
            </DropdownMenuItem>
          </DropdownMenuGroup>
          {manages && <DropdownMenuSeparator />}
          {manages && (
            <DropdownMenuItem onClick={() => openWindow("pipeline", { name: stage.id })}>
              <Settings2 />
              Stages and reasons
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };
  return (
    <>
      {rows.length === 0 && (search !== "" || own.length > 0) && (
        <p
          role="status"
          className="flex shrink-0 items-center gap-2 border-b border-hair px-(--space-4) py-(--space-1-5) text-text-2"
        >
          {search ? `No open deal matches “${search}”.` : "No open deals fit this view."}
          <Button
            variant="ghost"
            size="xs"
            onClick={() =>
              search
                ? state.setSearch("")
                : state.change({ filters: view.filters.filter((filter) => !own.includes(filter)) })
            }
          >
            {search ? "Clear the search" : "Remove the filters"}
          </Button>
        </p>
      )}
      <Board
        id="deals"
        label={label}
        lanes={lanes}
        card={(row) => (
          <DealCard
            row={row}
            fields={view.card}
            ticked={ticked.has(row.rec.ref)}
            ticking={ticked.size > 0}
            onTick={() => toggle(row)}
          />
        )}
        sorted={view.sort.length > 0}
        order={rows}
        ticked={ticked}
        onTick={toggle}
        onMove={(_row, stage, all, order) =>
          moveDeals(
            all.map((row) => row.rec.ref),
            stage,
            view.sort.length > 0 ? undefined : order,
          )
        }
        onAdd={setAdding}
        top={(stage) =>
          adding === stage && (
            <QuickDeal stage={stage} values={values} close={() => setAdding(null)} />
          )
        }
        menu={menu}
      />
    </>
  );
}

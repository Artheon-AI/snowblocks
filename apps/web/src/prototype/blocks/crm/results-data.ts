// PROTOTYPE ONLY. The figures of Results, worked out from the deals and their history.
import { addDays, daysSince, daysTo, TODAY } from "./dates";
import { lostIn } from "./derive";
import { isOpen, recordsOf, stageOf, type Data, type Filter, type Rec, type Stage } from "./model";
import { isMoney, ours, viewsOf } from "./schema";
import { periodDays } from "./values";
import { openViewWith } from "./view-state";

export const PERIOD_CHOICES = [
  { value: "this month", label: "This month" },
  { value: "last month", label: "Last month" },
  { value: "this quarter", label: "This quarter" },
  { value: "this year", label: "This year" },
];

export const worth = (deals: Rec[]): number =>
  deals.reduce((sum, deal) => sum + ours(deal.values.value), 0);
export const monthlyOf = (deals: Rec[]): number =>
  deals.reduce(
    (sum, { values }) =>
      sum +
      (isMoney(values.value)
        ? ours({ ...values.value, once: values.value.monthly, monthly: 0 })
        : 0),
    0,
  );
export const expectedOf = (data: Data, deals: Rec[]): number =>
  deals.reduce(
    (sum, { values }) =>
      sum + (ours(values.value) * (stageOf(data, values.stage)?.chance ?? 0)) / 100,
    0,
  );
export const closedOn = (deal: Rec): string =>
  typeof deal.values.closed === "string" ? deal.values.closed : "";
/** From the day a deal was added to the day it was won, on average. */
export const daysToWin = (deals: Rec[]): number =>
  Math.round(
    deals.reduce((sum, deal) => sum + daysSince(deal.created) - daysSince(closedOn(deal)), 0) /
      Math.max(1, deals.length),
  );
export const winRate = (won: number, lost: number): string | undefined =>
  won + lost > 0 ? `${String(Math.round((won / (won + lost)) * 100))}%` : undefined;

export type Month = { id: string; first: string; last: string; deals: Rec[] };

export type Results = {
  all: Rec[];
  open: Rec[];
  won: Rec[];
  lost: Rec[];
  /** The last twelve months with what was won in each. */
  months: Month[];
  soon: Rec[];
};

export function resultsOf(data: Data, owner: string): Results {
  const all = recordsOf(data, "deal").filter((deal) => !owner || deal.values.owner === owner);
  const ended = (end: "won" | "lost") =>
    all
      .filter((deal) => stageOf(data, deal.values.stage)?.end === end)
      .sort((a, b) => closedOn(b).localeCompare(closedOn(a)));
  const open = all.filter((deal) => isOpen(data, deal));
  const won = ended("won");
  const [year = 2026, month = 1] = TODAY.split("-").map(Number);
  const months = Array.from({ length: 12 }, (_, index): Month => {
    const day = (by: number) =>
      new Date(Date.UTC(year, month - 12 + index + by, 1)).toISOString().slice(0, 10);
    const first = day(0);
    return {
      id: first.slice(0, 7),
      first,
      last: addDays(day(1), -1),
      deals: won.filter((deal) => closedOn(deal).slice(0, 7) === first.slice(0, 7)),
    };
  });
  const soon = open
    .filter(
      ({ values }) =>
        typeof values.close === "string" && daysTo(values.close) <= 45 && !values.pausedUntil,
    )
    .sort((a, b) => String(a.values.close).localeCompare(String(b.values.close)));
  return { all, open, won, lost: ended("lost"), months, soon };
}

export function during(deals: Rec[], period: string): Rec[] {
  const [first, last] = periodDays(period);
  return deals.filter((deal) => closedOn(deal) >= first && closedOn(deal) <= last);
}

/** For each stage how many of the deals that ended got there, and which of them were lost there. */
export function lossesOf(
  data: Data,
  won: Rec[],
  lost: Rec[],
): { stage: Stage; reached: number; lost: Rec[] }[] {
  const stages = data.config.all.stages.filter((stage) => !stage.end);
  const at = new Map(
    lost.map((deal) => [
      deal.ref,
      stages.findIndex((stage) => stage.id === lostIn(data, deal.ref)),
    ]),
  );
  return stages.map((stage, index) => ({
    stage,
    reached: won.length + lost.filter((deal) => (at.get(deal.ref) ?? -1) >= index).length,
    lost: lost.filter((deal) => at.get(deal.ref) === index),
  }));
}

// ---------------------------------------------------------------- the deals behind a number

export const where = (field: string, op: Filter["op"], value: Filter["value"] = null): Filter => ({
  id: `results-${field}-${op}`,
  field,
  op,
  value,
});

/** Open a view of the deals with these conditions beside its own. */
export function openDealsBehind(
  data: Data,
  view: "open" | "won" | "lost" | "ended",
  filters: Filter[],
  extra: string[] = [],
): void {
  const [pipeline, one] = ["pipeline", view].map((id) =>
    viewsOf(data, "deals").find((entry) => entry.id === `deals-${id}`),
  );
  const found = view === "ended" ? pipeline : one;
  if (!found) return;
  const ended = view === "ended";
  const own = ended ? [where("stage", "is", ["won", "lost"])] : found.filters;
  const [name, ...rest] = ended
    ? ["name", "stage", "value", "closed", "company", "owner"].map((field) => ({ field }))
    : found.columns;
  const columns = [
    ...extra
      .filter((field) => !rest.some((column) => column.field === field))
      .map((field) => ({ field })),
    ...rest,
  ];
  openViewWith(found, {
    layout: "table",
    filters: [...own, ...filters],
    columns: name ? [name, ...columns] : columns,
    ...(ended ? { sorts: [{ field: "closed", dir: "desc" as const }] } : {}),
    ...(extra.includes("weighted") ? { calcs: { ...found.calcs, weighted: "sum" as const } } : {}),
  });
}

// PROTOTYPE ONLY. The page Results: what is open, what was won, and where deals get lost. One
// fixed page, worked out from the deals.
import { ChartColumn } from "lucide-react";
import { useMemo, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { go, openRecord } from "../../nav";
import { daysTo, dayLabel, TODAY } from "./dates";
import { Nothing } from "./empty";
import { Dot, RecordMark } from "./marks";
import { isOpen, recordIn, recordsOf, stageOf, useCrm } from "./model";
import { euro, isMoney, total } from "./schema";
import { rememberView } from "./view-state";

function Figure({
  name,
  value,
  note,
  onClick,
}: {
  name: string;
  value: string;
  note: string;
  onClick?: () => void;
}) {
  const inside = (
    <>
      <span className="text-text-2">{name}</span>
      <span className="type-title text-xl tabular-nums">{value}</span>
      <span className="text-xs text-text-3 tabular-nums">{note}</span>
    </>
  );
  const look = "flex flex-col gap-1 px-(--space-4) py-(--space-3-5) text-left";
  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        look,
        "outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
      )}
    >
      {inside}
    </button>
  ) : (
    <div className={look}>{inside}</div>
  );
}

function Part({ title, aside, children }: { title: string; aside?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col">
      <h2 className="flex items-baseline gap-2 pb-(--space-2) font-semibold">
        {title}
        {aside && <span className="text-xs font-normal text-text-3 tabular-nums">{aside}</span>}
      </h2>
      {children}
    </section>
  );
}

function Bar({ share, className }: { share: number; className?: string }) {
  return (
    <span className="relative h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-(--wash-on)">
      <span
        className={cn("absolute inset-y-0 left-0 rounded-full bg-foreground/65", className)}
        style={{ width: `${String(Math.max(share * 100, share > 0 ? 2 : 0))}%` }}
      />
    </span>
  );
}

const show = (view: string) => {
  go("b/crm/deals");
  rememberView("deals", `deals-${view}`);
};

export function Results() {
  const data = useCrm();
  const all = useMemo(() => {
    const deals = recordsOf(data, "deal");
    const open = deals.filter((deal) => isOpen(data, deal));
    const won = deals.filter((deal) => stageOf(data, deal.values.stage)?.end === "won");
    const lost = deals.filter((deal) => stageOf(data, deal.values.stage)?.end === "lost");
    const month = won.filter(
      (deal) => String(deal.values.closed ?? "").slice(0, 7) === TODAY.slice(0, 7),
    );
    const sum = (list: typeof deals) =>
      list.reduce((value, deal) => value + total(deal.values.value), 0);
    const monthly = month.reduce(
      (value, deal) => value + (isMoney(deal.values.value) ? deal.values.value.monthly : 0),
      0,
    );
    const expected = open.reduce(
      (value, deal) =>
        value + (total(deal.values.value) * (stageOf(data, deal.values.stage)?.chance ?? 0)) / 100,
      0,
    );
    const reasons = data.config.all.lostReasons
      .map((reason) => ({
        name: reason.name,
        count: lost.filter((deal) => deal.values.lostReason === reason.id).length,
      }))
      .filter((reason) => reason.count > 0)
      .sort((a, b) => b.count - a.count);
    // The stage a deal stood in when it was lost, from its history.
    const from = data.config.all.stages
      .filter((stage) => !stage.end)
      .map((stage) => ({
        stage,
        count: lost.filter((deal) =>
          Object.values(data.history).some(
            (entry) =>
              entry.ref === deal.ref &&
              entry.field === "stage" &&
              entry.to === deal.values.stage &&
              entry.from === stage.id,
          ),
        ).length,
      }));
    return { deals, open, won, lost, month, sum, monthly, expected, reasons, from };
  }, [data]);
  if (all.deals.length === 0)
    return (
      <Nothing
        icon={<ChartColumn />}
        title="No results yet"
        text="They work themselves out from your deals."
      />
    );
  const { open, won, lost, month, sum, monthly, expected, reasons, from } = all;
  const stages = data.config.all.stages.filter((stage) => !stage.end);
  const most = Math.max(
    1,
    ...stages.map((stage) => sum(open.filter((deal) => deal.values.stage === stage.id))),
  );
  const soon = open
    .filter(
      (deal) =>
        typeof deal.values.close === "string" &&
        daysTo(deal.values.close) <= 45 &&
        !deal.values.pausedUntil,
    )
    .sort((a, b) => String(a.values.close).localeCompare(String(b.values.close)))
    .slice(0, 6);
  return (
    <div className="@container min-h-0 flex-1 overflow-y-auto">
      <div className="grid grid-cols-2 border-b border-hair *:border-hair @2xl:grid-cols-3 @2xl:*:not-nth-[3n]:border-r @4xl:grid-cols-5 @4xl:*:not-last:border-r @max-4xl:*:border-b">
        <Figure
          name="Open"
          value={euro(sum(open))}
          note={`${String(open.length)} deals`}
          onClick={() => show("open")}
        />
        <Figure name="Expected" value={euro(expected)} note="By the chance of each stage" />
        <Figure
          name="Won this month"
          value={euro(sum(month))}
          note={`${String(month.length)} deals`}
          onClick={() => show("won")}
        />
        <Figure
          name="New monthly income"
          value={euro(monthly)}
          note="From what was won this month"
        />
        <Figure
          name="Win rate"
          value={
            won.length + lost.length > 0
              ? `${String(Math.round((won.length / (won.length + lost.length)) * 100))}%`
              : "None yet"
          }
          note={`${String(won.length)} won, ${String(lost.length)} lost`}
        />
      </div>
      <div className="grid gap-x-(--space-10) gap-y-(--space-8) p-(--space-4) @3xl:grid-cols-2">
        <Part title="Open deals by stage">
          <ul className="border-t border-hair">
            {stages.map((stage) => {
              const own = open.filter((deal) => deal.values.stage === stage.id);
              return (
                <li
                  key={stage.id}
                  className="flex h-(--line-h) items-center gap-3 border-b border-hair"
                >
                  <span className="flex w-28 shrink-0 items-center gap-1.5">
                    <Dot tone={stage.tone} />
                    {stage.name}
                  </span>
                  <Bar share={sum(own) / most} />
                  <span className="w-6 shrink-0 text-right text-text-3 tabular-nums">
                    {own.length}
                  </span>
                  <span className="w-20 shrink-0 text-right tabular-nums">{euro(sum(own))}</span>
                </li>
              );
            })}
          </ul>
        </Part>
        <Part title="Closing soon" aside="Next 45 days">
          <ul className="border-t border-hair">
            {soon.map((deal) => {
              const company = recordIn(data, String(deal.values.company ?? ""));
              return (
                <li key={deal.ref} className="border-b border-hair">
                  <button
                    type="button"
                    onClick={() => openRecord(deal.ref)}
                    className="flex h-[calc(var(--line-h)-1px)] w-full items-center gap-2 text-left outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                  >
                    {company && <RecordMark rec={company} />}
                    <span className="min-w-0 flex-1 truncate">{deal.name}</span>
                    <span className="shrink-0 text-text-2 tabular-nums">
                      {dayLabel(String(deal.values.close))}
                    </span>
                    <span className="w-20 shrink-0 text-right tabular-nums">
                      {euro(total(deal.values.value))}
                    </span>
                  </button>
                </li>
              );
            })}
            {soon.length === 0 && (
              <li className="py-(--space-3) text-text-2">Nothing in the next 45 days.</li>
            )}
          </ul>
        </Part>
        <Part title="Where deals get lost" aside={`${String(lost.length)} lost`}>
          <ul className="border-t border-hair">
            {from.map(({ stage, count }) => (
              <li
                key={stage.id}
                className="flex h-(--line-h) items-center gap-3 border-b border-hair"
              >
                <span className="flex w-28 shrink-0 items-center gap-1.5">
                  <Dot tone={stage.tone} />
                  {stage.name}
                </span>
                <Bar share={lost.length ? count / lost.length : 0} className="bg-mark-red" />
                <span className="w-6 shrink-0 text-right tabular-nums">{count}</span>
              </li>
            ))}
          </ul>
        </Part>
        <Part title="Why they were lost">
          <ul className="border-t border-hair">
            {reasons.map((reason) => (
              <li
                key={reason.name}
                className="flex h-(--line-h) items-center gap-3 border-b border-hair"
              >
                <span className="w-40 shrink-0 truncate">{reason.name}</span>
                <Bar share={reason.count / Math.max(1, lost.length)} className="bg-mark-red" />
                <span className="w-6 shrink-0 text-right tabular-nums">{reason.count}</span>
              </li>
            ))}
            {reasons.length === 0 && (
              <li className="py-(--space-3) text-text-2">Nothing was lost yet.</li>
            )}
          </ul>
        </Part>
      </div>
    </div>
  );
}

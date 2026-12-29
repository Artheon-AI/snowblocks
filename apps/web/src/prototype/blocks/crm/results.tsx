// PROTOTYPE ONLY. The page Results answers one question, how are we doing: what is open now, what
// was won month by month, and why and where the rest got lost. It is one fixed page. Every number
// opens the deals behind it.
import { ChartColumn, Plus } from "lucide-react";
import { useMemo, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { go, inNewTab, openRecord } from "../../nav";
import { useHeldState } from "../../state";
import { Pick as Select, Segmented } from "../../pages/settings-parts";
import { Button } from "../../ui/button";
import { openWindow } from "./actions";
import { addDays, dayLabel, fullDate, monthOf, TODAY } from "./dates";
import { Nothing } from "./empty";
import { Dot, firstName, MemberMark, RecordMark } from "./marks";
import { recordIn, useCrm, type Data, type Filter, type Rec } from "./model";
import { memberChoices } from "./pickers";
import {
  daysToWin,
  during,
  expectedOf,
  lossesOf,
  monthlyOf,
  openDealsBehind,
  PERIOD_CHOICES,
  resultsOf,
  where,
  winRate,
  worth,
  type Month,
} from "./results-data";
import { euro, euroShort, price } from "./schema";
import { isLate } from "./values";

const deals = (count: number) => `${String(count)} ${count === 1 ? "deal" : "deals"}`;
const FOCUS =
  "outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

type Open = (
  view: Parameters<typeof openDealsBehind>[1],
  filters?: Filter[],
  extra?: string[],
) => void;

function Figures({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-hair bg-(--line) bg-clip-padding *:last:odd:col-span-2 @2xl:auto-cols-fr @2xl:grid-flow-col @2xl:grid-cols-none *:last:odd:@2xl:col-span-1">
      {children}
    </div>
  );
}

function Figure({
  name,
  value,
  note,
  onClick,
}: {
  name: string;
  value: string | undefined;
  note: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-w-0 flex-col items-start gap-0.5 bg-panel px-(--space-4) py-(--space-3) text-left outline-none hover:bg-(--card-hover) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <span className="text-text-2">{name}</span>
      <span className="type-title max-w-full truncate text-2xl tabular-nums">
        {value ?? <span className="text-text-3">None yet</span>}
      </span>
      <span className="text-xs text-pretty text-text-3 tabular-nums">{note}</span>
    </button>
  );
}

function Part({
  title,
  aside,
  children,
  className,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section aria-label={title} className={cn("flex min-w-0 flex-col", className)}>
      <h2 className="flex items-baseline gap-2 pb-(--space-2) font-semibold">
        {title}
        {aside && <span className="text-xs font-normal text-text-3 tabular-nums">{aside}</span>}
      </h2>
      {children}
    </section>
  );
}

const Quiet = ({ children }: { children: ReactNode }) => (
  <p className="border-t border-hair py-(--space-3) text-text-2">{children}</p>
);

// ---------------------------------------------------------------- won month by month

function Months({ months, open }: { months: Month[]; open: Open }) {
  const most = Math.max(1, ...months.map((month) => worth(month.deals)));
  return (
    <ol className="flex min-h-52 flex-1 items-stretch border-b border-hair-3">
      {months.map((month, index) => {
        const sum = worth(month.deals);
        const now = index === months.length - 1;
        const name = monthOf(month.first);
        return (
          <li key={month.id} className={cn("flex min-w-0 flex-1", index < 6 && "@max-md:hidden")}>
            <button
              type="button"
              disabled={sum === 0}
              aria-label={`${name} ${month.first.slice(0, 4)}: ${sum ? `${euro(sum)}, ${deals(month.deals.length)}` : "nothing won"}`}
              title={`${name} ${month.first.slice(0, 4)}: ${sum ? `${euro(sum)}, ${deals(month.deals.length)}` : "nothing won"}`}
              onClick={() =>
                open("won", [
                  where("closed", "after", addDays(month.first, -1)),
                  where("closed", "before", addDays(month.last, 1)),
                ])
              }
              className={cn(
                "group/month flex min-w-0 flex-1 flex-col items-stretch justify-end rounded-t-md outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset enabled:hover:bg-(--wash-hover)",
              )}
            >
              <span
                className={cn(
                  "truncate text-center text-xs tabular-nums",
                  now ? "font-medium text-foreground" : "text-text-2",
                )}
              >
                {sum > 0 &&
                  euroShort(sum)
                    .replace(/^(\D*)(\d+),(\d)\d\d$/, "$1$2.$3k")
                    .replace(".0k", "k")}
              </span>
              <span
                aria-hidden
                style={{ height: `${String((sum / most) * 100)}%` }}
                className={cn(
                  "mx-auto mt-1 w-[62%] max-w-10 min-w-3 shrink rounded-t-sm",
                  now
                    ? "bg-mark-green"
                    : "bg-foreground/25 group-enabled/month:group-hover/month:bg-foreground/40",
                )}
              />
              <span
                className={cn(
                  "-mb-6 h-6 pt-1.5 text-center text-xs",
                  now ? "font-medium text-foreground" : "text-text-3",
                )}
              >
                {name.slice(0, 3)}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

// ---------------------------------------------------------------- open by stage

function Stages({ data, list, open }: { data: Data; list: Rec[]; open: Open }) {
  const stages = data.config.all.stages
    .filter((stage) => !stage.end)
    .map((stage) => ({ stage, own: list.filter((deal) => deal.values.stage === stage.id) }));
  const most = Math.max(1, ...stages.map(({ own }) => worth(own)));
  return (
    <ul className="border-t border-hair">
      {stages.map(({ stage, own }) => {
        const sum = worth(own);
        return (
          <li key={stage.id} className="border-b border-hair">
            <button
              type="button"
              title={`${euro(sum)} open, ${euro(expectedOf(data, own))} expected at ${String(stage.chance ?? 0)}%`}
              onClick={() => open("open", [where("stage", "is", [stage.id])], ["weighted"])}
              className={cn(
                "flex min-h-(--line-h) w-full items-center gap-(--space-3) py-1 text-left",
                FOCUS,
              )}
            >
              <span className="flex w-28 shrink-0 items-center gap-1.5">
                <Dot tone={stage.tone} />
                <span className="truncate">{stage.name}</span>
              </span>
              <span className="relative h-3 min-w-0 flex-1" aria-hidden>
                <span
                  className="absolute inset-y-0 left-0 overflow-hidden rounded-xs bg-foreground/15"
                  style={{ width: `${String((sum / most) * 100)}%` }}
                >
                  <span
                    className="absolute inset-y-0 left-0 bg-foreground/65"
                    style={{ width: `${String(stage.chance ?? 0)}%` }}
                  />
                </span>
              </span>
              <span className="w-5 shrink-0 text-right text-text-3 tabular-nums">
                {own.length || ""}
              </span>
              <span className={cn("w-18 shrink-0 text-right tabular-nums", !sum && "text-text-3")}>
                {sum ? euro(sum) : "–"}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------- where and why

/** One mark for each deal while they can be counted, and a bar once they cannot. */
function Marks({ count, tone }: { count: number; tone: "plain" | "lost" | "won" }) {
  const look =
    tone === "lost" ? "bg-mark-red" : tone === "won" ? "bg-mark-green" : "bg-foreground/20";
  return Array.from({ length: count }, (_, index) => (
    <span key={`${tone}-${String(index)}`} className={cn("size-3 rounded-xs", look)} />
  ));
}

function Where({ data, won, lost, open }: { data: Data; won: Rec[]; lost: Rec[]; open: Open }) {
  const all = won.length + lost.length;
  const many = all > 24;
  const row = (
    name: ReactNode,
    reached: number,
    gone: number,
    said: string,
    onClick: (() => void) | undefined,
    tone: "plain" | "won" = "plain",
  ) => (
    <button
      type="button"
      disabled={!onClick}
      onClick={onClick}
      className={cn(
        "flex min-h-(--line-h) w-full items-center gap-(--space-3) py-1 text-left",
        FOCUS,
        "disabled:hover:bg-transparent",
      )}
    >
      <span className="flex w-28 shrink-0 items-center gap-1.5">{name}</span>
      <span aria-hidden className="flex min-w-0 flex-1 flex-wrap gap-[3px]">
        {many ? (
          <span
            className="flex h-3 overflow-hidden rounded-xs"
            style={{ width: `${String((reached / all) * 100)}%` }}
          >
            <span className={cn("flex-1", tone === "won" ? "bg-mark-green" : "bg-foreground/20")} />
            <span
              className="bg-mark-red"
              style={{ width: `${String((gone / Math.max(1, reached)) * 100)}%` }}
            />
          </span>
        ) : (
          <>
            <Marks count={reached - gone} tone={tone} />
            <Marks count={gone} tone="lost" />
          </>
        )}
      </span>
      <span className={cn("shrink-0 text-right tabular-nums", !gone && "text-text-3")}>{said}</span>
    </button>
  );
  return (
    <ul className="border-t border-hair *:border-b *:border-hair">
      {lossesOf(data, won, lost).map(({ stage, reached, lost: gone }) => (
        <li key={stage.id}>
          {row(
            <>
              <Dot tone={stage.tone} />
              <span className="truncate">{stage.name}</span>
            </>,
            reached,
            gone.length,
            gone.length ? `${String(gone.length)} of ${String(reached)} lost` : "None lost",
            gone.length ? () => open("lost", [where("lostIn", "is", [stage.id])]) : undefined,
          )}
        </li>
      ))}
      <li>
        {row(
          <>
            <Dot tone="green" />
            Won
          </>,
          won.length,
          0,
          String(won.length),
          won.length ? () => open("won") : undefined,
          "won",
        )}
      </li>
    </ul>
  );
}

/** With a few of them, who it was says more than any bar. */
function Why({ data, lost, open }: { data: Data; lost: Rec[]; open: Open }) {
  const known = data.config.all.lostReasons.map((reason) => ({
    id: reason.id,
    name: reason.name,
    own: lost.filter((deal) => deal.values.lostReason === reason.id),
  }));
  const rest = lost.filter((deal) => !known.some((reason) => reason.own.includes(deal)));
  const rows = [...known, { id: "", name: "No reason given", own: rest }]
    .filter(({ own }) => own.length > 0)
    .sort((a, b) => b.own.length - a.own.length || worth(b.own) - worth(a.own));
  return (
    <ul className="border-t border-hair">
      {rows.map(({ id, name, own }) => (
        <li key={id} className="border-b border-hair">
          <button
            type="button"
            onClick={() =>
              open("lost", [id ? where("lostReason", "is", [id]) : where("lostReason", "empty")])
            }
            className={cn(
              "flex w-full items-start gap-(--space-3) py-(--space-2) text-left",
              FOCUS,
            )}
          >
            <span className="w-5 shrink-0 font-medium tabular-nums">{own.length}</span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium">{name}</span>
              <span className="line-clamp-2 text-pretty text-text-2">
                {own
                  .slice(0, 6)
                  .map(
                    (deal) => recordIn(data, String(deal.values.company ?? ""))?.name ?? deal.name,
                  )
                  .join(", ")}
                {own.length > 6 && ` and ${String(own.length - 6)} more`}
              </span>
            </span>
            <span className="shrink-0 tabular-nums">{euro(worth(own))}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------- by owner, and what is next

function Owners({
  data,
  open: list,
  won,
  lost,
  show,
}: {
  data: Data;
  open: Rec[];
  won: Rec[];
  lost: Rec[];
  show: Open;
}) {
  const of = (all: Rec[], id: string) => all.filter((deal) => (deal.values.owner ?? "") === id);
  const rows = [...memberChoices().map((one) => one.id), ""]
    .map((id) => ({ id, open: of(list, id), won: of(won, id), lost: of(lost, id) }))
    .filter((row) => row.open.length + row.won.length + row.lost.length > 0)
    .sort((a, b) => worth(b.won) - worth(a.won) || worth(b.open) - worth(a.open));
  const cell = (label: string, text: string | undefined, onClick: () => void, extra = "") => (
    <td className={cn("p-0 text-right tabular-nums", extra)}>
      {text ? (
        <button
          type="button"
          aria-label={`${label}: ${text}`}
          onClick={onClick}
          className={cn("h-(--line-h) w-full rounded-sm pl-2 text-right", FOCUS)}
        >
          {text}
        </button>
      ) : (
        <span className="text-text-3">–</span>
      )}
    </td>
  );
  const head = "h-7 pl-2 text-right text-xs font-normal text-text-3";
  return (
    <table className="w-full border-t border-hair">
      <thead>
        <tr className="border-b border-hair">
          <th scope="col" className={cn(head, "pl-0 text-left")}>
            <span className="sr-only">Owner</span>
          </th>
          <th scope="col" className={head}>
            Open
          </th>
          <th scope="col" className={cn(head, "@max-lg:hidden")}>
            Expected
          </th>
          <th scope="col" className={head}>
            Won
          </th>
          <th scope="col" className={head}>
            Win rate
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const name = row.id ? firstName(row.id) : "Nobody";
          const mine = row.id ? where("owner", "is", [row.id]) : where("owner", "empty");
          const sum = (all: Rec[]) => (all.length ? euro(worth(all)) : undefined);
          return (
            <tr key={row.id} className="border-b border-hair">
              <th scope="row" className="h-(--line-h) font-normal">
                <span className="flex items-center gap-2">
                  {row.id && <MemberMark id={row.id} />}
                  {name}
                </span>
              </th>
              {cell(`Open, ${name}`, sum(row.open), () => show("open", [mine]))}
              {cell(
                `Expected, ${name}`,
                row.open.length ? euro(expectedOf(data, row.open)) : undefined,
                () => show("open", [mine], ["weighted"]),
                "@max-lg:hidden",
              )}
              {cell(`Won, ${name}`, sum(row.won), () => show("won", [mine]))}
              {cell(`Win rate, ${name}`, winRate(row.won.length, row.lost.length), () =>
                show("ended", [mine]),
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Lines({ data, list, day }: { data: Data; list: Rec[]; day: "close" | "closed" }) {
  return (
    <ul className="border-t border-hair">
      {list.map((deal) => {
        const company = recordIn(data, String(deal.values.company ?? ""));
        const on = String(deal.values[day] ?? "");
        return (
          <li key={deal.ref} className="border-b border-hair">
            <button
              type="button"
              onClick={(event) => openRecord(deal.ref, { newTab: inNewTab(event) })}
              className={cn("flex min-h-(--line-h) w-full items-center gap-2 text-left", FOCUS)}
            >
              <RecordMark rec={company ?? deal} />
              <span className="min-w-0 flex-1 truncate">{deal.name}</span>
              <span
                title={fullDate(on)}
                className={cn(
                  "shrink-0 tabular-nums",
                  day === "close" && isLate(on) ? "text-destructive" : "text-text-2",
                )}
              >
                {dayLabel(on)}
              </span>
              <span className="w-18 shrink-0 text-right tabular-nums">
                {price(deal.values.value)}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------- the page

export function Results() {
  const data = useCrm();
  const [owner, setOwner] = useHeldState("results/owner", "");
  const [period, setPeriod] = useHeldState("results/period", "this quarter");
  const all = useMemo(() => resultsOf(data, owner), [data, owner]);
  const any = useMemo(() => resultsOf(data, "").all.length > 0, [data]);
  if (!any)
    return (
      <Nothing
        icon={<ChartColumn />}
        title="No results yet"
        text="They are counted from your deals."
      >
        <Button data-changes onClick={() => openWindow("new-deal")}>
          <Plus data-icon="inline-start" />
          New deal
        </Button>
      </Nothing>
    );
  const { open, months, soon } = all;
  const own = owner ? [where("owner", "is", [owner])] : [];
  const show: Open = (view, filters = [], extra) => {
    go("b/crm/deals");
    openDealsBehind(
      data,
      view,
      [...own.filter((one) => !filters.some((two) => two.field === one.field)), ...filters],
      extra,
    );
  };
  const inPeriod = [where("closed", "during", period)];
  const showPeriod: Open = (view, filters = [], extra) =>
    show(view, view === "open" ? filters : [...inPeriod, ...filters], extra);
  const won = during(all.won, period);
  const lost = during(all.lost, period);
  const [before, now] = months.slice(-2);
  const said = (month: Month | undefined) =>
    month && month.deals.length ? euro(worth(month.deals)) : "nothing";
  // One or two bars say less than the deals themselves.
  const fewMonths = months.filter((month) => month.deals.length > 0).length < 3;
  const ended = all.won.length + all.lost.length;
  const people = memberChoices().filter((one) => recordsHave(resultsOf(data, "").all, one.id));
  return (
    <div data-keep="results" className="@container min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-6xl flex-col gap-(--space-8) px-(--space-6) pt-(--space-5) pb-(--space-10) @max-2xl:px-(--space-4)">
        <div className="flex flex-col gap-(--space-3)">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-semibold">Now</h2>
            {people.length > 1 && (
              <Select
                size="sm"
                label="Whose deals"
                value={owner || "all"}
                onChange={(next) => setOwner(next === "all" ? "" : next)}
                options={[
                  { value: "all", label: "Everyone" },
                  ...people.map((one) => ({ value: one.id, label: one.name })),
                ]}
              />
            )}
          </div>
          <Figures>
            <Figure
              name="Open"
              value={open.length ? euro(worth(open)) : undefined}
              note={deals(open.length)}
              onClick={() => show("open")}
            />
            <Figure
              name="Expected"
              value={open.length ? euro(expectedOf(data, open)) : undefined}
              note="By the chance of each stage"
              onClick={() => show("open", [], ["weighted"])}
            />
            <Figure
              name={`Won in ${monthOf(TODAY)}`}
              value={now?.deals.length ? euro(worth(now.deals)) : euro(0)}
              note={`${monthOf(before?.first ?? TODAY)}: ${said(before)}`}
              onClick={() => show("won", [where("closed", "during", "this month")])}
            />
          </Figures>
        </div>
        <div className="grid gap-x-(--space-10) gap-y-(--space-8) @4xl:grid-cols-2">
          {fewMonths ? (
            <Part title="Won">
              {all.won.length ? (
                <Lines data={data} list={all.won.slice(0, 7)} day="closed" />
              ) : (
                <Quiet>Nothing was won yet.</Quiet>
              )}
            </Part>
          ) : (
            <Part
              title="Won by month"
              aside={`${euro(worth(months.flatMap((month) => month.deals)))} in 12 months`}
            >
              <div className="@container flex flex-1 flex-col pb-6">
                <Months months={months} open={show} />
              </div>
            </Part>
          )}
          <Part
            title="Open by stage"
            aside={
              <span className="flex items-center gap-1.5">
                <span aria-hidden className="size-2 rounded-xs bg-foreground/65" />
                Expected
              </span>
            }
          >
            {open.length ? (
              <Stages data={data} list={open} open={show} />
            ) : (
              <Quiet>Nothing is open.</Quiet>
            )}
            {soon.length > 0 && (
              <Part title="Closing soon" aside="Next 45 days" className="pt-(--space-6)">
                <Lines data={data} list={soon.slice(0, 3)} day="close" />
              </Part>
            )}
          </Part>
        </div>
        {ended > 0 && (
          <div className="flex flex-col gap-(--space-6)">
            <div className="flex flex-col gap-(--space-3)">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-semibold">Closed</h2>
                <Segmented
                  label="Period"
                  value={period}
                  onChange={setPeriod}
                  options={PERIOD_CHOICES}
                />
              </div>
              <Figures>
                <Figure
                  name="Won"
                  value={euro(worth(won))}
                  note={
                    won.length
                      ? `${deals(won.length)}, ${String(daysToWin(won))} days on average`
                      : deals(0)
                  }
                  onClick={() => showPeriod("won")}
                />
                <Figure
                  name="New monthly income"
                  value={euro(monthlyOf(won))}
                  note="From the deals won"
                  onClick={() => showPeriod("won")}
                />
                <Figure
                  name="Win rate"
                  value={winRate(won.length, lost.length)}
                  note={`${String(won.length)} won, ${String(lost.length)} lost`}
                  onClick={() => showPeriod("ended")}
                />
                <Figure
                  name="Lost"
                  value={euro(worth(lost))}
                  note={deals(lost.length)}
                  onClick={() => showPeriod("lost")}
                />
              </Figures>
            </div>
            <div className="grid gap-x-(--space-10) gap-y-(--space-8) @4xl:grid-cols-2">
              {lost.length > 0 ? (
                <>
                  <Part title="Where deals get lost">
                    <Where data={data} won={won} lost={lost} open={showPeriod} />
                  </Part>
                  <Part title="Why they were lost">
                    <Why data={data} lost={lost} open={showPeriod} />
                  </Part>
                </>
              ) : (
                <Part title="Where deals get lost" className="@4xl:col-span-2">
                  <Quiet>Nothing was lost in this time.</Quiet>
                </Part>
              )}
              {!owner && people.length > 1 && (
                <Part title="By owner" className="@4xl:col-span-2">
                  <Owners data={data} open={open} won={won} lost={lost} show={showPeriod} />
                </Part>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

const recordsHave = (all: Rec[], owner: string) => all.some((deal) => deal.values.owner === owner);

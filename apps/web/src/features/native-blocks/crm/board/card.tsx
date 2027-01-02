import { Clock, Pause, RotateCcw, UserRound } from "lucide-react";
import { memo, useSyncExternalStore, type FC } from "react";

import { calledAmong, PersonPicture } from "@/components/person";
import { Button } from "@/components/ui/button";
import { Mark } from "@/features/records/mark";
import { RecordMark } from "@/features/records/record-mark";
import { personIn, useSource } from "@/features/records/source";
import { sayAmount, sayMoney, totalOf } from "@/lib/amounts";
import { dayInside, daysSince, wholeDay } from "@/lib/days";
import type { RecordKind } from "@/lib/place";
import { useToday } from "@/lib/today";
import { cn } from "@/lib/utils";
import { textsOf } from "@/sync/records/columns";
import type { At } from "@/sync/records/edits";
import type { RecordsOfPage } from "@/sync/records/records";
import type { Option } from "@/sync/records/types";
import { useAside, useCell, useColumn, useOf, useSeen } from "@/sync/records/use-records";
import type { Deal } from "@/features/native-blocks/crm/deals";
import { isPaused as isPausedOn } from "@/features/native-blocks/crm/deals/days";
import { useRest } from "@/features/native-blocks/crm/deals/use-ending";
import { recordKinds } from "@/features/native-blocks/crm/kinds";
import { CardStep } from "@/features/native-blocks/crm/tasks/card-step";
import { isOnlyHere, Loading, MarkOrTick, Ways, type CardProps } from "./card-head";
import { CardContextMenu } from "./card-menu";
import { namesOf } from "./card-names";
import { linesOf } from "./card-shows";
import { Ended } from "./ended";
import { OfRecord, SaidOnCard } from "./record-card";
import { nameIn } from "./words";

/** Those of these that somebody may see, by what they are called. */
const calledIn = (records: RecordsOfPage, ids: string[]) =>
  ids.flatMap((id) => {
    const record = records.get(id);
    return record && !record.trashed_at ? [records.called(id) ?? ""] : [];
  });

const twoLines = "line-clamp-2 text-pretty wrap-break-word";
/** What makes room for it. */
const isElsewhere =
  "pointer-fine:sm:group-focus-visible/card:opacity-0 pointer-fine:sm:group-has-focus-visible/card:opacity-0 pointer-fine:sm:group-hover/card:opacity-0 pointer-fine:sm:group-has-aria-expanded/card:opacity-0";

/** One card of the board. */
export const Card = memo(function Card(props: CardProps) {
  const { kind, id, from, stage, isOpened, canTick, isTicked, isLanded, acts } = props;
  const { records } = useSource();
  const name = useOf(records, id, () => records.called(id));
  const card = (
    <article
      id={`card-${id}`}
      data-card=""
      data-on={isOpened ? "" : undefined}
      data-ticked={isTicked ? "" : undefined}
      tabIndex={0}
      aria-label={`${name ?? "Loading"}, ${stage.name}`}
      onFocus={() => acts.focus(id)}
      onClick={(event) => acts.press(event, id)}
      onPointerDown={(event) => acts.hold(event, id)}
      // A picture or a link in it would go along with the pointer by itself.
      onDragStart={(event) => event.preventDefault()}
      onKeyDown={(event) => event.target === event.currentTarget && acts.key(event, id)}
      className={cn(
        "group/card relative flex flex-col rounded-lg border border-hair bg-card -outline-offset-1 p-(--space-2-5) text-sm shadow-(--sh-card) select-none hover:border-hair-3 has-aria-expanded:border-hair-3 data-on:border-hair-3 data-on:bg-(--card-hover) data-popup-open:border-hair-3 data-ticked:border-hair-3 data-ticked:bg-(--card-hover)",
        canTick ? "cursor-grab" : "cursor-pointer",
      )}
    />
  );
  return (
    <CardContextMenu {...{ kind, id, from, card }}>
      <Content {...props} />
      {isLanded && (
        <span aria-hidden className="pointer-events-none absolute inset-0 flash rounded-lg" />
      )}
    </CardContextMenu>
  );
});

/** The copy of a card that follows the pointer. */
export const Copy = ({
  isTicked,
  ...props
}: Pick<CardProps, "kind" | "id" | "from" | "stage" | "shows" | "isTicked">) => (
  <div className="relative flex rotate-[1deg] cursor-grabbing flex-col rounded-lg border border-hair bg-card p-(--space-2-5) text-sm shadow-(--sh-lift) select-none motion-reduce:rotate-0">
    <Content {...props} {...quiet} {...{ isTicked }} canTick={isTicked} />
  </div>
);
const nothing = () => {};
/** Nobody does anything with a copy. */
const quiet = {
  ...{ isOpened: false, hasSide: false, isTicking: false },
  ...{ isLanded: false, isCopy: true },
  acts: {
    ...{ press: nothing, key: nothing, focus: nothing, tick: nothing },
    beside: nothing,
    hold: nothing,
  },
};

function Content(props: CardProps & { isCopy?: boolean }) {
  const Of = contents[props.kind];
  return <Of {...props} />;
}
const contents: Record<RecordKind, FC<CardProps & { isCopy?: boolean }>> = {
  ...{ company: OfRecord, contact: OfRecord },
  deal: OfDeal,
};

/** What a deal says on the board. */
function OfDeal(props: CardProps & { isCopy?: boolean }) {
  const { kind, id, stage, shows, isCopy } = props;
  const { records, zone, canEdit } = useSource();
  const rest = useRest();
  const deal = useSeen(records, id) as Deal | undefined;
  const today = useToday(zone);
  if (!deal) return <Loading />;
  const { paused_until: until, lost_before: before } = deal;
  const hasEnded = stage.means === "won" || stage.means === "lost";
  const isPaused = !hasEnded && isPausedOn(deal, today);
  const lines = linesOf(records, kind, shows);
  return (
    <div className={cn("flex flex-col gap-(--space-2)", isPaused && "text-text-2")}>
      <Head {...props} {...{ deal, isPaused }} />
      {shows.includes("contacts") && <Contacts ids={textsOf(deal, "contacts")} />}
      {lines.length > 0 && (
        <dl className="flex flex-col gap-0.5">
          {lines.map((column) => (
            <Line key={column} at={{ kind, id, column }} />
          ))}
        </dl>
      )}
      {!hasEnded && before && <LostBefore {...{ deal }} />}
      {!hasEnded && (
        <CardStep {...{ id, isCopy }} name={deal.name} isShown={shows.includes("next_step")}>
          {isPaused && (
            <p className="relative flex min-h-6 items-center gap-2 text-text-2">
              <Pause aria-hidden className="mx-[3px] size-3.5 shrink-0 text-icon" />
              <span className="truncate">Paused until {dayInside(until!, today)}</span>
              {canEdit && !isCopy && (
                <Button
                  variant="ghost"
                  size="xs"
                  className={cn(
                    "absolute -right-1.5 bg-card group-data-on/card:bg-(--card-hover) group-data-ticked/card:bg-(--card-hover) max-sm:static max-sm:-mr-1.5 max-sm:ml-auto max-sm:bg-transparent max-sm:opacity-100 pointer-coarse:static pointer-coarse:-mr-1.5 pointer-coarse:ml-auto pointer-coarse:bg-transparent pointer-coarse:opacity-100",
                    isOnlyHere,
                  )}
                  onClick={(event) => {
                    event.stopPropagation();
                    void rest(id, "");
                  }}
                >
                  Resume
                </Button>
              )}
            </p>
          )}
        </CardStep>
      )}
      {hasEnded ? <Ended {...{ deal, stage }} /> : <Foot {...{ kind, id, deal, stage, shows }} />}
    </div>
  );
}

/** Its mark or the box to tick, its names and what it is worth, and what can be done with it. */
function Head({ deal, isPaused, ...props }: CardProps & { deal: Deal; isPaused: boolean }) {
  const { kind, id, shows } = props;
  const { board: by = "" } = recordKinds[kind];
  const { records } = useSource();
  const [company] = textsOf(deal, "company");
  const companyName = useOf(records, company ?? "", () =>
    company ? calledIn(records, [company])[0] : undefined,
  );
  const { title, rest } = namesOf(deal.name, companyName);
  const isWorth = shows.includes("value") && deal.value && Number(totalOf(deal.value));
  const value = isWorth ? deal.value : undefined;
  return (
    <div className="flex items-start gap-2">
      <MarkOrTick {...props} name={deal.name}>
        <span className={cn(isPaused && "opacity-60")}>
          {companyName ? (
            <RecordMark kind="company" name={companyName} />
          ) : (
            <RecordMark {...{ kind }} name={deal.name} />
          )}
        </span>
      </MarkOrTick>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-start gap-2">
          <Mark cell={useCell(records, { kind, id, column: by })} className="mt-[7px]" />
          <span className={cn("min-w-0 flex-1 leading-5 font-medium", twoLines)} title={title}>
            {title}
          </span>
          {value && (
            <span className="shrink-0 leading-5 tabular-nums" title={sayMoney(value)}>
              {sayAmount(totalOf(value), value.currency)}
            </span>
          )}
        </span>
        {/* What does not fit beside the rest of the name stands under it. */}
        <span
          className={cn(
            "flex min-h-5 flex-wrap items-start gap-x-2",
            !rest && !value?.monthly && "sm:pointer-fine:-mt-5",
          )}
        >
          {rest && (
            <span className={cn("min-w-0 grow text-text-2", twoLines)} title={rest}>
              {rest}
            </span>
          )}
          <span className="relative ml-auto flex h-5 shrink-0 items-center justify-end">
            {value?.monthly !== undefined && (
              <span className={cn("text-xs text-text-3 tabular-nums", isElsewhere)}>
                {sayAmount(value.monthly, value.currency)} a month
              </span>
            )}
            <Ways {...props} name={deal.name} />
          </span>
        </span>
      </span>
    </div>
  );
}

function Contacts({ ids }: { ids: string[] }) {
  const { records } = useSource();
  const names = useSyncExternalStore(
    (changed) => {
      const ends = ids.map((id) => records.watch(id, changed));
      return () => ends.forEach((end) => end());
    },
    () => calledIn(records, ids).join(", "),
  );
  if (!names) return null;
  return (
    <p className="flex items-start gap-2 text-text-2" title={names}>
      <UserRound aria-hidden className="mx-[3px] mt-[3px] size-3.5 shrink-0 text-icon" />
      <span className={cn("min-w-0 flex-1", twoLines)}>{names}</span>
    </p>
  );
}

/** A field that somebody added to the cards. Its name stands there without a value too. */
function Line({ at }: { at: At }) {
  const { records } = useSource();
  const column = useColumn(records, at);
  if (!column) return null;
  return (
    <div className="flex min-w-0 justify-between gap-3">
      <dt className="shrink-0 text-text-3">{column.label}</dt>
      <dd className="flex min-w-0 items-center text-right">
        <SaidOnCard {...{ at, column }} />
      </dd>
    </div>
  );
}

/** Somebody opened it again. */
function LostBefore({ deal }: { deal: Deal }) {
  const { records } = useSource();
  const why = nameIn(useColumn(records, { kind: deal.kind, column: "lost_before_because" }), deal);
  const says = `Lost before${why ? `: ${why.toLowerCase()}` : ""}`;
  return (
    <p className="flex items-start gap-2 text-text-2" title={says}>
      <RotateCcw aria-hidden className="mx-1 mt-[3px] size-3 shrink-0 text-icon" />
      <span className={cn("min-w-0 flex-1", twoLines)}>{says}</span>
    </p>
  );
}

function Foot({
  kind,
  id,
  deal,
  stage,
  shows,
}: Pick<CardProps, "kind" | "id" | "stage" | "shows"> & { deal: Deal }) {
  const source = useSource();
  const { records, zone, people } = source;
  const today = useToday(zone);
  const [closing, staying] = [
    useAside(records, { kind, id, column: "expected_close" }, zone),
    useAside(records, { kind, id, column: "days_in_stage" }, zone),
  ];
  const [account] = shows.includes("owner") ? textsOf(deal, "owner") : [];
  const owner = account && personIn(source, account);
  const closes = shows.includes("expected_close") && deal.expected_close;
  const days = shows.includes("days_in_stage") && deal.days_in_stage;
  if (!owner && !closes && !days) return null;
  return (
    <div className="flex h-5 items-center gap-2 text-xs text-text-2">
      {owner && (
        <span title={calledAmong(people, owner.person, true)}>
          <PersonPicture person={owner.person} className="size-5 text-[0.625rem]" />
        </span>
      )}
      {closes && (
        <span
          title={`Expected close: ${wholeDay(closes)}`}
          className={cn("truncate tabular-nums", closing?.is === "late" && "text-destructive")}
        >
          Closes {dayInside(closes, today)}
        </span>
      )}
      {days && (
        <Days days={daysSince(days.since, zone)} {...{ stage }} isLong={staying?.is === "long"} />
      )}
    </div>
  );
}
function Days({ days, stage, isLong }: { days: number; stage: Option; isLong: boolean }) {
  const long = `${String(days)} ${days === 1 ? "day" : "days"} in ${stage.name}`;
  const target = isLong ? `, the target is ${String(stage.numbers?.["most_days"])}` : "";
  return (
    <span
      title={days ? long + target : "Moved here today"}
      className={cn(
        "ml-auto flex shrink-0 items-center gap-1 tabular-nums",
        isLong ? "text-(--yellow)" : "text-text-3",
      )}
    >
      <Clock aria-hidden className="size-3" />
      {days ? `${String(days)} d` : "Today"}
    </span>
  );
}

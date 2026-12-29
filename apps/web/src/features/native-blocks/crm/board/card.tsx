import { Clock, UserRound } from "lucide-react";
import { memo, useSyncExternalStore, type KeyboardEvent, type MouseEvent } from "react";

import { calledAmong, PersonPicture } from "@/components/person";
import { Checkbox } from "@/components/ui/checkbox";
import { BesideButton } from "@/features/records/beside-button";
import { RecordMark } from "@/features/records/record-mark";
import { personIn, useSource } from "@/features/records/source";
import { sayAmount, sayMoney, totalOf } from "@/lib/amounts";
import { dayLabel, daysSince, shortDay, todayIn, wholeDay } from "@/lib/days";
import type { RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import { textsOf } from "@/sync/records/columns";
import type { RecordsOfPage } from "@/sync/records/records";
import type { Option } from "@/sync/records/types";
import { useAside, useFields, useOf, useSeen } from "@/sync/records/use-records";
import type { Deal } from "@/features/native-blocks/crm/deals";

/** Those of these that somebody may see, by what they are called. */
const calledIn = (records: RecordsOfPage, ids: string[]) =>
  ids.flatMap((id) => {
    const record = records.get(id);
    return record && !record.trashed_at ? [records.called(id) ?? ""] : [];
  });

/**
 * The company is the title, and what is left of the name of the deal stands below. Where the name
 * does not begin with that of the company, all of it does.
 */
export function namesOf(deal: string, company: string | undefined) {
  if (!company) return { title: deal, rest: "" };
  const behind = deal.slice(company.length);
  const isSaid = deal.startsWith(company) && !/^[\p{L}\p{N}]/u.test(behind);
  const rest = isSaid ? behind.replace(/^[\s,:–-]+/, "") : deal;
  return { title: company, rest: rest.charAt(0).toUpperCase() + rest.slice(1) };
}

const twoLines = "line-clamp-2 text-pretty wrap-break-word";
const isOnlyHere =
  "opacity-0 group-focus-within/card:opacity-100 group-hover/card:opacity-100 pointer-coarse:hidden";

/** What somebody does with a card. These functions stay the same, so only what changed is drawn. */
export type Acts = {
  press: (event: MouseEvent, id: string) => void;
  key: (event: KeyboardEvent, id: string) => void;
  focus: (id: string) => void;
  tick: (id: string) => void;
  beside: (id: string) => void;
};
type Props = {
  kind: RecordKind;
  id: string;
  stage: Option;
  /** The side view shows it. */
  isOpened: boolean;
  /** There is room beside the board. */
  hasSide: boolean;
  /** Whoever only looks has nothing to tick. */
  canTick: boolean;
  isTicked: boolean;
  /** Some card is ticked, so each shows its box. */
  isTicking: boolean;
  acts: Acts;
};

/** One card of the board. */
export const Card = memo(function Card(props: Props) {
  const { id, stage, isOpened, isTicked, acts } = props;
  const { records } = useSource();
  const name = useOf(records, id, () => records.called(id));
  return (
    <article
      id={`card-${id}`}
      data-card=""
      data-on={isOpened ? "" : undefined}
      data-ticked={isTicked ? "" : undefined}
      tabIndex={0}
      aria-label={`${name ?? "Loading"}, ${stage.name}`}
      onFocus={() => acts.focus(id)}
      onClick={(event) => acts.press(event, id)}
      onKeyDown={(event) => event.target === event.currentTarget && acts.key(event, id)}
      className="group/card relative flex cursor-pointer flex-col gap-(--space-2) rounded-lg border border-hair bg-card p-(--space-2-5) text-sm shadow-(--sh-card) select-none hover:border-hair-3 data-on:border-hair-3 data-on:bg-(--card-hover) data-ticked:border-hair-3 data-ticked:bg-(--card-hover)"
    >
      <Content {...props} />
    </article>
  );
});

/** What a deal says on the board. */
function Content({
  kind,
  id,
  stage,
  isOpened,
  hasSide,
  canTick,
  isTicked,
  isTicking,
  acts,
}: Props) {
  const { records, zone } = useSource();
  const deal = useSeen(records, id) as Deal | undefined;
  const [company] = deal ? textsOf(deal, "company") : [];
  const companyName = useOf(records, company ?? "", () =>
    company ? calledIn(records, [company])[0] : undefined,
  );
  if (!deal)
    return (
      <span className="flex h-26 flex-col gap-3" aria-label="Loading…">
        <span className="skeleton h-3 w-32 rounded-xs" />
        <span className="skeleton h-3 w-24 rounded-xs" />
      </span>
    );
  const { title, rest } = namesOf(deal.name, companyName);
  const value = deal.value && Number(totalOf(deal.value)) ? deal.value : undefined;
  return (
    <>
      <div className="flex items-start gap-2">
        <span className="relative grid size-5 shrink-0 place-items-center">
          <span
            className={cn(
              canTick &&
                (isTicked || isTicking
                  ? "opacity-0"
                  : "group-focus-within/card:opacity-0 group-hover/card:opacity-0 pointer-coarse:opacity-100"),
            )}
          >
            {companyName === undefined ? (
              <RecordMark {...{ kind }} name={deal.name} />
            ) : (
              <RecordMark kind="company" name={companyName} />
            )}
          </span>
          {canTick && (
            <span
              className={cn(
                "absolute inset-0 grid place-items-center",
                !isTicked && !isTicking && isOnlyHere,
              )}
            >
              <Checkbox
                checked={isTicked}
                tabIndex={-1}
                aria-label={`Select ${deal.name}`}
                onClick={(event) => event.stopPropagation()}
                onCheckedChange={() => acts.tick(id)}
              />
            </span>
          )}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-start gap-2">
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
                <span
                  className={cn(
                    "text-xs text-text-3 tabular-nums",
                    hasSide &&
                      "pointer-fine:group-focus-within/card:opacity-0 pointer-fine:group-hover/card:opacity-0",
                  )}
                >
                  {sayAmount(value.monthly, value.currency)} a month
                </span>
              )}
              {hasSide && (
                <span
                  className={cn(
                    "absolute -right-1.5 flex rounded-md bg-card group-data-on/card:bg-(--card-hover) group-data-ticked/card:bg-(--card-hover)",
                    isOnlyHere,
                  )}
                >
                  <BesideButton name={deal.name} isOpen={isOpened} press={() => acts.beside(id)} />
                </span>
              )}
            </span>
          </span>
        </span>
      </div>
      <Contacts ids={textsOf(deal, "contacts")} />
      {stage.means === "won" || stage.means === "lost" ? (
        <Ended {...{ deal, stage }} today={todayIn(zone)} />
      ) : (
        <Foot {...{ kind, id, deal, stage }} />
      )}
    </>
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

function Foot({
  kind,
  id,
  deal,
  stage,
}: {
  kind: RecordKind;
  id: string;
  deal: Deal;
  stage: Option;
}) {
  const source = useSource();
  const { records, zone, people } = source;
  const [closing, staying] = [
    useAside(records, { kind, id, column: "expected_close" }, zone),
    useAside(records, { kind, id, column: "days_in_stage" }, zone),
  ];
  const [account] = textsOf(deal, "owner");
  const owner = account && personIn(source, account);
  const { expected_close: closes, days_in_stage: days } = deal;
  if (!owner && !closes && !days) return null;
  return (
    <div className="flex h-5 items-center gap-2 text-xs text-text-2">
      {owner && (
        <span title={calledAmong(people, owner.person)}>
          <PersonPicture person={owner.person} className="size-5 text-[0.625rem]" />
        </span>
      )}
      {closes && (
        <span
          title={`Expected close: ${wholeDay(closes)}`}
          className={cn("truncate tabular-nums", closing?.is === "late" && "text-destructive")}
        >
          Closes {dayLabel(closes, todayIn(zone))}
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

const near = ["Today", "Yesterday", "Tomorrow"];
/** When it ended, and why it was lost. */
function Ended({ deal, stage, today }: { deal: Deal; stage: Option; today: string }) {
  const { records } = useSource();
  const { fields } = useFields(records, deal.kind);
  const { closed, try_again_on: again } = deal;
  const day = closed ? dayLabel(closed, today) : "";
  const why = fields?.find(({ field }) => field === "lost_because");
  const [reason] = textsOf(deal, "lost_because");
  const options = why?.type === "choice" ? why.options : [];
  const isLost = stage.means === "lost";
  return (
    <p className="flex min-h-5 items-baseline gap-2 text-text-2">
      <span className="min-w-0 flex-1 truncate">
        {isLost
          ? (options.find(({ id }) => id === reason)?.name ?? "No reason")
          : `${stage.name} ${near.includes(day) ? day.toLowerCase() : day}`}
      </span>
      {isLost && (
        <span className="shrink-0 text-xs text-text-3">
          {again ? `Again ${shortDay(again, today)}` : day}
        </span>
      )}
    </p>
  );
}

import type { FC, ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Activity } from "@/features/records/activity";
import { useSource } from "@/features/records/source";
import { readMoney, sayAmount, totalOf, type Money } from "@/lib/amounts";
import { dayLabel, daysSince, wholeDay } from "@/lib/days";
import type { RecordKind } from "@/lib/place";
import { useToday } from "@/lib/today";
import { cn } from "@/lib/utils";
import {
  useAside,
  useCell,
  useColumn,
  useFields,
  useList,
  useSeen,
} from "@/sync/records/use-records";
import { counted, nameIn, wholeSum, withoutRate } from "./board/words";
import { ContactLine } from "./company-contacts";
import { contactsOf } from "./what-stays";
import { ContactOfDeal, useContactsOf } from "./deals/contacts-of-deal";
import { daysOf, hasEnded, inDays, type Standing } from "./deals/days";
import { useDealsOf } from "./deals/deals-of";
import { DealLine, sumOf } from "./deals/deals-of-record";
import { FewLines, More, PartOfRecord } from "./part-of-record";
import { ToDo } from "./tasks/tasks-of-record";

/** So many of what belongs to a record stand in its overview. */
const FEW = 3;
const LINES = 6;

type Go = (tab: string) => void;
type About = {
  id: string;
  /** The details stand beside it, so what they say is in sight already. */
  isBeside: boolean;
  /** Then nobody is found by it, so no list says what it has. */
  isTrashed: boolean;
  go: Go;
};

type Figure = {
  name: string;
  value: ReactNode;
  note?: string | undefined;
  title?: string | undefined;
  isLate?: boolean;
  /** Leads to where it comes from. */
  go?: () => void;
};
/** What somebody has to know in ten seconds. */
const Figures = ({ all }: { all: Figure[] }) => (
  <div
    className={cn(
      "grid shrink-0 gap-px overflow-hidden rounded-lg border border-hair bg-(--line) bg-clip-padding",
      all.length > 1 && "grid-cols-2",
    )}
  >
    {all.map(({ name, value, note, title, isLate, go }) => {
      const inside = (
        <>
          <span className="text-xs text-text-2">{name}</span>
          <span
            className={cn(
              "max-w-full truncate font-medium tabular-nums",
              isLate && "text-destructive",
            )}
          >
            {value}
          </span>
          <span className="max-w-full truncate text-xs text-text-3 tabular-nums">
            {note || "\u00a0"}
          </span>
        </>
      );
      const look = "flex min-w-0 flex-col gap-0.5 bg-panel px-(--space-3) py-(--space-2-5)";
      return go ? (
        <button
          key={name}
          type="button"
          title={title}
          onClick={go}
          className={cn(look, "items-start text-left -outline-offset-2 hover:bg-(--card-hover)")}
        >
          {inside}
        </button>
      ) : (
        <div key={name} title={title} className={look}>
          {inside}
        </div>
      );
    })}
  </div>
);

/** "€240 a month, 12 months", "€640 a month and €1,500 once" or "One-off, €7,590 for us". */
function noteOf(value: Money, ours: string | undefined) {
  const { once, monthly, months = 0, currency } = value;
  const each = monthly !== undefined && `${sayAmount(monthly, currency)} a month`;
  const parts = [
    each &&
      (once === undefined
        ? `${each}, ${String(months)} ${months === 1 ? "month" : "months"}`
        : `${each} and ${sayAmount(once, currency)} once`),
    !each && !ours && "One-off",
    ours && `${ours} for us`,
  ];
  return parts.filter(Boolean).join(", ");
}

/** The value of a deal, and when it closes or how it ended. */
function DealFigures({ id }: { id: string }) {
  const { records, zone } = useSource();
  const at = { kind: "deal", id };
  const today = useToday(zone);
  const money = useColumn(records, { ...at, column: "value" });
  const value = readMoney(useCell(records, { ...at, column: "value" }).text);
  const stages = useColumn(records, { ...at, column: "stage" });
  const lostBecause = useColumn(records, { ...at, column: "lost_because" });
  const isLate = useAside(records, { ...at, column: "expected_close" }, zone)?.is === "late";
  const seen = useSeen(records, id) as Standing | undefined;
  const saved = records.get(id) as Standing | undefined;
  if (!seen || !saved || stages?.is.type !== "choice") return null;
  const stage = stages.is.options.find((one) => one.id === seen.stage);
  const [own] = money?.is.type === "money" ? money.is.currencies : [];
  const isSet = typeof value !== "string" && Number(totalOf(value)) > 0;
  const worth = isSet && value.currency !== own ? records.worth(id) : undefined;
  const { now = 0 } = daysOf(saved, seen, (moment) => daysSince(moment, zone));
  const { closed, expected_close: close } = seen;
  return (
    <Figures
      all={[
        isSet
          ? {
              name: "Value",
              value: sayAmount(totalOf(value), value.currency),
              note: noteOf(value, worth && sayAmount(worth, own)),
              title: noteOf(value, worth && sayAmount(worth, own)),
            }
          : { name: "Value", value: "Not set" },
        hasEnded(stage)
          ? {
              name: stage!.name,
              value: closed ? dayLabel(closed, today) : "No date",
              title: closed ? wholeDay(closed) : undefined,
              note: stage!.means === "lost" ? nameIn(lostBecause, seen) : undefined,
            }
          : {
              name: "Expected close",
              value: close ? dayLabel(close, today) : "No date",
              title: close ? wholeDay(close) : undefined,
              isLate,
              note: stage && `${stage.name} ${now ? `for ${inDays(now)}` : "since today"}`,
            },
      ]}
    />
  );
}

/** What the open deals of a company or a contact are worth, and the first of them. */
function Deals({
  kind,
  id,
  go,
  children,
}: {
  kind: RecordKind;
  id: string;
  go: Go;
  /** What stands between the two. */
  children: ReactNode;
}) {
  const { open, closed, won, isKnown, count = 0, failed, retry } = useDealsOf(kind, id);
  const all = () => go("Deals");
  if (failed)
    return (
      <>
        <div role="alert" className="flex items-center justify-between gap-2">
          <p>Could not load the deals</p>
          <Button variant="outline" size="sm" className="max-sm:h-11" onClick={retry}>
            Retry
          </Button>
        </div>
        {children}
      </>
    );
  const hasOpen = !!open?.count;
  const some = hasOpen ? open : closed;
  const deals = open?.count ?? 0;
  const note = hasOpen
    ? [`${counted(deals)} ${deals === 1 ? "deal" : "deals"}`, open.sums && withoutRate(open.sums)]
        .filter(Boolean)
        .join(", ")
    : won?.count
      ? `${sumOf(won.sums)} won before`
      : undefined;
  return (
    <>
      <Figures
        all={[
          {
            name: "Open deals",
            value: !isKnown ? "\u00a0" : hasOpen ? sumOf(open.sums) : "None",
            title: hasOpen && open.sums ? wholeSum(open.sums) : undefined,
            ...{ note, go: all },
          },
        ]}
      />
      {children}
      {isKnown && some && count > 0 && (
        <PartOfRecord
          title="Deals"
          action={
            count > Math.min(some.ids.length, FEW) && (
              <More go={all} label={`All ${counted(count)} deals`}>
                All {counted(count)}
              </More>
            )
          }
        >
          <FewLines
            label="Deals"
            ids={some.ids.slice(0, FEW)}
            line={(deal) => <DealLine id={deal} from={some.list.query} />}
          />
        </PartOfRecord>
      )}
    </>
  );
}

function Contacts({ count, go, children }: { count: number; go: Go; children: ReactNode }) {
  // Nobody can say what they are before that is known.
  const { fields } = useFields(useSource().records, "contact");
  if (!count || !fields) return null;
  return (
    <PartOfRecord
      title="Contacts"
      action={
        count > FEW && (
          <More go={() => go("Contacts")} label={`All ${counted(count)} contacts`}>
            All {counted(count)}
          </More>
        )
      }
    >
      {children}
    </PartOfRecord>
  );
}
function ContactsOfCompany({ id, go }: { id: string; go: Go }) {
  const { ids, count = 0 } = useList(useSource().records, contactsOf(id), true);
  return (
    <Contacts {...{ count, go }}>
      <FewLines
        label="Contacts"
        ids={ids.slice(0, FEW)}
        line={(contact) => <ContactLine company={id} id={contact} />}
      />
    </Contacts>
  );
}
function ContactsInDeal({ id, go }: { id: string; go: Go }) {
  const ids = useContactsOf(id);
  return (
    <Contacts count={ids.length} go={go}>
      <ul aria-label="Contacts" className="@container border-t border-hair">
        {ids.slice(0, FEW).map((contact) => (
          <ContactOfDeal key={contact} deal={id} id={contact} />
        ))}
      </ul>
    </Contacts>
  );
}

/** What each kind has in its overview before what happened last. */
const begins: Record<RecordKind, FC<About>> = {
  company: ({ id, isTrashed, go }) => {
    const toDo = <ToDo kind="company" {...{ id, go }} />;
    if (isTrashed) return toDo;
    return (
      <>
        <Deals kind="company" {...{ id, go }}>
          {toDo}
        </Deals>
        <ContactsOfCompany {...{ id, go }} />
      </>
    );
  },
  contact: ({ id, isTrashed, go }) => {
    const toDo = <ToDo kind="contact" {...{ id, go }} />;
    if (isTrashed) return toDo;
    return (
      <Deals kind="contact" {...{ id, go }}>
        {toDo}
      </Deals>
    );
  },
  deal: ({ id, isBeside, go }) => (
    <>
      {!isBeside && <DealFigures id={id} />}
      <ToDo kind="deal" {...{ id, go }} />
      <ContactsInDeal {...{ id, go }} />
    </>
  ),
};

/** The first tab of a record: where it stands, and what happened last. Each part has a tab with all of it. */
export function Overview({ kind, ...about }: About & { kind: RecordKind }) {
  const Begins = begins[kind];
  const { id, isBeside, go } = about;
  return (
    <div className={cn("flex flex-col", isBeside ? "gap-(--space-7)" : "gap-(--space-8)")}>
      <Begins {...about} />
      <PartOfRecord
        title="Recent activity"
        className="gap-(--space-2)"
        action={
          <More go={() => go("Activity")} label="All activity">
            All
          </More>
        }
      >
        <Activity about={{ kind, id }} empty="Nothing here yet." limit={LINES} />
      </PartOfRecord>
    </div>
  );
}

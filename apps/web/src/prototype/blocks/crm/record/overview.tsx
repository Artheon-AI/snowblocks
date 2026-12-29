// PROTOTYPE ONLY. The first tab of a record: where it stands, what is next, and what happened
// last. Everything here has a tab with the whole of it.
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { agoLabel, dayAndTime, dayLabel, daysSince, daysTo, fullDate, NOW } from "../dates";
import { around, daysInStage, openDeals, strengthOf, type Around } from "../derive";
import { StrengthMark } from "../fields";
import { Actor } from "../marks";
import { stageOf, type Data, type Rec } from "../model";
import { currencyIn, euro, isForeign, isMoney, ours, price, total } from "../schema";
import { Activity } from "./activity";
import { lastSaid, saidBy } from "./brief";
import { Part } from "./details";
import { RelatedLine } from "./related";
import { RecordTasks } from "./tasks";
import { firstOf, isContact, partyOf } from "./who";

function More({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-sm text-text-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </button>
  );
}

type Figure = {
  name: string;
  value: ReactNode;
  title?: string | undefined;
  note?: string | undefined;
  tab?: string;
  late?: boolean;
};

const plural = (count: number, one: string) => `${String(count)} ${one}${count === 1 ? "" : "s"}`;

function lastFigure(data: Data, near: Around): Figure {
  const name = "Last contact";
  if (!near.last) return { name, value: "Never" };
  const mail = near.emails.find((one) => one.at === near.last);
  const met = near.meetings.find((one) => one.start === near.last);
  const note = mail
    ? `${firstOf(data, mail.from)} wrote${isContact(mail.from) ? "" : ` to ${firstOf(data, mail.to[0] ?? "")}`}`
    : met
      ? met.title
      : undefined;
  return {
    name,
    value: agoLabel(near.last),
    title: fullDate(near.last),
    note,
    tab: mail ? "emails" : "meetings",
  };
}
function nextFigure(near: Around): Figure {
  const name = "Next contact";
  if (!near.next) return { name, value: "Nothing planned", tab: "meetings" };
  const met = near.meetings.find((one) => one.start === near.next);
  return {
    name,
    value: dayAndTime(near.next),
    title: fullDate(near.next),
    note: met?.title,
    tab: "meetings",
  };
}
function moneyFigure(data: Data, rec: Rec): Figure {
  if (rec.kind === "deal") {
    const money = rec.values.value;
    if (total(money) === 0) return { name: "Value", value: "Not set" };
    const said = (amount: number) => euro(amount, currencyIn(money));
    return {
      name: "Value",
      value: price(money),
      note: [
        isMoney(money) && money.monthly
          ? `${said(money.monthly)} a month${money.once ? ` and ${said(money.once)} once` : `, ${String(money.months)} months`}`
          : isForeign(money)
            ? ""
            : "One-off",
        isForeign(money) && `${euro(ours(money))} for us`,
      ]
        .filter(Boolean)
        .join(", "),
    };
  }
  const open = openDeals(data, rec.ref);
  const won = around(data, rec.ref).deals.filter(
    (deal) => stageOf(data, deal.values.stage)?.end === "won",
  );
  const sum = (deals: Rec[]) => euro(deals.reduce((all, deal) => all + ours(deal.values.value), 0));
  return {
    name: "Open deals",
    value: open.length ? sum(open) : "None",
    note: open.length
      ? plural(open.length, "deal")
      : won.length
        ? `${sum(won)} won before`
        : undefined,
    tab: "deals",
  };
}
function lastOne(data: Data, rec: Rec, near: Around): Figure {
  if (rec.kind === "deal") {
    const close = typeof rec.values.close === "string" ? rec.values.close : undefined;
    const stage = stageOf(data, rec.values.stage);
    const since = `${stage?.name ?? ""} for ${plural(daysInStage(rec), "day")}`;
    if (stage?.end)
      return {
        name: stage.name,
        value: dayLabel(String(rec.values.closed ?? rec.stageSince ?? rec.created)),
        note: data.config.all.lostReasons.find((one) => one.id === rec.values.lostReason)?.name,
      };
    return {
      name: "Expected close",
      value: close ? dayLabel(close) : "No date",
      title: close && fullDate(close),
      late: close !== undefined && daysTo(close) < 0,
      note: since,
    };
  }
  const recent = (time: string) => daysSince(time) >= 0 && daysSince(time) <= 90;
  const mails = near.emails.filter((one) => recent(one.at)).length;
  const met = near.meetings.filter((one) => one.start <= NOW && recent(one.start)).length;
  return {
    name: "Relationship",
    value: <StrengthMark value={strengthOf(data, rec.ref)} />,
    title: "From mail and meetings of the last 90 days",
    note:
      mails + met > 0
        ? [mails && plural(mails, "email"), met && plural(met, "meeting")]
            .filter(Boolean)
            .join(", ")
        : "Nothing in 90 days",
    tab: "activity",
  };
}

/** What somebody has to know in ten seconds, each a press away from where it comes from. */
function Figures({
  data,
  rec,
  beside,
  onTab,
}: {
  data: Data;
  rec: Rec;
  beside: boolean;
  onTab: (tab: string) => void;
}) {
  const near = around(data, rec.ref);
  const contact = [lastFigure(data, near), nextFigure(near)];
  // The value of a deal and its expected close are details, which are in sight on a wide page.
  const short = beside && rec.kind === "deal";
  const cells = short ? contact : [moneyFigure(data, rec), ...contact, lastOne(data, rec, near)];
  return (
    <div
      className={cn(
        "grid shrink-0 grid-cols-2 gap-px overflow-hidden rounded-lg border border-hair bg-(--line) bg-clip-padding",
        !short && "@2xl:grid-cols-4",
      )}
    >
      {cells.map((cell) => {
        const { tab } = cell;
        const inside = (
          <>
            <span className="text-xs text-text-2">{cell.name}</span>
            <span
              className={cn(
                "max-w-full truncate font-medium tabular-nums",
                cell.late && "text-destructive",
              )}
            >
              {cell.value}
            </span>
            <span className="max-w-full truncate text-xs text-text-3 tabular-nums">
              {cell.note ?? "\u00a0"}
            </span>
          </>
        );
        const look = "flex min-w-0 flex-col gap-0.5 bg-panel px-(--space-3) py-(--space-2-5)";
        return tab ? (
          <button
            key={cell.name}
            type="button"
            title={cell.title}
            onClick={() => onTab(tab)}
            className={cn(
              look,
              "items-start text-left outline-none hover:bg-(--card-hover) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
            )}
          >
            {inside}
          </button>
        ) : (
          <div key={cell.name} title={cell.title} className={look}>
            {inside}
          </div>
        );
      })}
    </div>
  );
}

/** The last thing somebody there said to us. */
function Said({ data, rec, onReply }: { data: Data; rec: Rec; onReply: (thread: string) => void }) {
  const said = lastSaid(data, around(data, rec.ref));
  if (!said) return null;
  const { thread } = said;
  return (
    <Part
      title="Last conversation"
      action={thread ? <More onClick={() => onReply(thread)}>Reply</More> : undefined}
    >
      <p className="line-clamp-3 max-w-prose text-pretty">{said.text}</p>
      <p className="flex min-w-0 items-center gap-1.5 text-text-3">
        <Actor who={partyOf(data, said.who)} />
        <span className="truncate">{saidBy(data, said)}</span>
      </p>
    </Part>
  );
}

export function Overview({
  data,
  rec,
  beside,
  onTab,
  onReply,
}: {
  data: Data;
  rec: Rec;
  /** The details stand beside it. */
  beside: boolean;
  onTab: (tab: string) => void;
  /** Opens a conversation where it can be answered. */
  onReply: (thread: string) => void;
}) {
  const { deals, contacts, tasks } = around(data, rec.ref);
  const todo = tasks.filter((task) => !task.done).length;
  // Open ones first, and what is over only where nothing is open.
  const open = openDeals(data, rec.ref);
  const shown = (open.length ? open : deals).slice(0, 3);
  return (
    <div className={cn("flex flex-col", beside ? "gap-(--space-7)" : "gap-(--space-8)")}>
      <Figures data={data} rec={rec} beside={beside} onTab={onTab} />
      <Said data={data} rec={rec} onReply={onReply} />
      <Part
        title={rec.kind === "deal" ? "Next steps" : "To do"}
        action={todo > 4 ? <More onClick={() => onTab("tasks")}>All {todo}</More> : undefined}
      >
        <RecordTasks data={data} rec={rec} limit={4} />
      </Part>
      {rec.kind !== "deal" && shown.length > 0 && (
        <Part
          title="Deals"
          action={
            deals.length > shown.length ? (
              <More onClick={() => onTab("deals")}>All {deals.length}</More>
            ) : undefined
          }
        >
          <ul className="border-t border-hair">
            {shown.map((deal) => (
              <RelatedLine key={deal.ref} data={data} rec={deal} />
            ))}
          </ul>
        </Part>
      )}
      {rec.kind !== "person" && contacts.length > 0 && (
        <Part
          title="Contacts"
          action={
            contacts.length > 3 ? (
              <More onClick={() => onTab("contacts")}>All {contacts.length}</More>
            ) : undefined
          }
        >
          <ul className="border-t border-hair">
            {contacts.slice(0, 3).map((contact) => (
              <RelatedLine key={contact.ref} data={data} rec={contact} beside={rec} />
            ))}
          </ul>
        </Part>
      )}
      <Part
        title="Recent activity"
        action={<More onClick={() => onTab("activity")}>All</More>}
        className="gap-(--space-2)"
      >
        <Activity data={data} rec={rec} limit={6} />
      </Part>
    </div>
  );
}

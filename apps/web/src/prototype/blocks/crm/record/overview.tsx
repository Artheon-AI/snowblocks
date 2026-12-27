// PROTOTYPE ONLY. The first tab of a record: where it stands, what is next, and what happened
// last. Everything here has a tab with the whole of it.
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { agoLabel, dayAndTime, dayLabel, fullDate } from "../dates";
import { around, openDeals, strengthOf } from "../derive";
import { StrengthMark } from "../fields";
import type { Data, Rec } from "../model";
import { euro, isMoney, total } from "../schema";
import { Activity } from "./activity";
import { Part } from "./details";
import { RelatedLine } from "./related";
import { RecordTasks } from "./tasks";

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

/** A few figures in one ruled strip. */
function Figures({ data, rec }: { data: Data; rec: Rec }) {
  const near = around(data, rec.ref);
  const open = openDeals(data, rec.ref);
  const money = rec.values.value;
  const cells: {
    name: string;
    value: ReactNode;
    title?: string | undefined;
    note?: string | undefined;
  }[] = [
    rec.kind === "deal"
      ? {
          name: "Value",
          value: euro(total(money)),
          note: isMoney(money) && money.monthly ? `${euro(money.monthly)} a month` : "One-off",
        }
      : {
          name: "Open deals",
          value: open.length
            ? euro(open.reduce((sum, deal) => sum + total(deal.values.value), 0))
            : "None",
          note: open.length
            ? `${String(open.length)} ${open.length === 1 ? "deal" : "deals"}`
            : undefined,
        },
    {
      name: "Last contact",
      value: near.last ? agoLabel(near.last) : "Never",
      title: near.last && fullDate(near.last),
    },
    {
      name: "Next contact",
      value: near.next ? dayAndTime(near.next) : "Nothing planned",
      title: near.next && fullDate(near.next),
    },
    rec.kind === "deal"
      ? {
          name: "Expected close",
          value: typeof rec.values.close === "string" ? dayLabel(rec.values.close) : "No date",
        }
      : { name: "Relationship", value: <StrengthMark value={strengthOf(data, rec.ref)} /> },
  ];
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-hair bg-(--line) bg-clip-padding @xl:grid-cols-4">
      {cells.map((cell) => (
        <div
          key={cell.name}
          title={cell.title}
          className="flex min-w-0 flex-col gap-0.5 bg-panel px-(--space-3) py-(--space-2-5)"
        >
          <dt className="text-xs text-text-2">{cell.name}</dt>
          <dd className="truncate font-medium tabular-nums">{cell.value}</dd>
          {cell.note && <dd className="truncate text-xs text-text-3 tabular-nums">{cell.note}</dd>}
        </div>
      ))}
    </dl>
  );
}

export function Overview({
  data,
  rec,
  onTab,
  className,
}: {
  data: Data;
  rec: Rec;
  onTab: (tab: string) => void;
  className?: string;
}) {
  const { deals, contacts, tasks } = around(data, rec.ref);
  const open = tasks.filter((task) => !task.done).length;
  return (
    <div className={cn("flex flex-col gap-(--space-7)", className)}>
      <Figures data={data} rec={rec} />
      <Part
        title={rec.kind === "deal" ? "Next steps" : "To do"}
        action={open > 4 ? <More onClick={() => onTab("tasks")}>All {open}</More> : undefined}
      >
        <RecordTasks data={data} rec={rec} limit={4} />
      </Part>
      {rec.kind !== "deal" && deals.length > 0 && (
        <Part title="Deals" action={<More onClick={() => onTab("deals")}>All deals</More>}>
          <ul className="border-t border-hair">
            {deals.slice(0, 3).map((deal) => (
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
              <RelatedLine key={contact.ref} data={data} rec={contact} />
            ))}
          </ul>
        </Part>
      )}
      <Part
        title="Lately"
        action={<More onClick={() => onTab("activity")}>All activity</More>}
        className="gap-(--space-2)"
      >
        <Activity data={data} rec={rec} limit={6} onTab={onTab} />
      </Part>
    </div>
  );
}

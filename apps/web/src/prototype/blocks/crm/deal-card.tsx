// PROTOTYPE ONLY. A deal on the board. The "Deal card" tweak has the two: calm, with the name, the
// value and the next step, and full, with the contacts, the owner and the days in its stage too.
import { Pause } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

import { useTweak } from "../../tweaks";
import { dayLabel } from "./dates";
import { daysInStage, nextStep, type Row } from "./derive";
import { Due, Editor, NoStep, Tick } from "./fields";
import { MemberMark, RecordMark } from "./marks";
import { recordIn, stageOf, useCrm, type Data, type Rec } from "./model";
import { euro, fieldAt, total } from "./schema";

/** "Halden Robotics, pilot" says the company twice beside its logo, so the card splits it. */
export function dealNames(
  data: Data,
  rec: Rec,
): { company: Rec | undefined; title: string; rest: string } {
  const company = recordIn(data, String(rec.values.company ?? ""));
  if (!company) return { company, title: rec.name, rest: "" };
  const rest = rec.name.startsWith(company.name)
    ? rec.name.slice(company.name.length).replace(/^[\s,:]+/, "")
    : rec.name;
  return { company, title: company.name, rest: rest.charAt(0).toUpperCase() + rest.slice(1) };
}

export function DealCard({ row }: { row: Row }) {
  const data = useCrm();
  const full = useTweak("crmCard") === "full";
  const [writing, setWriting] = useState(false);
  const { rec } = row;
  const { company, title, rest } = dealNames(data, rec);
  const step = nextStep(data, rec.ref);
  const paused = typeof rec.values.pausedUntil === "string" ? rec.values.pausedUntil : undefined;
  const value = total(rec.values.value);
  const field = fieldAt(data, "deal", "step");
  const contacts = (Array.isArray(rec.values.contacts) ? rec.values.contacts : []).flatMap(
    (ref) => recordIn(data, ref)?.name ?? [],
  );
  const days = daysInStage(rec);
  const slow = days > (stageOf(data, rec.values.stage)?.target ?? Infinity);
  return (
    <>
      <div className="flex items-start gap-2">
        {company && <RecordMark rec={company} />}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate leading-5 font-medium">{title}</span>
          {rest && <span className="truncate text-text-2">{rest}</span>}
        </span>
        {value > 0 && <span className="shrink-0 leading-5 tabular-nums">{euro(value)}</span>}
      </div>
      {full && contacts.length > 0 && <p className="truncate text-text-2">{contacts.join(", ")}</p>}
      <div className="relative -mx-1 -mb-0.5 flex min-h-6 items-center rounded-md px-1">
        {paused ? (
          <span className="flex items-center gap-2 text-text-2">
            <Pause className="size-3.5 w-4 shrink-0 text-icon" aria-hidden />
            Paused until {dayLabel(paused)}
          </span>
        ) : step ? (
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <Tick task={step} />
            <span className="min-w-0 flex-1 truncate">{step.title}</span>
            <Due day={step.due} />
          </span>
        ) : (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              setWriting(true);
            }}
            className="flex min-w-0 flex-1 rounded-sm text-left outline-none hover:underline hover:decoration-foreground/30 hover:underline-offset-[3px] focus-visible:ring-2 focus-visible:ring-ring"
          >
            <NoStep />
          </button>
        )}
        {writing && field && (
          <Editor data={data} row={row} path="step" field={field} close={() => setWriting(false)} />
        )}
      </div>
      {full && (
        <div className="flex items-center gap-2 border-t border-hair pt-(--space-2) text-text-2">
          <MemberMark id={String(rec.values.owner ?? "")} />
          <span className={cn("tabular-nums", slow && "text-(--yellow)")}>
            {days === 0 ? "Moved today" : `${String(days)} ${days === 1 ? "day" : "days"} here`}
          </span>
        </div>
      )}
    </>
  );
}

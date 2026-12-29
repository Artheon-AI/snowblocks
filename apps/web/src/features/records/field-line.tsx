import { Bot } from "lucide-react";
import { useEffect, useState, type MouseEvent, type ReactNode } from "react";

import { cn } from "@/lib/utils";
import { textsOf } from "@/sync/records/columns";
import type { At } from "@/sync/records/edits";
import { useCell, useOpen, useSeen, useTimeline } from "@/sync/records/use-records";
import { oneOf } from "./changes";
import { FieldMenu } from "./field-menu";
import { Place } from "./place";
import { Others, othersOf } from "./several";
import { useShown, useSource } from "./source";

/** A line in the details of a record: what something is called, and what it is. */
export function Line({
  label,
  about,
  another,
  source,
  children,
  below,
}: {
  label: string;
  /** The cell that its menu is about. */
  about: At;
  another?: { name: string; add: () => void } | undefined;
  /** Where the value comes from, if it is changed elsewhere. */
  source?: string | undefined;
  children: ReactNode;
  /** The other values, each with a menu of its own. */
  below?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const agent = useFresh(about);
  return (
    <div
      className="group/line grid grid-cols-[6.5rem_minmax(0,1fr)] items-start gap-x-1"
      onContextMenu={(event: MouseEvent) => {
        // In a text that is being changed the right press belongs to the browser.
        const isInside = event.currentTarget.contains(event.target as Node);
        if (!isInside || (event.target as Element).closest("input, textarea, a")) return;
        event.preventDefault();
        setOpen(true);
      }}
    >
      <dt
        title={label}
        className="flex min-h-(--row-h) min-w-0 items-center text-text-2 max-sm:min-h-11"
      >
        <span className="truncate">{label}</span>
      </dt>
      <dd className="relative min-w-0">
        <div className={cn("rounded-md", agent && "flash")}>{children}</div>
        {agent && (
          <span
            title={`${agent}, just now`}
            className="pointer-events-none absolute top-[calc(var(--row-h)/2)] right-1.5 -translate-y-1/2 text-icon group-hover/line:opacity-0 max-sm:top-5.5"
          >
            <Bot aria-label={`Changed by ${agent}, just now`} className="size-3.5" />
          </span>
        )}
        <FieldMenu at={about} {...{ label, another, source, open, setOpen }} />
      </dd>
      {below && <dd className="col-start-2 min-w-0 empty:hidden">{below}</dd>}
    </div>
  );
}

const JUST_NOW = 60_000;
/** The agent that changed this while somebody looks at it, for as long as that is news. */
function useFresh({ kind, id, column }: At) {
  const { records } = useSource();
  const { entries } = useTimeline(records, { kind, id });
  const { of, main, fields } = records.column({ kind, column })!;
  const own = of ? [of, ...(main ? [main] : [])] : fields;
  const last = entries?.find(
    (entry) =>
      entry.entry === "change" &&
      entry.record_id === id &&
      entry.fields.some(({ field }) => own.includes(field)),
  );
  const until = last?.agent && last.in_force ? Date.parse(last.at) + JUST_NOW : 0;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!until) return;
    const left = Math.max(0, until - Date.now());
    const timer = setTimeout(() => setNow(Date.now()), left);
    return () => clearTimeout(timer);
  }, [until]);
  return until > now ? last!.agent! : undefined;
}

/**
 * One field in the details of a record: its name, and all its values, each changed where it is. What
 * people choose together stands on one line, such as "Ines Castell +1".
 */
export function FieldLine({ at }: { at: At }) {
  const { records } = useSource();
  const all = records.changedIn(at);
  if (all.column === at.column) return <EachLine at={at} />;
  const label = records.column(at)!.label;
  return (
    <Line label={label} about={all}>
      <Place at={all} label={label.toLowerCase()} className="pr-7" />
    </Line>
  );
}
function EachLine({ at }: { at: At }) {
  const { records, canEdit } = useSource();
  const { label, is, of } = records.column(at)!;
  const text = useShown(is, useCell(records, at).text);
  const seen = useSeen(records, at.id);
  useOpen(records, at.id);
  const [isAdding, setAdding] = useState(false);
  const what = oneOf(is);
  const most = records.fields(at.kind)!.find(({ field }) => field === of)?.most ?? 0;
  const count = of && seen ? textsOf(seen, of).length : 0;
  const hasMore = !!of && (isAdding || count > 1 || othersOf(records, at).length > 0);
  return (
    <Line
      label={label}
      about={at}
      another={
        canEdit && of && text && count < most
          ? { name: `Add another ${what}`, add: () => setAdding(true) }
          : undefined
      }
      below={hasMore && <Others {...{ at, isAdding, setAdding }} />}
    >
      <Place at={at} label={label.toLowerCase()} className="pr-7" />
    </Line>
  );
}

/** What a link says about both ends, on a line of its own. */
export function PartLine({ at }: { at: At }) {
  const { records } = useSource();
  const { label, through, needs } = records.column(at)!;
  const link = { ...at, column: through! };
  const linked = useShown(records.column(link)!.is, useCell(records, link).text);
  return (
    <Line label={label} about={at}>
      {linked ? (
        <Place key={linked} at={at} label={label.toLowerCase()} className="pr-7" />
      ) : (
        <p className="flex min-h-(--row-h) items-center px-2 text-text-3 max-sm:min-h-11">
          <span className="truncate">Needs a {needs}</span>
        </p>
      )}
    </Line>
  );
}

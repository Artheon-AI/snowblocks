import { ChevronDown, ChevronUp } from "lucide-react";
import { useEffect, useRef, type ComponentProps } from "react";

import { NameOf } from "@/features/records/record-link";
import { useSource } from "@/features/records/source";
import type { RecordKind } from "@/lib/place";
import type { Query } from "@/sync/records/types";
import { useList } from "@/sync/records/use-records";
import { companyIn } from "./company-contacts";
import { recordKinds } from "./kinds";
import { useKeys } from "./use-keys";

/** The record before and after this one in the list from which somebody opened it. */
export function Stepper({ kind, id, trail }: { kind: RecordKind; id: string; trail: Query }) {
  const { records, open } = useSource();
  const { list, ids, count = 0 } = useList(records, trail);
  const at = ids.indexOf(id);
  const company = companyIn(trail);
  const seen = useRef<{ id: string; count: number }>(undefined);
  // They can be far down in it, also after a change of their name. One that left the list is
  // nowhere in it, and then there are fewer.
  useEffect(() => {
    if (at >= 0) seen.current = { id, count };
    const isGone = seen.current?.id === id && count < seen.current.count;
    if (!isGone) void list.reach(at < 0 ? ids.length : at);
  }, [list, ids, count, at, id]);
  const step = (to: number) => {
    const next = ids[at + to];
    if (at >= 0 && next) open(kind, next);
  };
  useKeys({ j: () => step(1), k: () => step(-1) });
  if (at < 0) return null;
  return (
    <div className="flex min-w-0 items-center text-xs text-text-2">
      <span className="truncate px-1 tabular-nums max-sm:hidden">
        {(at + 1).toLocaleString("en")} of {count.toLocaleString("en")} in{" "}
        {company ? <NameOf id={company} /> : recordKinds[kind].many}
      </span>
      <Step label="Previous" letter="K" disabled={at === 0} onClick={() => step(-1)}>
        <ChevronUp aria-hidden />
      </Step>
      <Step label="Next" letter="J" disabled={at >= ids.length - 1} onClick={() => step(1)}>
        <ChevronDown aria-hidden />
      </Step>
    </div>
  );
}
function Step({
  label,
  letter,
  ...props
}: { label: string; letter: string } & ComponentProps<"button">) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-keyshortcuts={letter}
      title={`${label}  ${letter}`}
      className="press grid size-(--ctl-sm) shrink-0 place-items-center rounded-md text-icon hover:bg-(--wash-on) hover:text-foreground disabled:opacity-40 max-sm:size-11 [&_svg]:size-4"
      {...props}
    />
  );
}

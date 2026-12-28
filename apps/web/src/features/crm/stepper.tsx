import { ChevronDown, ChevronUp } from "lucide-react";
import { useEffect, useEffectEvent, type ComponentProps } from "react";

import { useSource } from "@/features/records/source";
import type { RecordKind } from "@/lib/place";
import type { Query } from "@/sync/records/types";
import { useList } from "@/sync/records/use-records";
import { recordKinds } from "./kinds";

/** The record before and after this one in the list from which somebody opened it. */
export function Stepper({ kind, id, trail }: { kind: RecordKind; id: string; trail: Query }) {
  const { records, open } = useSource();
  const { list, ids, count = 0 } = useList(records, trail);
  const at = ids.indexOf(id);
  // They can be far down in it.
  useEffect(() => void list.reach(at < 0 ? ids.length : at), [list, ids, at]);
  const step = (to: number) => {
    const next = ids[at + to];
    if (at >= 0 && next) open(kind, next);
  };
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const to = { j: 1, k: -1 }[event.key.toLowerCase()];
    const isTaken =
      event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing;
    if (!to || isTaken || document.querySelector('[inert], [role="menu"], [role="dialog"]')) return;
    const { target } = event;
    if (target instanceof HTMLElement && target.closest("input, textarea, [role=listbox]")) return;
    event.preventDefault();
    step(to);
  });
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  if (at < 0) return null;
  return (
    <div className="flex min-w-0 items-center text-xs text-text-2">
      <span className="truncate px-1 tabular-nums max-sm:hidden">
        {(at + 1).toLocaleString("en")} of {count.toLocaleString("en")} in {recordKinds[kind].many}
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

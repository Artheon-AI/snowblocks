import { ChevronDown, ChevronUp } from "lucide-react";
import { useEffect, useState, type ComponentProps, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { NameOf } from "@/features/records/record-link";
import { useSource } from "@/features/records/source";
import type { OpenIn } from "@/features/records/table/layout";
import type { RecordKind } from "@/lib/place";
import type { Query } from "@/sync/records/types";
import { useList } from "@/sync/records/use-records";
import type { Trail } from "./around";
import { companyIn } from "./company-contacts";
import { recordKinds } from "./kinds";
import { useKeys } from "./use-keys";

/**
 * Among all of its kind a record is looked for only in so many. Whoever opened it from a list goes
 * on in that one, however long it is.
 */
const MOST = 10_000;

type About = {
  kind: RecordKind;
  id: string;
  /** How the next one opens. */
  as: OpenIn;
  isInPeek?: boolean;
  /** The keys are for another record that is in front of this one. */
  isSilent?: boolean;
};

/**
 * "3 of 24 in Companies", with the record before and after. It is about the list from which somebody
 * opened the record, or else about the table under it, or about all of its kind.
 */
export function Stepper({ trail, ...about }: About & { trail: Trail | undefined }) {
  const { kind } = about;
  const all = <In key={`all ${kind}`} {...about} query={{ kind }} most={MOST} />;
  if (trail?.query.kind !== kind) return all;
  const { query, isOpener } = trail;
  // Whoever is not among all of them is nowhere else.
  const otherwise = (!!query.where?.length || !!query.search) && all;
  const most = isOpener ? Infinity : MOST;
  return <In key="trail" {...{ ...about, query, most, otherwise }} />;
}

function In({
  kind,
  id,
  as,
  isInPeek = false,
  isSilent = false,
  query,
  most,
  otherwise = null,
}: About & {
  query: Query;
  /** So many of the list are read to find it. */
  most: number;
  /** Stands there when it is not in the list. */
  otherwise?: ReactNode;
}) {
  const { records, open } = useSource();
  const { list, ids, count } = useList(records, query);
  const at = ids.indexOf(id);
  const company = companyIn(query);
  const [seen, setSeen] = useState<{ id: string; count: number }>();
  if (at >= 0 && count !== undefined && (seen?.id !== id || seen.count !== count))
    setSeen({ id, count });
  // One that was in the list and left it is nowhere in it, and then there are fewer.
  const hasLeft = at < 0 && seen?.id === id && count !== undefined && count < seen.count;
  const isAll = hasLeft || (count !== undefined && ids.length >= Math.min(count, most));
  // It can be far down in the list, also after a change of its name.
  useEffect(() => {
    if (at >= 0 || !isAll) void list.reach(at < 0 ? ids.length : at);
  }, [list, ids, at, isAll]);
  /** Whoever holds the key down only passes the ones on the way. */
  function step(to: number, isHeld = false) {
    const next = ids[at + to];
    if (at >= 0 && next) open(kind, next, { as, isPassed: isHeld });
  }
  const isThere = at >= 0 && !isSilent;
  useKeys(
    isThere ? { j: (isHeld) => step(1, isHeld), k: (isHeld) => step(-1, isHeld) } : {},
    isInPeek,
  );
  if (at < 0) return isAll ? otherwise : null;
  if (count === undefined || count < 2) return null;
  return (
    <div className="flex min-w-0 items-center gap-0.5 text-xs text-text-2">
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
}: { label: string; letter: string } & ComponentProps<typeof Button>) {
  return (
    <Button
      variant="tool"
      size="icon-sm"
      aria-label={label}
      aria-keyshortcuts={letter}
      title={`${label}  ${letter}`}
      focusableWhenDisabled
      {...props}
    />
  );
}

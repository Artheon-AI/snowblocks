// PROTOTYPE ONLY. How far a record is in the row it was opened from, and the way to the next one:
// "3 of 24 in Companies" in the header of its page and of the side view.
import { ChevronDown, ChevronUp } from "lucide-react";
import { useMemo } from "react";

import { go, openRecord, parseAt } from "../../nav";
import { store } from "../../state";
import { Button } from "../../ui/button";
import { crm, isOpen, kindOf, KIND_NAME, recordIn, recordsOf, useCrm, type Data } from "./model";
import { getTrail, useTrail, type Trail } from "./trail";

const isOurs = (ref: string) => /^(company|person|deal):/.test(ref);

/** The row a record stands in, with its place there. One of its own has nothing beside it. */
function rowOf(data: Data, ref: string, trail: Trail | null): (Trail & { index: number }) | null {
  const row = trail?.refs.includes(ref) ? trail : isOurs(ref) ? everyOne(data, ref) : null;
  if (!row) return null;
  const index = row.refs.indexOf(ref);
  return index === -1 || row.refs.length < 2 ? null : { ...row, index };
}

/** Opened from elsewhere, it stands among all of its kind. */
function everyOne(data: Data, ref: string): Trail {
  const kind = kindOf(ref);
  const { page: id, many } = KIND_NAME[kind];
  const own = recordIn(data, ref);
  const open = own && kind === "deal" && isOpen(data, own);
  const refs = recordsOf(data, kind)
    .filter((rec) => !open || isOpen(data, rec))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((rec) => rec.ref);
  const name = open ? "Open deals" : `${many.charAt(0).toUpperCase()}${many.slice(1)}`;
  return { name, at: `b/crm/${id}`, refs };
}

/** Show the next one of the row, in the side view if that is open and on the page otherwise. */
export function stepRecord(by: 1 | -1): boolean {
  const { at, peek } = store.get();
  const place = parseAt(at);
  const ref = peek ?? (place.kind === "block" ? place.record : undefined);
  const row = ref ? rowOf(crm(), ref, getTrail()) : null;
  const next = row?.refs[row.index + by];
  if (!next) return false;
  if (peek) openRecord(next, { beside: true, step: true });
  else go(`${at.split("/").slice(0, 3).join("/")}/${next}`, { replace: true });
  return true;
}

export function Stepper({ of: ref, page = false }: { of: string; page?: boolean }) {
  const data = useCrm();
  const trail = useTrail();
  const row = useMemo(() => rowOf(data, ref, trail), [data, ref, trail]);
  if (!row) return null;
  const where = (
    <span className="truncate px-1 tabular-nums max-sm:hidden">
      {row.index + 1} of {row.refs.length} in {row.name}
    </span>
  );
  // The arrows stay where they are while the words change: at the end of a page, first in the side
  // view.
  return (
    <div className="flex min-w-0 items-center gap-0.5 text-xs text-text-2">
      {page && where}
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Previous"
        title="Previous  K"
        disabled={row.index === 0}
        onClick={() => stepRecord(-1)}
      >
        <ChevronUp />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Next"
        title="Next  J"
        disabled={row.index === row.refs.length - 1}
        onClick={() => stepRecord(1)}
      >
        <ChevronDown />
      </Button>
      {!page && where}
    </div>
  );
}

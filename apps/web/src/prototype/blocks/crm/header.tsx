// PROTOTYPE ONLY. What the CRM puts in the header of a page: on a record how far it is in the
// row it was opened from.
import { ChevronDown, ChevronUp } from "lucide-react";
import { useMemo } from "react";

import { go, openRecord } from "../../nav";
import { useProto } from "../../state";
import { Button } from "../../ui/button";
import { isOpen, kindOf, KIND_NAME, recordIn, recordsOf, useCrm } from "./model";
import { useTrail } from "./trail";

const isOurs = (ref: string) => /^(company|person|deal):/.test(ref);

/** "3 of 24 in Companies", with the one before and after. */
export function Stepper({ of: ref, page = false }: { of: string; page?: boolean }) {
  const data = useCrm();
  const trail = useTrail();
  const at = useProto((s) => s.at);
  const row = useMemo(() => {
    if (!isOurs(ref)) return null;
    if (trail?.refs.includes(ref)) return trail;
    // Opened from elsewhere, it stands among all of its kind.
    const kind = kindOf(ref);
    const { page: id, many } = KIND_NAME[kind];
    const own = recordIn(data, ref);
    const open = own && kind === "deal" && isOpen(data, own);
    const refs = recordsOf(data, kind)
      .filter((rec) => !open || isOpen(data, rec))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((rec) => rec.ref);
    if (open) return { name: "Open deals", at: `b/crm/${id}`, refs };
    return { name: `${many.charAt(0).toUpperCase()}${many.slice(1)}`, at: `b/crm/${id}`, refs };
  }, [data, ref, trail]);
  if (!row) return null;
  const index = row.refs.indexOf(ref);
  if (index === -1 || row.refs.length < 2) return null;
  const step = (by: number) => {
    const next = row.refs[index + by];
    if (!next) return;
    if (page) go(`${at.split("/").slice(0, 3).join("/")}/${next}`);
    else openRecord(next);
  };
  return (
    <div className="flex min-w-0 items-center gap-0.5 text-xs text-text-2">
      <span className="truncate px-1 tabular-nums max-sm:hidden">
        {index + 1} of {row.refs.length} in {row.name}
      </span>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Previous"
        title="Previous  K"
        disabled={index === 0}
        onClick={() => step(-1)}
      >
        <ChevronUp />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Next"
        title="Next  J"
        disabled={index === row.refs.length - 1}
        onClick={() => step(1)}
      >
        <ChevronDown />
      </Button>
    </div>
  );
}

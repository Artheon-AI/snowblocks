import { ChevronDown, ChevronUp } from "lucide-react";
import { useEffect, useState, type ComponentProps, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { NameOf } from "@/features/records/record-link";
import { useSource } from "@/features/records/source";
import { goneFrom } from "@/features/records/way";
import type { RecordKind } from "@/lib/place";
import type { Query } from "@/sync/records/types";
import { conditionsOf } from "@/features/records/table/condition";
import { askedOf } from "@/features/records/table/chip";
import { useOrder } from "@/sync/records/use-board";
import { useFields, useShown } from "@/sync/records/use-records";
import type { Trail } from "./around";
import { companyIn } from "./company-contacts";
import { filtersOf } from "./deal-views";
import { recordKinds } from "./kinds";
import { useKeys } from "@/features/records/use-keys";

/**
 * Among all of its kind a record is looked for only in so many. Whoever opened it from a list goes
 * on in that one, however long it is.
 */
const MOST = 10_000;

type About = {
  kind: RecordKind;
  id: string;
  isInPeek?: boolean;
  /** The keys are for another record that is in front of this one. */
  isSilent?: boolean;
};

/**
 * "3 of 24 in Companies", with the record before and after. It is about the list from which somebody
 * opened the record, or else about the table under it, or about all of its kind. Of deals those that
 * are open stand together, and one that is closed is among all.
 */
export function Stepper({ trail, ...about }: About & { trail: Trail | undefined }) {
  const { kind, id } = about;
  const { records } = useSource();
  const { fields } = useFields(records, kind);
  const { among = "", views } = recordKinds[kind];
  const some = views?.[among];
  const everyone = <In key={`all ${kind}`} {...about} query={{ kind }} most={MOST} />;
  function around() {
    if (!some) return everyone;
    if (!fields) return null;
    const where = conditionsOf(filtersOf(some.where, fields), (field) =>
      askedOf(records, kind, field),
    );
    return (
      <In
        key={among}
        {...{ ...about, query: { kind, where } }}
        view={among}
        most={MOST}
        otherwise={everyone}
      />
    );
  }
  const all = around();
  if (trail?.query.kind !== kind) return all;
  const { query, view, fixed, isOpener } = trail;
  if (fixed) return fixed.ids.includes(id) ? <Steps {...{ ...about, ...fixed, view }} /> : all;
  // Whoever is not among all of them is nowhere else.
  const otherwise = (!!query.where?.length || !!query.any?.length || !!query.search) && all;
  const most = isOpener ? Infinity : MOST;
  return <In key="trail" {...{ ...about, query, view, most, otherwise }} />;
}

function In({
  query,
  view,
  most,
  otherwise = null,
  ...about
}: About & {
  query: Query;
  view?: string | undefined;
  /** So many of the list are read to find it. */
  most: number;
  /** Stands there when it is not in the list. */
  otherwise?: ReactNode;
}) {
  const { id } = about;
  const { records } = useSource();
  const { list, ids, count } = useOrder(records, query);
  const at = ids.indexOf(id);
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
  if (at < 0) return isAll ? otherwise : null;
  return <Steps {...{ ...about, ids, count, view }} company={companyIn(query)} />;
}

function Steps({
  kind,
  id,
  isInPeek = false,
  isSilent = false,
  ids,
  count,
  company,
  view,
}: About & {
  ids: string[];
  count: number | undefined;
  /** The one whose contacts these are. */
  company?: string | undefined;
  /** The view of the kind that lists them. */
  view?: string | undefined;
}) {
  const { records, open, beside } = useSource();
  const { many, views } = recordKinds[kind];
  const at = ids.indexOf(id);
  useShown(
    records,
    [ids[at - 1], ids[at + 1]].flatMap((one) => one ?? []),
  );
  function step(by: 1 | -1) {
    // One that is in the trash since still has its row in a table where somebody works.
    let next = at + by;
    while (ids[next] && goneFrom(records, ids[next]!)) next += by;
    if (ids[next]) (isInPeek ? beside : open)(kind, ids[next]!, { isNext: true });
  }
  const [down, up] = [() => step(1), () => step(-1)];
  const arrows = isInPeek && { arrowdown: down, arrowup: up };
  useKeys(isSilent ? {} : { j: down, k: up, ...arrows }, isInPeek);
  if (count === undefined || count < 2) return null;
  const place = (
    <span className="truncate px-1 tabular-nums max-sm:hidden">
      {(at + 1).toLocaleString("en")} of {count.toLocaleString("en")} in{" "}
      {company ? <NameOf id={company} /> : (views?.[view ?? ""]?.name ?? many)}
    </span>
  );
  return (
    <div className="flex min-w-0 items-center gap-0.5 text-xs text-text-2">
      {!isInPeek && place}
      <Step label="Previous" letter="K" disabled={at === 0} onClick={up}>
        <ChevronUp aria-hidden />
      </Step>
      <Step label="Next" letter="J" disabled={at >= ids.length - 1} onClick={down}>
        <ChevronDown aria-hidden />
      </Step>
      {isInPeek && place}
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

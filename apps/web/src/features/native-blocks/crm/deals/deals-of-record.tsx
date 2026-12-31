import { ContextMenu } from "@base-ui/react/context-menu";

import { menuSurface, MenuSurface } from "@/components/menu";
import { Button } from "@/components/ui/button";
import { counted, wholeSum, withoutRate } from "@/features/native-blocks/crm/board/words";
import { OpenItems } from "@/features/records/open-items";
import { RecordLines } from "@/features/records/record-lines";
import { NameOf, useRecordLink } from "@/features/records/record-link";
import { RecordMark } from "@/features/records/record-mark";
import { useSource } from "@/features/records/source";
import { Value } from "@/features/records/value";
import { readMoney, sayAmount, sayWhole, totalOf } from "@/lib/amounts";
import type { RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import type { Sums } from "@/sync/records/list";
import type { Query } from "@/sync/records/types";
import { useCell, useColumn, useOf } from "@/sync/records/use-records";
import { Plus } from "lucide-react";
import { useCrm } from "@/features/native-blocks/crm/around";
import { NextStepOf } from "@/features/native-blocks/crm/tasks/step-says";
import { withRecord } from "./deal-draft";
import { useDealsOf } from "./deals-of";

type Of = { kind: RecordKind; id: string };

/** How many a company or a contact has, open and closed. Nothing while nobody knows, and for none. */
export function DealCount({ kind, id }: Of) {
  const { count } = useDealsOf(kind, id);
  if (!count) return null;
  return <span className="text-xs font-normal text-text-3 tabular-nums">{counted(count)}</span>;
}

export const sumOf = (sums: Sums | undefined) => (sums ? sayWhole(sums.total, sums.currency) : "");

/** The deals of a company, or those that a contact is in. The open ones stand first. */
export function DealsOfRecord({ kind, id }: Of) {
  const { open, closed, isKnown, count, failed, retry } = useDealsOf(kind, id);
  const says = () => {
    if (!isKnown) return "Loading deals…";
    if (!count) return "No deals yet";
    return open!.count ? `${counted(open!.count)} open, ${sumOf(open!.sums)}` : "None open";
  };
  const missing = isKnown && open!.sums ? withoutRate(open!.sums) : "";
  return (
    <div className="@container flex flex-col">
      <div className="flex min-h-[calc(var(--ctl-sm)+var(--space-2))] items-center justify-between gap-2 pb-(--space-2)">
        {failed ? (
          <>
            <p role="alert">Could not load the deals</p>
            <Button variant="outline" size="sm" className="max-sm:h-11" onClick={retry}>
              Retry
            </Button>
          </>
        ) : (
          <p
            role="status"
            title={open?.count && open.sums ? wholeSum(open.sums) : undefined}
            className="text-text-2 tabular-nums"
          >
            {says()}
            {missing && `, ${missing}`}
          </p>
        )}
        <NewDealWith {...{ kind, id }} />
      </div>
      {isKnown &&
        [open!, closed!].map(
          (some, at) =>
            some.count! > 0 && (
              // The line under the last open one is there already.
              <div key={at} className={cn(at > 0 && !!open!.count && "[&>ul]:border-t-0")}>
                <RecordLines
                  label={at ? "Closed deals" : "Open deals"}
                  list={some.list}
                  ids={some.ids}
                  length={some.count!}
                  height="h-(--item-h)"
                  line={(deal) => <DealLine id={deal} from={some.list.query} />}
                />
              </div>
            ),
        )}
    </div>
  );
}

/** Adds one with this company, or with this contact and their company. */
function NewDealWith({ kind, id }: Of) {
  const { records } = useSource();
  const { add } = useCrm();
  const isGone = useOf(records, id, () => !!records.get(id)?.trashed_at);
  if (!add || isGone) return null;
  return (
    <Button
      variant="outline"
      size="sm"
      className="max-sm:h-11"
      onClick={() => add("deal", withRecord(records, kind, id))}
    >
      <Plus aria-hidden /> New deal
    </Button>
  );
}

/** One deal by its name, its stage and its value. */
export function DealLine({ id, from }: { id: string; from: Query }) {
  const { records } = useSource();
  const at = { kind: "deal", id };
  const name = useOf(records, id, () => records.called(id));
  const stage = useColumn(records, { ...at, column: "stage" });
  const inStage = useCell(records, { ...at, column: "stage" }).text;
  const money = useColumn(records, { ...at, column: "value" });
  const read = readMoney(useCell(records, { ...at, column: "value" }).text);
  const link = useRecordLink("deal", id, { from });
  const [ours] = money?.is.type === "money" ? money.is.currencies : [];
  const value =
    typeof read === "string" ? sayAmount("0", ours) : sayAmount(totalOf(read), read.currency);
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger
        render={
          <a
            {...link}
            className="flex h-full items-center gap-(--space-2-5) py-1 -outline-offset-2 hover:bg-(--wash-hover) data-popup-open:bg-(--wash-hover)"
          />
        }
      >
        <RecordMark kind="deal" name={name} className="size-7" />
        <span className="flex min-w-0 flex-1 flex-col">
          <NameOf id={id} className="truncate font-medium" />
          <span className="flex min-w-0 items-center gap-2 text-text-2">
            {stage && (
              <span className="flex shrink-0">
                <Value is={stage.is} text={inStage} />
              </span>
            )}
            <NextStepOf {...{ id }} className="truncate text-text-3" />
          </span>
        </span>
        {name !== undefined && <span className="shrink-0 tabular-nums">{value}</span>}
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Positioner collisionPadding={8} className="z-50">
          <MenuSurface className={cn(menuSurface, "w-52 outline-none")}>
            <OpenItems kind="deal" {...{ id, from }} />
          </MenuSurface>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

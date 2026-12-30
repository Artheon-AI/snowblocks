import { Toast } from "@base-ui/react/toast";
import { X } from "lucide-react";
import { useMemo } from "react";

import { Button } from "@/components/ui/button";
import { withoutRate } from "@/features/native-blocks/crm/board/words";
import { NameOf } from "@/features/records/record-link";
import { isTrashed, useSource } from "@/features/records/source";
import { sayAmount, sayMoney, totalOf } from "@/lib/amounts";
import { dayIn, daysBetween } from "@/lib/days";
import type { Act } from "@/sync/records/act";
import type { Follows } from "@/sync/records/types";
import type { RecordsOfPage } from "@/sync/records/records";
import { textsOf } from "@/sync/records/columns";
import { idsOf } from "@/sync/records/steps";
import { useSeen, useShown } from "@/sync/records/use-records";
import { inDays, type Standing } from "./days";

/** The company that a save made a customer. Nothing else follows from a deal. */
export const customerIn = (follows: Follows[] = []) =>
  follows.find(({ fields }) => fields.includes("status"))?.id;

/**
 * Whether an act is a win of all that it is about, which has a message of its own. A deal can be won
 * from the start, when somebody enters it afterwards.
 */
export function isWin(records: RecordsOfPage, { does, what, state, change, kept, stands }: Act) {
  if (state !== "done" || !change || kept) return false;
  const to = does === "move" && what.did === "moved" ? what.to : does === "add" && stands;
  const is = records.column({ kind: "deal", column: "stage" })?.is;
  return !!to && is?.type === "choice" && is.options.find(({ id }) => id === to)?.means === "won";
}

/** Who said yes, to how much and after how long. */
export function WonCard({ act }: { act: Act }) {
  const { records, canEdit, zone } = useSource();
  const { close } = Toast.useToastManager();
  const { what, change, follows, sums } = act;
  const ids = idsOf(what);
  const [id = "", ...others] = ids;
  const deal = useSeen(records, id) as Standing | undefined;
  const isOne = !others.length;
  const linked = (field: string) =>
    deal && isOne
      ? textsOf(deal, field).find(
          (one) => !isTrashed(records, records.column({ kind: "deal", column: field })!.is, one),
        )
      : undefined;
  const who = linked("company") ?? linked("contacts") ?? id;
  const customer = isOne && customerIn(follows);
  const shown = [id, who, customer].filter(Boolean).join(" ");
  useShown(
    records,
    useMemo(() => shown.split(" "), [shown]),
  );
  const { closed, created_at: added, value } = isOne ? (deal ?? {}) : {};
  const days = closed && added ? daysBetween(dayIn(new Date(added), zone), closed) : 0;
  const total = value ? totalOf(value) : "0";
  const worth = isOne
    ? Number(total) > 0 && sayAmount(total, value!.currency)
    : sums && Number(sums.total) > 0 && sayAmount(sums.total, sums.currency);
  const without = !isOne && sums && withoutRate(sums);
  return (
    <Toast.Content className="surface-pop relative ml-auto flex w-89 max-w-full gap-(--space-3) rounded-xl p-(--space-4) text-sm max-sm:w-full">
      <Tick />
      <div className="flex min-w-0 flex-1 flex-col gap-(--space-3)">
        <div className="flex flex-col gap-0.5 pr-6">
          <Toast.Title render={<p />} className="font-semibold text-pretty wrap-anywhere">
            {isOne ? (
              <>
                <NameOf id={who} missing="Somebody" /> said yes
              </>
            ) : (
              `${ids.length.toLocaleString("en")} deals won`
            )}
          </Toast.Title>
          {worth && (
            <p
              className="type-title text-2xl tabular-nums"
              title={isOne ? sayMoney(value!) : undefined}
            >
              {worth}
            </p>
          )}
          {(days > 0 || customer || without) && (
            <Toast.Description className="text-pretty wrap-anywhere text-text-2">
              {days > 0 && `After ${inDays(days)}. `}
              {customer && <IsCustomer id={customer} />}
              {without}
            </Toast.Description>
          )}
        </div>
        {canEdit && change && (
          <div className="flex flex-wrap gap-1.5">
            <Button
              variant="ghost"
              size="sm"
              className="text-foreground max-sm:h-11"
              onClick={() => {
                close(act.id);
                records.undo(change, what);
              }}
            >
              Undo
            </Button>
          </div>
        )}
      </div>
      <Toast.Close
        aria-label="Close"
        className="absolute top-2 right-2 grid size-7 place-items-center rounded-md text-icon hover:bg-(--wash-on) hover:text-foreground max-sm:top-0 max-sm:right-0 max-sm:size-11"
      >
        <X aria-hidden className="size-3.5" />
      </Toast.Close>
    </Toast.Content>
  );
}

/** What a win made of the company. */
export const IsCustomer = ({ id }: { id: string }) => (
  <>
    <NameOf {...{ id }} missing="The company" /> is a customer now.
  </>
);

/** Draws itself once. */
const Tick = () => (
  <svg viewBox="0 0 36 36" className="size-9 shrink-0" aria-hidden>
    <path
      d="M18 1a17 17 0 1 1 0 34 17 17 0 0 1 0-34Z"
      className="origin-center tick-ring fill-mark-green"
    />
    <path
      d="m11 18.5 5 5L25.5 13"
      pathLength={1}
      strokeDasharray={1}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="tick-line fill-none stroke-background stroke-[2.75]"
    />
  </svg>
);

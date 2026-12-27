// PROTOTYPE ONLY. The contacts and deals of a record. On a page they are the same table as
// everywhere, and in a narrow panel short lines.
import { Plus, X } from "lucide-react";
import { useState } from "react";

import { openRecord } from "../../../nav";
import { Button } from "../../../ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "../../../ui/popover";
import { openWindow } from "../actions";
import { around } from "../derive";
import { OptionMark, RecordMark } from "../marks";
import { setField, stageOf, type Data, type Kind, type Rec, type Value } from "../model";
import { PickRecord } from "../pickers";
import { euro, total } from "../schema";

const refsOf = (value: Value): string[] => (Array.isArray(value) ? value : []);

function AddContact({ rec }: { rec: Rec }) {
  const [open, setOpen] = useState(false);
  if (rec.kind !== "deal")
    return (
      <Button
        variant="outline"
        size="sm"
        onClick={() => openWindow("new-contact", { values: { company: rec.ref } })}
      >
        <Plus data-icon="inline-start" />
        New contact
      </Button>
    );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant="outline" size="sm" />}>
        <Plus data-icon="inline-start" />
        Add a contact
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-1">
        <PickRecord
          kind="person"
          many
          value={refsOf(rec.values.contacts)}
          onPick={(refs) => setField(rec.ref, "contacts", refs)}
        />
      </PopoverContent>
    </Popover>
  );
}

export function RelatedLine({
  data,
  rec,
  onRemove,
}: {
  data: Data;
  rec: Rec;
  onRemove?: (() => void) | undefined;
}) {
  const stage = stageOf(data, rec.values.stage);
  return (
    <li className="group/related relative flex items-center border-b border-hair hover:bg-(--wash-hover)">
      <button
        type="button"
        onClick={() => openRecord(rec.ref)}
        className="flex min-h-(--item-h) min-w-0 flex-1 items-center gap-(--space-2-5) py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <RecordMark rec={rec} size="md" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-medium">{rec.name}</span>
          <span className="truncate text-text-2">
            {rec.kind === "deal"
              ? stage && <OptionMark option={stage} />
              : String(rec.values.title ?? "")}
          </span>
        </span>
        {rec.kind === "deal" ? (
          <span className="shrink-0 tabular-nums">{euro(total(rec.values.value))}</span>
        ) : (
          <span className="max-w-[45%] shrink-0 truncate text-text-2 @max-md:hidden">
            {String(rec.values.email ?? "")}
          </span>
        )}
      </button>
      {onRemove && (
        <button
          type="button"
          aria-label={`Take ${rec.name} off the deal`}
          onClick={onRemove}
          className="ml-1 grid size-6 shrink-0 place-items-center rounded-md text-icon opacity-0 outline-none group-hover/related:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-3.5" />
        </button>
      )}
    </li>
  );
}

export function Related({
  data,
  rec,
  kind,
}: {
  data: Data;
  rec: Rec;
  kind: Exclude<Kind, "company">;
}) {
  const near = around(data, rec.ref);
  const list = kind === "person" ? near.contacts : near.deals;
  const open = near.deals.filter((deal) => !stageOf(data, deal.values.stage)?.end);
  const company = rec.kind === "company" ? rec.ref : rec.values.company;
  return (
    <div className="@container flex flex-col">
      <div className="flex items-center justify-between pb-(--space-2)">
        <span className="text-text-2">
          {list.length === 0
            ? kind === "person"
              ? "No contacts yet"
              : "No deals yet"
            : kind === "person"
              ? `${String(list.length)} ${list.length === 1 ? "contact" : "contacts"}`
              : `${String(open.length)} open, ${euro(open.reduce((sum, deal) => sum + total(deal.values.value), 0))}`}
        </span>
        {kind === "person" ? (
          <AddContact rec={rec} />
        ) : (
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              openWindow("new-deal", {
                values: {
                  ...(company ? { company } : {}),
                  ...(rec.kind === "person" ? { contacts: [rec.ref] } : {}),
                },
              })
            }
          >
            <Plus data-icon="inline-start" />
            New deal
          </Button>
        )}
      </div>
      <ul className="border-t border-hair">
        {list.map((one) => (
          <RelatedLine
            key={one.ref}
            data={data}
            rec={one}
            onRemove={
              rec.kind === "deal"
                ? () =>
                    setField(
                      rec.ref,
                      "contacts",
                      refsOf(rec.values.contacts).filter((ref) => ref !== one.ref),
                    )
                : undefined
            }
          />
        ))}
      </ul>
    </div>
  );
}

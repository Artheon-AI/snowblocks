// PROTOTYPE ONLY. The contacts and deals of a record. On a page they are the same table as
// everywhere, and in a narrow panel short lines.
import { Plus, X } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

import { openRecord } from "../../../nav";
import { Button } from "../../../ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "../../../ui/context-menu";
import { Popover, PopoverContent, PopoverTrigger } from "../../../ui/popover";
import { openWindow, told } from "../actions";
import { agoLabel } from "../dates";
import { around, nextStep } from "../derive";
import { OptionMark, RecordMark } from "../marks";
import { companiesOf, titleAt } from "../many";
import {
  recordIn,
  setField,
  setRole,
  stageOf,
  type Data,
  type Kind,
  type Rec,
  type Value,
} from "../model";
import { OpenItems } from "../open-items";
import { Pick, PickRecord } from "../pickers";
import { euro, ours, price } from "../schema";

const refsOf = (value: Value): string[] => (Array.isArray(value) ? value : []);

function AddContact({ rec }: { rec: Rec }) {
  const [open, setOpen] = useState(false);
  if (rec.kind !== "deal")
    return (
      <Button
        data-changes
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
      <PopoverTrigger render={<Button data-changes variant="outline" size="sm" />}>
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

/** What a contact does in this deal: decides, signs, uses it. */
function Role({ data, deal, contact }: { data: Data; deal: Rec; contact: Rec }) {
  const [open, setOpen] = useState(false);
  const role = deal.roles?.[contact.ref];
  const { roles } = data.config.all;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={`What ${contact.name} does in the deal`}
            className={cn(
              "flex h-(--ctl-xs) w-28 shrink-0 @max-sm:w-auto items-center gap-1 rounded-md px-1.5 text-text-2 outline-none hover:bg-(--wash-on) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-(--wash-on)",
              !role &&
                "text-text-3 opacity-0 group-focus-within/related:opacity-100 group-hover/related:opacity-100 aria-expanded:opacity-100 pointer-coarse:opacity-100",
            )}
          />
        }
      >
        <span className="truncate">
          {roles.find((one) => one.id === role)?.name ?? "Add a role"}
        </span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-48 p-1">
        <Pick
          choices={roles.map((one) => ({ id: one.id, name: one.name }))}
          value={role ? [role] : []}
          clear="No role"
          onPick={([id]) => {
            setRole(deal.ref, contact.ref, id ?? null);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

export function RelatedLine({
  data,
  rec,
  beside,
  onRemove,
}: {
  data: Data;
  rec: Rec;
  /** The page it stands on, so that it says what is different. */
  beside?: Rec;
  onRemove?: (() => void) | undefined;
}) {
  const stage = stageOf(data, rec.values.stage);
  const step = rec.kind === "deal" && !stage?.end ? nextStep(data, rec.ref) : undefined;
  const { last } = around(data, rec.ref);
  // What they do there, and in a deal the name of another company than the deal's.
  const at = beside?.kind === "company" ? beside.ref : String(beside?.values.company ?? "");
  const known = companiesOf(rec).includes(at);
  const elsewhere =
    beside?.kind === "deal" && !known
      ? recordIn(data, String(rec.values.company ?? ""))?.name
      : undefined;
  const title = [known ? titleAt(rec, at) : String(rec.values.title ?? ""), elsewhere]
    .filter(Boolean)
    .join(" at ");
  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={
          <li className="group/related flex items-center gap-1 border-b border-hair hover:bg-(--wash-hover) data-popup-open:bg-(--wash-hover)" />
        }
      >
        <button
          type="button"
          onClick={(event) => openRecord(rec.ref, { newTab: event.metaKey || event.ctrlKey })}
          className="flex min-h-(--item-h) min-w-0 flex-1 items-center gap-(--space-2-5) py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <RecordMark rec={rec} size="md" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate font-medium">{rec.name}</span>
            <span className="flex min-w-0 items-center gap-2 text-text-2">
              {rec.kind === "deal" ? (
                <>
                  {stage && <OptionMark option={stage} className="shrink-0" />}
                  {step && <span className="truncate text-text-3">{step.title}</span>}
                </>
              ) : (
                <span className="truncate">
                  {title || String(rec.values.email ?? "") || "No job title"}
                </span>
              )}
            </span>
          </span>
          {rec.kind === "deal" ? (
            <span className="shrink-0 tabular-nums">{price(rec.values.value)}</span>
          ) : (
            <span className="shrink-0 text-xs text-text-3 @max-sm:hidden" title="Last contact">
              {last ? agoLabel(last) : ""}
            </span>
          )}
        </button>
        {beside?.kind === "deal" && rec.kind === "person" && (
          <Role data={data} deal={beside} contact={rec} />
        )}
        {onRemove && (
          <button
            type="button"
            aria-label={`Remove ${rec.name} from the deal`}
            title="Remove from the deal"
            onClick={onRemove}
            className="grid size-(--ctl-xs) shrink-0 place-items-center rounded-md text-icon opacity-0 outline-none group-focus-within/related:opacity-100 group-hover/related:opacity-100 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:opacity-100"
          >
            <X className="size-3.5" />
          </button>
        )}
      </ContextMenuTrigger>
      <ContextMenuContent className="w-52">
        <ContextMenuGroup>
          <OpenItems of={rec.ref} />
        </ContextMenuGroup>
        {onRemove && (
          <>
            <ContextMenuSeparator data-changes />
            <ContextMenuItem data-changes onClick={onRemove}>
              <X /> Remove from the deal
            </ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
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
  const over = near.deals.filter((deal) => stageOf(data, deal.values.stage)?.end);
  const shown = kind === "person" ? list : [...open, ...over];
  const company = rec.kind === "company" ? rec.ref : rec.values.company;
  return (
    <div className="@container flex flex-col">
      <div className="flex min-h-(--ctl-sm) items-center justify-between pb-(--space-2)">
        <span className="text-text-2">
          {list.length === 0
            ? kind === "person"
              ? "No contacts yet"
              : "No deals yet"
            : kind === "person"
              ? `${String(list.length)} ${list.length === 1 ? "contact" : "contacts"}`
              : open.length
                ? `${String(open.length)} open, ${euro(open.reduce((sum, deal) => sum + ours(deal.values.value), 0))}`
                : "None open"}
        </span>
        {kind === "person" ? (
          <AddContact rec={rec} />
        ) : (
          <Button
            data-changes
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
      {list.length > 0 && (
        <ul className="border-t border-hair">
          {shown.map((one) => (
            <RelatedLine
              key={one.ref}
              data={data}
              rec={one}
              beside={rec}
              onRemove={
                rec.kind === "deal"
                  ? () =>
                      told(
                        `${one.name} removed from the deal`,
                        setField(
                          rec.ref,
                          "contacts",
                          refsOf(rec.values.contacts).filter((ref) => ref !== one.ref),
                        ),
                      )
                  : undefined
              }
            />
          ))}
        </ul>
      )}
    </div>
  );
}

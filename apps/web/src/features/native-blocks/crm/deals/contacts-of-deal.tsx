import { ContextMenu } from "@base-ui/react/context-menu";
import { Plus, X } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { MenuItem, MenuRule, menuSurface, MenuSurface } from "@/components/menu";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useSay } from "@/features/records/messages";
import { needsYou, Notice } from "@/features/records/notice";
import { OpenItems } from "@/features/records/open-items";
import { hiddenIn, PickMany } from "@/features/records/picker";
import { NameOf, useRecordLink } from "@/features/records/record-link";
import { NewMark, RecordMark } from "@/features/records/record-mark";
import { useShownLines, useSource, wordsOf } from "@/features/records/source";
import { goOnHere } from "@/lib/focus";
import { cn } from "@/lib/utils";
import { cellOf, linesOf } from "@/sync/records/columns";
import { newName } from "@/sync/records/newcomers";
import type { Column } from "@/sync/records/types";
import { useCell, useColumn, useFields, useOf, useShown } from "@/sync/records/use-records";

/** The cell with everybody who is in a deal. */
const everyone = (deal: string) => ({ kind: "deal", id: deal, column: cellOf.all("contacts") });

/** Those who are in a deal, also whoever this person ticked just now, without those in the trash. */
export function useContactsOf(deal: string) {
  const { records } = useSource();
  const at = everyone(deal);
  const column = useColumn(records, at);
  const { text } = useCell(records, at);
  const ids = useShownLines(column?.is ?? { type: "link", kind: "contact" }, text);
  useShown(records, ids);
  return ids;
}
export function DealContactCount({ deal }: { deal: string }) {
  const { length } = useContactsOf(deal);
  if (!length) return null;
  return <span className="text-xs font-normal text-text-3 tabular-nums">{length}</span>;
}

/** Everybody who is in a deal, with what each of them does there. */
export function ContactsOfDeal({ deal }: { deal: string }) {
  const { records, canEdit } = useSource();
  const say = useSay();
  const at = everyone(deal);
  const cell = useCell(records, at);
  const column = useColumn(records, at);
  const ids = useContactsOf(deal);
  const { fields, failed } = useFields(records, "contact");
  const box = useRef<HTMLDivElement>(null);
  /** The place of the line that somebody took away with the keyboard in it. */
  const left = useRef<number>(undefined);
  useLayoutEffect(() => {
    if (left.current === undefined) return;
    const lines = box.current!.querySelectorAll<HTMLElement>("li a");
    goOnHere(lines[Math.min(left.current, lines.length - 1)] ?? box.current);
    left.current = undefined;
  }, [ids]);
  async function remove(id: string) {
    const { company } = records.seen(deal) as { company?: string | null };
    const all = linesOf(records.cell(at).text);
    // A deal of nobody would be found nowhere.
    if (!company && all.length === 1) return say(records.together(at) ?? "");
    const name = records.called(id) ?? "";
    left.current = ids.indexOf(id);
    const its = { ...at, column: cellOf.value("contacts", id) };
    records.set(its, "");
    await records.settled(deal);
    if (records.cell(its).state) return;
    say(`${name} removed from the deal`, { isChange: true });
  }
  if (!fields)
    return failed ? (
      <div role="alert" className="flex items-center justify-between gap-2">
        <p>Could not load the contacts</p>
        <Button
          variant="outline"
          size="sm"
          className="max-sm:h-11"
          onClick={() => void records.learn("contact")}
        >
          Retry
        </Button>
      </div>
    ) : (
      <p role="status" className="text-text-2">
        Loading contacts…
      </p>
    );
  return (
    <div ref={box} tabIndex={-1} className="@container flex flex-col outline-none">
      <div className="flex min-h-[calc(var(--ctl-sm)+var(--space-2))] items-center justify-between gap-2 pb-(--space-2)">
        <p role="status" className="text-text-2 tabular-nums">
          {ids.length
            ? `${String(ids.length)} ${ids.length === 1 ? "contact" : "contacts"}`
            : "No contacts yet"}
        </p>
        {canEdit && column && <AddContact {...{ deal, column, ids }} />}
      </div>
      {column && needsYou(cell) && (
        <Problem>
          <Notice {...{ at, cell, column }} done={() => goOnHere(box.current)} />
        </Problem>
      )}
      {ids.length > 0 && (
        <ul aria-label="Contacts" className="border-t border-hair">
          {ids.map((id) => (
            <ContactOfDeal
              key={id}
              {...{ deal, id }}
              remove={canEdit ? () => void remove(id) : undefined}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
const Problem = ({ children }: { children: ReactNode }) => (
  <div className="my-(--space-2) rounded-lg border border-hair-2 bg-(--wash) p-(--space-2-5)">
    {children}
  </div>
);

/** A list in which everybody of the deal is ticked. What somebody ticks is saved as they leave it. */
function AddContact({ deal, column, ids }: { deal: string; column: Column; ids: string[] }) {
  const { records } = useSource();
  const [isOpen, setOpen] = useState(false);
  const at = everyone(deal);
  const hidden = hiddenIn(records, at);
  const field = records.fields("deal")?.find((one) => one.field === column.of);
  const most = (field?.most ?? 0) - hidden.length;
  return (
    <Popover
      open={isOpen}
      onOpenChange={(open) => {
        setOpen(open);
        if (!open) records.leave(at);
      }}
    >
      <PopoverTrigger render={<Button variant="outline" size="sm" className="max-sm:h-11" />}>
        <Plus aria-hidden /> Add a contact
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Contacts" className="w-64">
        <PickMany
          sets
          {...{ most }}
          is={column.is}
          label="Contacts"
          full={`${String(most)} are the most.`}
          value={ids}
          pick={(next) => records.type(at, [...hidden, ...next].join("\n"))}
        />
      </PopoverContent>
    </Popover>
  );
}

/** What they are at the company of the deal, or at their own one with its name. */
function useTitle(deal: string, id: string) {
  const { records } = useSource();
  const at = { kind: "contact", id };
  const company = useCell(records, { kind: "deal", id: deal, column: "company" }).text;
  const works = useCell(records, { ...at, column: cellOf.all("companies") }).text;
  const isThere = !!company && linesOf(works).includes(company);
  const title = useCell(records, {
    ...at,
    column: cellOf.part("companies.job_title", isThere ? company : ""),
  }).text;
  const own = useCell(records, { ...at, column: "main_company" }).text;
  const elsewhere = useOf(records, own, () => (isThere || !own ? undefined : records.called(own)));
  const email = useCell(records, { ...at, column: "emails" }).text;
  return [title, elsewhere].filter(Boolean).join(" at ") || email || "No job title";
}

/** One contact of a deal, whose page a press opens, and what they do in the deal. */
export function ContactOfDeal({
  deal,
  id,
  remove,
}: {
  deal: string;
  id: string;
  /** Takes them out of the deal, where somebody may do that. */
  remove?: (() => void) | undefined;
}) {
  const { records } = useSource();
  const name = useOf(records, id, () => records.called(id));
  const title = useTitle(deal, id);
  const link = useRecordLink("contact", id);
  const role = { kind: "deal", id: deal, column: cellOf.part("contacts.role", id) };
  const cell = useCell(records, role);
  const column = useColumn(records, role);
  // They have no page before they are saved.
  const isNew = newName(id) !== undefined;
  const line = "flex min-h-(--item-h) min-w-0 flex-1 items-center gap-(--space-2-5) py-1";
  if (isNew)
    return (
      <li className="flex border-b border-hair">
        <span className={line}>
          <span className="grid size-7 shrink-0 place-items-center">
            <NewMark kind="contact" />
          </span>
          <span className="truncate font-medium">{newName(id)}</span>
        </span>
      </li>
    );
  return (
    <li className="border-b border-hair">
      <ContextMenu.Root>
        <ContextMenu.Trigger
          render={
            <div className="group/related flex items-center gap-1 hover:bg-(--wash-hover) data-popup-open:bg-(--wash-hover)" />
          }
        >
          <a {...link} className={cn(line, "-outline-offset-2")}>
            <RecordMark kind="contact" name={name} className="size-7 text-xs" />
            <span className="flex min-w-0 flex-1 flex-col">
              <NameOf id={id} className="truncate font-medium" />
              <span className="truncate text-text-2">{name !== undefined && title}</span>
            </span>
          </a>
          {column && <Role {...{ deal, id, name, column }} text={cell.text} />}
          {remove && (
            <button
              type="button"
              aria-label={`Remove ${name ?? "this contact"} from the deal`}
              title="Remove from the deal"
              onClick={remove}
              className="grid size-(--ctl-xs) shrink-0 place-items-center rounded-md text-icon opacity-0 group-focus-within/related:opacity-100 group-hover/related:opacity-100 hover:text-foreground max-sm:size-9 pointer-coarse:size-11 pointer-coarse:opacity-100"
            >
              <X aria-hidden className="size-3.5" />
            </button>
          )}
        </ContextMenu.Trigger>
        <ContextMenu.Portal>
          <ContextMenu.Positioner collisionPadding={8} className="z-50">
            <MenuSurface className={cn(menuSurface, "w-52 outline-none")}>
              <OpenItems kind="contact" id={id} />
              {remove && (
                <>
                  <MenuRule />
                  <MenuItem onClick={remove}>
                    <X aria-hidden /> Remove from the deal
                  </MenuItem>
                </>
              )}
            </MenuSurface>
          </ContextMenu.Positioner>
        </ContextMenu.Portal>
      </ContextMenu.Root>
      {column && needsYou(cell) && (
        <Problem>
          <Notice {...{ cell, column }} at={role} done={() => {}} />
        </Problem>
      )}
    </li>
  );
}

/** What a contact does in a deal: decides, signs, uses it. */
function Role({
  deal,
  id,
  name = "this contact",
  column,
  text,
}: {
  deal: string;
  id: string;
  name: string | undefined;
  column: Column;
  /** The option that it is now. */
  text: string;
}) {
  const source = useSource();
  const { records, canEdit } = source;
  const [isOpen, setOpen] = useState(false);
  const said = wordsOf(source, column.is, text);
  const look = "flex h-(--ctl-xs) w-28 shrink-0 items-center px-1.5 text-text-2 @max-sm:w-auto";
  if (!canEdit) return said ? <span className={look}>{said}</span> : null;
  return (
    <Popover open={isOpen} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={`What ${name} does in the deal${said ? `: ${said}` : ""}`}
        className={cn(
          look,
          "gap-1 rounded-md hover:bg-(--wash-on) hover:text-foreground aria-expanded:bg-(--wash-on) max-sm:h-9 pointer-coarse:h-11",
          !said &&
            "text-text-3 opacity-0 group-focus-within/related:opacity-100 group-hover/related:opacity-100 aria-expanded:opacity-100 pointer-coarse:opacity-100",
        )}
      >
        <span className="truncate">{said || "Add a role"}</span>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label={`What ${name} does in the deal`} className="w-48">
        <PickMany
          sets
          is={column.is}
          label="Role"
          // Another one takes the place of the one that is ticked.
          most={2}
          value={text ? [text] : []}
          nothing={text ? "No role" : undefined}
          pick={(next) => {
            setOpen(false);
            // Whoever chooses the role that is there keeps it. "No role" leaves it ticked.
            if (!next.length) return;
            const one = next.find((role) => role !== text) ?? "";
            records.set({ kind: "deal", id: deal, column: cellOf.part("contacts.role", id) }, one);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

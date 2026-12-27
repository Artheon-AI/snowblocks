// PROTOTYPE ONLY. The facts of a record, each changed where it stands, then its lists and what
// other blocks have about it.
import { Bot, List as ListIcon, Plus, X } from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { KNOWN_BLOCKS } from "../../../data";
import { go, openRecord, useLinked } from "../../../nav";
import { typeLabel } from "../../../pages/record-data";
import { BlockIcon } from "../../../shared/identity";
import { Button } from "../../../ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "../../../ui/popover";
import { openWindow, told } from "../actions";
import { NOW } from "../dates";
import { around, valueOf, type Row } from "../derive";
import { AddField } from "../field-form";
import { Fact } from "../fields";
import { manyOf } from "../many";
import {
  addToList,
  blank,
  removeFromList,
  stageOf,
  type Data,
  type Field,
  type Rec,
} from "../model";
import { Pick } from "../pickers";
import { fieldAt, fieldsOf, total } from "../schema";
import { changesOf, FieldMenu } from "./field-history";
import { addWords, Several } from "./several";

const QUIET =
  "self-start rounded-sm py-1 text-text-3 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";

/** What stands at the top of the page already, or in its tabs. */
const ELSEWHERE = new Set([
  "name",
  "about",
  "step",
  "last",
  "next",
  "strength",
  "weighted",
  "days",
]);
/** These always show, so that somebody sees they are missing. */
const ALWAYS: Record<Rec["kind"], string[]> = {
  company: ["status", "owner", "domain", "industry", "employees"],
  person: ["title", "company", "email", "phone", "owner"],
  deal: ["stage", "value", "close", "company", "contacts", "owner"],
};

export function Part({
  title,
  action,
  children,
  className,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section aria-label={title} className={cn("flex min-w-0 flex-col gap-1", className)}>
      <div className="flex h-6 items-center justify-between gap-2">
        <h3 className="font-semibold">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function FactLine({
  data,
  row,
  path,
  field,
}: {
  data: Data;
  row: Row;
  path: string;
  field: Field;
}) {
  const [menu, setMenu] = useState(false);
  const [last] = path.startsWith("list.") ? [] : changesOf(data, row.rec, path);
  const [adding, setAdding] = useState(false);
  const another = addWords(row.rec, path);
  const fresh = last?.who.type === "agent" && last.at.startsWith(NOW) && !last.undone;
  return (
    <div
      className="group/fact grid grid-cols-[6.5rem_minmax(0,1fr)] items-start gap-x-1"
      onContextMenu={(event) => {
        // A right click inside a text that is being changed is the browser's.
        if (event.target instanceof HTMLInputElement) return;
        event.preventDefault();
        setMenu(true);
      }}
    >
      <dt className="flex min-h-(--row-h) min-w-0 items-center text-text-2" title={field.name}>
        <span className="truncate">{field.name.replace(/^.* › /, "")}</span>
      </dt>
      <dd className="relative min-w-0">
        <Fact
          data={data}
          row={row}
          path={path}
          field={field}
          className={cn("pr-7", fresh && "flash")}
        />
        {fresh && (
          <span
            title={`${last.who.name}, just now`}
            className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-icon"
          >
            <Bot className="size-3.5" aria-label={`Changed by ${last.who.name}, just now`} />
          </span>
        )}
        <FieldMenu
          data={data}
          row={row}
          path={path}
          field={field}
          open={menu}
          onOpen={setMenu}
          another={another ? { name: another, run: () => setAdding(true) } : undefined}
        />
      </dd>
      {row.rec.kind === "person" && manyOf(path) && (
        <dd className="col-start-2 min-w-0 empty:hidden">
          <Several data={data} rec={row.rec} field={field} adding={adding} onAdding={setAdding} />
        </dd>
      )}
    </div>
  );
}

export function Details({ data, rec }: { data: Data; rec: Rec }) {
  const [all, setAll] = useState(false);
  const [added, setAdded] = useState<string[]>([]);
  const row: Row = { key: rec.ref, rec };
  const ended = stageOf(data, rec.values.stage)?.end;
  const fields = fieldsOf(data, rec.kind).filter((field) => {
    if (ELSEWHERE.has(field.id) || (rec.kind === "company" && field.id === "value")) return false;
    if (field.id === "status" && rec.kind === "person" && blank(valueOf(data, row, "status")))
      return false;
    // Only what is lost has a reason, only what is over an end, and only what is paused a day.
    if (["lostReason", "lostNote", "lostIn", "tryAgain"].includes(field.id))
      return ended === "lost";
    if (field.id === "closed") return ended !== undefined;
    if (field.id === "ends") return !blank(valueOf(data, row, "ends"));
    if (field.id === "pausedUntil") return !blank(rec.values.pausedUntil);
    return true;
  });
  const has = (field: Field) => {
    const value = valueOf(data, row, field.id);
    return !blank(value) && !(field.type === "value" && total(value) === 0);
  };
  const shown = fields.filter(
    (field) => all || ALWAYS[rec.kind].includes(field.id) || added.includes(field.id) || has(field),
  );
  const hidden = fields.length - shown.length;
  return (
    <div className="flex flex-col gap-(--space-6)">
      <Part title="Details">
        <dl className="-mr-2 flex flex-col gap-px">
          {shown.map((field) => (
            <FactLine key={field.id} data={data} row={row} path={field.id} field={field} />
          ))}
        </dl>
        <div className="flex items-center gap-(--space-4)">
          {(hidden > 0 || all) && (
            <button
              type="button"
              aria-expanded={all}
              onClick={() => setAll(!all)}
              className={QUIET}
            >
              {all
                ? "Hide empty fields"
                : `${String(hidden)} empty ${hidden === 1 ? "field" : "fields"}`}
            </button>
          )}
          <AddField kind={rec.kind} onAdded={(id) => setAdded([...added, id])} />
        </div>
      </Part>
      <Lists data={data} rec={rec} />
      <Elsewhere rec={rec} />
    </div>
  );
}

function AddToList({ data, rec, words }: { data: Data; rec: Rec; words: boolean }) {
  const [open, setOpen] = useState(false);
  const own = around(data, rec.ref).lists;
  const free = Object.values(data.lists).filter(
    (list) =>
      list.of === rec.kind &&
      !own.some((one) => one.list.id === list.id && one.entry.ref === rec.ref),
  );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          words ? (
            <button data-changes type="button" className={QUIET} />
          ) : (
            <button
              data-changes
              type="button"
              aria-label="Add to a list"
              title="Add to a list"
              className="grid size-(--ctl-xs) place-items-center rounded-md text-icon outline-none hover:bg-(--wash-on) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
          )
        }
      >
        {words ? "Add to a list" : <Plus className="size-3.5" />}
      </PopoverTrigger>
      <PopoverContent align={words ? "start" : "end"} className="w-56 p-1">
        <Pick
          choices={[
            ...free.map((list) => ({ id: list.id, name: list.name })),
            { id: "new", name: "New list", mark: <Plus /> },
          ]}
          value={[]}
          onPick={([id]) => {
            setOpen(false);
            if (id === "new") openWindow("new-list", { kind: rec.kind, refs: [rec.ref] });
            else if (id)
              told(`${rec.name} added to ${data.lists[id]?.name ?? ""}`, addToList(id, [rec.ref]));
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

function Lists({ data, rec }: { data: Data; rec: Rec }) {
  const own = around(data, rec.ref).lists.filter(({ entry }) => entry.ref === rec.ref);
  return (
    <Part
      title="Lists"
      action={own.length > 0 ? <AddToList data={data} rec={rec} words={false} /> : undefined}
    >
      {own.length === 0 && <AddToList data={data} rec={rec} words />}
      {own.map(({ list, entry }) => (
        <section key={list.id} aria-label={list.name} className="group/list flex flex-col">
          <div className="flex min-h-(--row-h) items-center gap-1">
            <button
              type="button"
              onClick={() => go(`b/crm/list-${list.id}`)}
              title={`Open ${list.name}`}
              className="flex min-w-0 items-center gap-2 rounded-sm text-left font-medium outline-none hover:underline hover:decoration-foreground/40 hover:underline-offset-[3px] focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ListIcon className="size-3.5 shrink-0 text-icon" aria-hidden />
              <span className="truncate">{list.name}</span>
            </button>
            <Button
              data-changes
              variant="ghost"
              size="icon-xs"
              aria-label={`Remove from ${list.name}`}
              title="Remove from the list"
              className="-mr-2 ml-auto opacity-0 group-hover/list:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-70"
              onClick={() =>
                told(`${rec.name} removed from ${list.name}`, removeFromList(list.id, [rec.ref]))
              }
            >
              <X />
            </Button>
          </div>
          <dl className="-mr-2 flex flex-col gap-px pb-(--space-2) pl-[1.375rem]">
            {["list.stage", ...list.fields.map((one) => `list.${one.id}`)].map((path) => {
              const field = fieldAt(data, rec.kind, path, list.id);
              return (
                field && (
                  <FactLine
                    key={path}
                    data={data}
                    row={{ key: entry.id, rec, entry, list }}
                    path={path}
                    field={field}
                  />
                )
              );
            })}
          </dl>
        </section>
      ))}
    </Part>
  );
}

function Elsewhere({ rec }: { rec: Rec }) {
  const linked = useLinked(rec.links ?? []);
  if (linked.length === 0) return null;
  return (
    <Part title="In other blocks">
      <ul className="-mx-2 flex flex-col gap-px">
        {linked.map((item) => {
          const block = KNOWN_BLOCKS.find((entry) => entry.id === item.block);
          return (
            <li key={item.ref}>
              <button
                type="button"
                onClick={() => openRecord(item.ref)}
                className="flex min-h-(--row-h) w-full items-center gap-2 rounded-md px-2 text-left outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring"
              >
                {block && <BlockIcon block={block} />}
                <span className="min-w-0 flex-1 truncate">{item.title}</span>
                <span className="shrink-0 text-xs text-text-3">{typeLabel(item.type)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </Part>
  );
}

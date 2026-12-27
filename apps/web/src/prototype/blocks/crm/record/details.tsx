// PROTOTYPE ONLY. The facts of a record, each changed where it stands, then its lists and what
// other blocks have about it.
import { Bot, Plus } from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { findRecord, KNOWN_BLOCKS } from "../../../data";
import { openRecord } from "../../../nav";
import { typeLabel } from "../../../pages/record-data";
import { BlockIcon } from "../../../shared/identity";
import { useProto } from "../../../state";
import { Popover, PopoverContent, PopoverTrigger } from "../../../ui/popover";
import { openWindow, told } from "../actions";
import { NOW } from "../dates";
import { around, valueOf, type Row } from "../derive";
import { Fact } from "../fields";
import { addToList, blank, stageOf, type Data, type Field, type Rec } from "../model";
import { Pick } from "../pickers";
import { fieldAt, fieldsOf, total } from "../schema";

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
  const byAgent = around(data, row.rec.ref).history.find(
    (entry) => entry.ref === row.rec.ref && entry.field === path,
  );
  const fresh = byAgent?.who.type === "agent" && byAgent.at.startsWith(NOW) && !byAgent.undone;
  return (
    <div className="group/fact grid grid-cols-[6.5rem_minmax(0,1fr)] items-start gap-1">
      <dt className="flex min-h-(--row-h) items-center truncate text-text-2">
        {field.name.replace(/^.* › /, "")}
      </dt>
      <dd className="relative min-w-0">
        <Fact
          data={data}
          row={row}
          path={path}
          field={field}
          {...(fresh ? { className: "flash pr-7" } : {})}
        />
        {fresh && (
          <span
            title={`${byAgent.who.name}, just now`}
            className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-icon"
          >
            <Bot className="size-3.5" aria-label={`Changed by ${byAgent.who.name}, just now`} />
          </span>
        )}
      </dd>
    </div>
  );
}

export function Details({ data, rec }: { data: Data; rec: Rec }) {
  const [all, setAll] = useState(false);
  const row: Row = { key: rec.ref, rec };
  const ended = stageOf(data, rec.values.stage)?.end;
  const fields = fieldsOf(data, rec.kind).filter((field) => {
    if (ELSEWHERE.has(field.id) || (rec.kind === "company" && field.id === "value")) return false;
    if (field.id === "status" && rec.kind === "person" && blank(valueOf(data, row, "status")))
      return false;
    // Only what is lost has a reason, and only what is paused a day.
    if (field.id === "lostReason" || field.id === "tryAgain") return ended === "lost";
    if (field.id === "pausedUntil") return !blank(rec.values.pausedUntil);
    return true;
  });
  const has = (field: Field) => {
    const value = valueOf(data, row, field.id);
    return !blank(value) && !(field.type === "value" && total(value) === 0);
  };
  const shown = fields.filter((field) => all || ALWAYS[rec.kind].includes(field.id) || has(field));
  const hidden = fields.length - shown.length;
  return (
    <div className="flex flex-col gap-(--space-6)">
      <Part title="Details">
        <dl className="-mr-2 flex flex-col gap-px">
          {shown.map((field) => (
            <FactLine key={field.id} data={data} row={row} path={field.id} field={field} />
          ))}
        </dl>
        {(hidden > 0 || all) && (
          <button
            type="button"
            onClick={() => setAll(!all)}
            className="self-start rounded-sm py-1 text-text-3 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            {all
              ? "Hide empty fields"
              : `${String(hidden)} empty ${hidden === 1 ? "field" : "fields"}`}
          </button>
        )}
      </Part>
      <Lists data={data} rec={rec} />
      <Elsewhere rec={rec} />
    </div>
  );
}

function Lists({ data, rec }: { data: Data; rec: Rec }) {
  const [open, setOpen] = useState(false);
  const { lists } = around(data, rec.ref);
  const own = lists.filter(({ entry }) => entry.ref === rec.ref);
  const free = Object.values(data.lists).filter(
    (list) => list.of === rec.kind && !own.some((one) => one.list.id === list.id),
  );
  return (
    <Part
      title="Lists"
      action={
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger
            render={
              <button
                type="button"
                aria-label="Add to a list"
                title="Add to a list"
                className="grid size-6 place-items-center rounded-md text-icon outline-none hover:bg-(--wash-on) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              />
            }
          >
            <Plus className="size-3.5" />
          </PopoverTrigger>
          <PopoverContent align="end" className="w-56 p-1">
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
                  told(
                    `${rec.name} added to ${data.lists[id]?.name ?? ""}`,
                    addToList(id, [rec.ref]),
                  );
              }}
            />
          </PopoverContent>
        </Popover>
      }
    >
      {own.length === 0 ? (
        <p className="text-text-3">In no list</p>
      ) : (
        <dl className="-mr-2 flex flex-col gap-px">
          {own.map(({ list, entry }) => {
            const field = fieldAt(data, rec.kind, "list.stage", list.id);
            return field ? (
              <div
                key={list.id}
                className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-1"
              >
                <dt className="min-w-0 truncate text-text-2" title={list.name}>
                  {list.name}
                </dt>
                <dd>
                  <Fact
                    data={data}
                    row={{ key: entry.id, rec, entry, list }}
                    path="list.stage"
                    field={field}
                  />
                </dd>
              </div>
            ) : null;
          })}
        </dl>
      )}
    </Part>
  );
}

function Elsewhere({ rec }: { rec: Rec }) {
  const ws = useProto((s) => s.ws);
  const linked = (rec.links ?? []).flatMap((ref) => findRecord(ws, ref) ?? []);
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

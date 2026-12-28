import { Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { NameOf, useRecordLink } from "@/features/records/record-link";
import { NewMark } from "@/features/records/new-mark";
import { RecordMark } from "@/features/records/record-mark";
import { useSource } from "@/features/records/source";
import { useRows } from "@/features/records/table/use-rows";
import { cellOf } from "@/sync/records/columns";
import type { List } from "@/sync/records/list";
import type { Query } from "@/sync/records/types";
import { useCell, useFields, useList, useOf, useShown } from "@/sync/records/use-records";
import { useNewFirst } from "./new-first";
import { useKeys } from "./use-keys";

/** Everybody who works at a company, also those who have another main one. */
export const contactsOf = (company: string): Query => ({
  kind: "contact",
  where: [{ field: "companies", is: "is", value: company }],
});
/** The company whose contacts a list has, if it is such a list. */
export const companyIn = (query: Query | undefined) =>
  query?.where?.find(({ field }) => field === "companies")?.value as string | undefined;

/** How many there are. Nothing while nobody knows, and for none. */
export function ContactCount({ company }: { company: string }) {
  const { count } = useList(useSource().records, contactsOf(company));
  if (!count) return null;
  return (
    <span className="text-xs font-normal text-text-2 tabular-nums">
      {count.toLocaleString("en")}
    </span>
  );
}

/** The contacts of a company. Only the lines in sight are drawn. */
export function CompanyContacts({
  company,
  add,
}: {
  company: string;
  /** Adds a contact here, and says its ID. Missing for whoever only reads. */
  add: ((added: (id: string) => void) => void) | undefined;
}) {
  const { records } = useSource();
  /** Those who were added since this is open. */
  const [added, setAdded] = useState<string[]>([]);
  const start = add && (() => add((id) => setAdded((now) => [id, ...now])));
  useKeys({ n: start });
  const { list, ids, count, failed } = useList(records, contactsOf(company));
  const { fields, failed: hasNoFields } = useFields(records, "contact");
  const { first, all } = useNewFirst(ids, added, (id) => {
    const record = records.get(id) as { companies?: { id: string }[]; trashed_at?: string };
    return !record?.trashed_at && !!record?.companies?.some((one) => one.id === company);
  });
  const length = Math.max(count ?? 0, all.length);
  /** The same as in the tab. */
  const said = count || length;
  const isKnown = count !== undefined && !!fields;
  const again = () => {
    list.retry();
    if (!fields) void records.learn("contact");
  };
  return (
    <div className="flex flex-col">
      <div className="flex min-h-(--ctl-sm) items-center justify-between gap-2 pb-(--space-2)">
        {(count === undefined && failed) || (!fields && hasNoFields) ? (
          <>
            <p role="alert">Could not load the contacts</p>
            <Button variant="outline" size="sm" className="max-sm:h-11" onClick={again}>
              Retry
            </Button>
          </>
        ) : (
          <p role="status" className="text-text-2 tabular-nums">
            {!isKnown
              ? "Loading contacts…"
              : length
                ? `${said.toLocaleString("en")} ${said === 1 ? "contact" : "contacts"}`
                : add
                  ? "No contacts yet"
                  : "Nobody here yet"}
          </p>
        )}
        {start && isKnown && (
          <Button
            variant="outline"
            size="sm"
            className="max-sm:h-11"
            aria-keyshortcuts="N"
            title="New contact  N"
            onClick={start}
          >
            <Plus aria-hidden /> New contact
          </Button>
        )}
      </div>
      {isKnown && length > 0 && <Lines {...{ company, list, all, length }} added={first} />}
    </div>
  );
}

function Lines({
  company,
  list,
  all,
  length,
  added,
}: {
  company: string;
  list: List;
  /** The IDs that are known, in the order on the screen. */
  all: string[];
  length: number;
  added: string[];
}) {
  const { records } = useSource();
  /** The page scrolls, and not the list. */
  const box = useRef<HTMLElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const { height, from, to } = useRows(box, probe, length);
  useEffect(() => void list.reach(to), [list, to, all]);
  const shown = all.slice(from, to);
  useShown(records, shown);
  return (
    <ul
      ref={(now) => void (box.current = now && now.closest<HTMLElement>(".page-scroll"))}
      aria-label="Contacts"
      className="relative border-t border-hair"
      style={{ height: length * height + 1 }}
    >
      <span ref={probe} aria-hidden className="invisible absolute h-(--item-h) w-0" />
      {shown.map((id, index) => (
        <li
          key={id}
          aria-posinset={from + index + 1}
          aria-setsize={length}
          style={{ top: (from + index) * height }}
          className="absolute inset-x-0 h-(--item-h) border-b border-hair"
        >
          <Line {...{ company, id }} isNew={added.includes(id)} />
        </li>
      ))}
    </ul>
  );
}
function Line({ company, id, isNew }: { company: string; id: string; isNew: boolean }) {
  const { records } = useSource();
  const at = { kind: "contact", id };
  const name = useOf(records, id, () => records.called(id));
  const title = useCell(records, { ...at, column: cellOf.title("companies", company) }).text;
  const email = useCell(records, { ...at, column: "emails" }).text;
  return (
    <a
      {...useRecordLink("contact", id, { from: contactsOf(company) })}
      className="flex h-full items-center gap-(--space-2-5) px-(--space-1) -outline-offset-2 hover:bg-(--wash-hover)"
    >
      <RecordMark kind="contact" name={name} className="size-7 text-xs" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-2">
          <NameOf id={id} className="truncate font-medium" />
          {isNew && <NewMark />}
        </span>
        <span className="truncate text-text-2">
          {name !== undefined && (title || email || "No job title")}
        </span>
      </span>
    </a>
  );
}

import { Plus } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { NameOf, useRecordLink } from "@/features/records/record-link";
import { NewMark } from "@/features/records/new-mark";
import { RecordLines } from "@/features/records/record-lines";
import { RecordMark } from "@/features/records/record-mark";
import { useSource } from "@/features/records/source";
import { cellOf } from "@/sync/records/columns";
import type { Query } from "@/sync/records/types";
import { useCell, useFields, useList, useOf } from "@/sync/records/use-records";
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
      {isKnown && length > 0 && (
        <RecordLines
          label="Contacts"
          {...{ list, length }}
          ids={all}
          height="h-(--item-h)"
          line={(id) => <Line {...{ company, id }} isNew={first.includes(id)} />}
        />
      )}
    </div>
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

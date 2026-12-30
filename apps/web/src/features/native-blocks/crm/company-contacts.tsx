import { ContextMenu } from "@base-ui/react/context-menu";
import { Plus } from "lucide-react";

import { menuSurface, MenuSurface } from "@/components/menu";
import { Button } from "@/components/ui/button";
import { NameOf, useRecordLink } from "@/features/records/record-link";
import { OpenItems } from "@/features/records/open-items";
import { RecordLines } from "@/features/records/record-lines";
import { RecordMark } from "@/features/records/record-mark";
import { useSource } from "@/features/records/source";
import { cn } from "@/lib/utils";
import { cellOf } from "@/sync/records/columns";
import type { Query } from "@/sync/records/types";
import { useCell, useFields, useList, useOf } from "@/sync/records/use-records";
import { useCrm } from "./around";
import { useKeys } from "./use-keys";

/** Everybody who works at a company, also those who have another main one. */
export const contactsOf = (company: string): Query => ({
  kind: "contact",
  where: [{ field: "companies", is: "is", value: company }],
});
/** The company whose contacts a list has, all of them and nobody else. */
export function companyIn(query: Query | undefined) {
  const [one, ...others] = query?.where ?? [];
  const isIt = one?.field === "companies" && one.is === "is" && !one.or_empty;
  if (
    !isIt ||
    others.length ||
    query?.any?.length ||
    query?.search ||
    typeof one.value !== "string"
  )
    return undefined;
  return one.value;
}

/** How many there are. Nothing while nobody knows, and for none. */
export function ContactCount({ company }: { company: string }) {
  const { count } = useList(useSource().records, contactsOf(company), true);
  if (!count) return null;
  return (
    <span className="text-xs font-normal text-text-3 tabular-nums">
      {count.toLocaleString("en")}
    </span>
  );
}

/** The contacts of a company. Only the lines in sight are drawn. */
export function CompanyContacts({
  company,
  hasKeys,
}: {
  company: string;
  /** Nothing else on the screen has the letter for a new one. */
  hasKeys: boolean;
}) {
  const { records } = useSource();
  const { add } = useCrm();
  const start = add && (() => add("contact", { company }));
  useKeys({ n: hasKeys ? start : undefined });
  const { list, ids, count, failed } = useList(records, contactsOf(company));
  const { fields, failed: hasNoFields } = useFields(records, "contact");
  const length = count ?? ids.length;
  const isKnown = count !== undefined && !!fields;
  const again = () => {
    list.retry();
    if (!fields) void records.learn("contact");
  };
  return (
    <div className="@container flex flex-col">
      <div className="flex min-h-[calc(var(--ctl-sm)+var(--space-2))] items-center justify-between gap-2 pb-(--space-2)">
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
                ? `${length.toLocaleString("en")} ${length === 1 ? "contact" : "contacts"}`
                : "No contacts yet"}
          </p>
        )}
        {start && isKnown && (
          <Button
            variant="outline"
            size="sm"
            className="max-sm:h-11"
            {...(hasKeys && { "aria-keyshortcuts": "N", title: "New contact  N" })}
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
          ids={ids}
          height="h-(--item-h)"
          line={(id) => <ContactLine {...{ company, id }} />}
        />
      )}
    </div>
  );
}

export function ContactLine({ company, id }: { company: string; id: string }) {
  const { records } = useSource();
  const at = { kind: "contact", id };
  const name = useOf(records, id, () => records.called(id));
  const title = useCell(records, {
    ...at,
    column: cellOf.part("companies.job_title", company),
  }).text;
  const email = useCell(records, { ...at, column: "emails" }).text;
  const from = contactsOf(company);
  const link = useRecordLink("contact", id, { from });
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
        <RecordMark kind="contact" name={name} className="size-7 text-xs" />
        <span className="flex min-w-0 flex-1 flex-col">
          <NameOf id={id} className="truncate font-medium" />
          <span className="truncate text-text-2">
            {name !== undefined && (title || email || "No job title")}
          </span>
        </span>
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Positioner collisionPadding={8} className="z-50">
          <MenuSurface className={cn(menuSurface, "w-52 outline-none")}>
            <OpenItems kind="contact" {...{ id, from }} />
          </MenuSurface>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

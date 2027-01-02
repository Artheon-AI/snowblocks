import { useSource } from "@/features/records/source";
import { askedOf } from "@/features/records/table/chip";
import { conditionsOf } from "@/features/records/table/condition";
import { filtersOf, isOpen, type View } from "@/features/native-blocks/crm/deal-views";
import type { RecordKind } from "@/lib/place";
import { newName } from "@/sync/records/newcomers";
import { useFields, useLists } from "@/sync/records/use-records";

/** The field of a deal that leads to a record of this kind, for the kinds that have deals. */
const leads: Partial<Record<RecordKind, string>> = { company: "company", contact: "contacts" };
const parts: Record<"open" | "closed" | "won", View["where"][number]> = {
  open: isOpen,
  closed: { ...isOpen, is: "is" },
  won: { field: "stage", is: "is", means: ["won"] },
};
/** The server takes so many conditions, and nobody looks for more people than that at once. */
const MOST = 15;

/** What is open already with this company or with any of these contacts, the next one first. */
export function useOpenWith({
  company,
  contacts,
}: {
  company?: string | undefined;
  contacts: string[];
}) {
  const { records } = useSource();
  const { fields } = useFields(records, "deal");
  const is = (field: string) => (value: string) => ({ field, is: "is" as const, value });
  // Nobody has a deal with somebody who is not there yet.
  const there = (ids: string[]) => ids.filter((id) => id && newName(id) === undefined);
  const any = [
    ...there([company ?? ""]).map(is("company")),
    ...there(contacts).slice(0, MOST).map(is("contacts")),
  ];
  const where = conditionsOf(filtersOf([parts.open], fields ?? []), (field) =>
    askedOf(records, "deal", field),
  );
  const isAsked = !!fields && any.length > 0;
  const [open] = useLists(
    records,
    isAsked ? [{ kind: "deal", where, any, sort: orders.open }] : [],
    true,
  );
  return open?.ids ?? [];
}

const orders = {
  open: [{ field: "expected_close" }],
  closed: [{ field: "closed", descending: true }],
  won: [],
};

/**
 * The deals of a company, or those that a contact is in: the open ones, those that are over, and
 * among these the ones that were won. The server counts them and says what they are worth.
 */
export function useDealsOf(kind: RecordKind, id: string) {
  const { records } = useSource();
  const { fields, failed: hasNoFields } = useFields(records, "deal");
  const queryOf = (part: keyof typeof parts) => ({
    kind: "deal",
    where: [
      { field: leads[kind]!, is: "is" as const, value: id },
      ...conditionsOf(filtersOf([parts[part]], fields!), (field) =>
        askedOf(records, "deal", field),
      ),
    ],
    sort: orders[part],
  });
  const lists = useLists(records, fields ? [queryOf("open"), queryOf("closed")] : [], true);
  const [open, closed] = lists;
  // Only where nothing is open somebody wants to know what was won.
  const isOver = open?.count === 0 && !!closed?.count;
  const [won] = useLists(records, isOver ? [queryOf("won")] : [], true);
  const isKnown = lists.length > 0 && lists.every(({ count }) => count !== undefined);
  return {
    ...{ open, closed, won, isKnown },
    count: isKnown ? open!.count! + closed!.count! : undefined,
    failed: !isKnown && (hasNoFields || lists.some(({ failed, missing }) => failed || missing)),
    retry: () => {
      lists.forEach(({ list }) => list.retry());
      if (!fields) void records.learn("deal");
    },
  };
}

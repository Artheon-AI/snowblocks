import { createContext, use, useMemo, type ReactNode } from "react";

import type { Person, Pictured } from "@/components/person";
import { useTeam } from "@/features/team/queries";
import type { Member, TeamProps } from "@/features/team/types";
import type { RecordKind } from "@/lib/place";
import type { RecordsOfPage } from "@/sync/records/records";
import type { FieldType, Query } from "@/sync/records/types";
import { useOf } from "@/sync/records/use-records";

/** How a record is opened: in a tab of its own, or from a list that they can go on through. */
export type Opening = { separate?: boolean; from?: Query };
type Source = {
  records: RecordsOfPage;
  /** Without it nothing on the screen offers to change something. */
  canEdit: boolean;
  /** Whether they may erase something from the trash for good. */
  canErase: boolean;
  /** The members by their account. Nothing until they are known. */
  members: Map<string, Member> | undefined;
  /** Go to the page of a record, or of a change or a run. The page with all changes has no ID. */
  open: (kind: RecordKind | "changes", id: string, how?: Opening) => void;
};
const RecordsSource = createContext<Source | null>(null);

/** Everything that shows or edits records is inside of one. */
export function RecordsProvider({
  records,
  canEdit,
  canErase = false,
  people,
  open,
  children,
}: Pick<Source, "records" | "canEdit" | "open"> &
  Partial<Pick<Source, "canErase">> & { people: TeamProps; children: ReactNode }) {
  const all = useTeam(people).data;
  const members = useMemo(
    () => (all ? new Map(all.map((member) => [member.account_id, member])) : undefined),
    [all],
  );
  const source = useMemo(
    () => ({ records, canEdit, canErase, members, open }),
    [records, canEdit, canErase, members, open],
  );
  return <RecordsSource value={source}>{children}</RecordsSource>;
}
/** Inside of it nobody can change anything, such as on the page of a deleted record. */
export function Fixed({ when, children }: { when: boolean; children: ReactNode }) {
  const source = useSource();
  const fixed = useMemo(() => (when ? { ...source, canEdit: false } : source), [source, when]);
  return <RecordsSource value={fixed}>{children}</RecordsSource>;
}
export function useSource() {
  const source = use(RecordsSource);
  if (!source) throw new Error("Records are shown outside of a RecordsProvider");
  return source;
}

/** Somebody whom a record names, as a member or as whoever left. */
export function personIn(
  { records, members }: Source,
  account: string,
): { person: Pictured; left: boolean } | undefined {
  const member = members?.get(account);
  if (member) return { person: member, left: false };
  const named = records.person(account);
  return named && { person: named satisfies Person, left: named.left };
}

/** Whether a value leads to a record in the trash, or to one that was erased. Nobody shows it. */
export const isTrashed = (records: RecordsOfPage, { type }: FieldType, text: string) =>
  type === "link" && (!!records.get(text)?.trashed_at || records.isMissing(text));
/** What a person sees of a value. Nothing while its record is in the trash, or once it is erased. */
export function useShown(is: FieldType, text: string) {
  const { records } = useSource();
  return useOf(records, text, () => isTrashed(records, is, text)) ? "" : text;
}

const number = new Intl.NumberFormat("en", { maximumFractionDigits: 20 });
const dates = { year: "numeric", month: "short", day: "numeric" } as const;
const day = new Intl.DateTimeFormat("en-GB", { ...dates, timeZone: "UTC" });
/** The day on which it was for whoever looks. */
const moment = new Intl.DateTimeFormat("en-GB", dates);
const isDay = (text: string) => /^\d{4}-\d\d-\d\d$/.test(text) && !isNaN(Date.parse(text));

/** What a cell says to a person, when it is not only an ID. */
export function wordsOf(source: Source, is: FieldType, text: string): string {
  if (!text) return "";
  switch (is.type) {
    case "choice":
      return is.options.find(({ id }) => id === text)?.name ?? "";
    case "person": {
      const found = personIn(source, text);
      return found ? `${found.person.name}${found.left ? " (left)" : ""}` : "";
    }
    case "link":
      return source.records.get(text)?.name || "No name";
    case "number":
      return isNaN(Number(text)) ? text : number.format(Number(text));
    case "date":
      return isDay(text) ? day.format(new Date(text)) : text;
    case "moment":
      return moment.format(new Date(text));
    default:
      return text;
  }
}

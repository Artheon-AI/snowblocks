import {
  createContext,
  use,
  useCallback,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { calledAmong, type People, type Person, type Pictured } from "@/components/person";
import { useTeam } from "@/features/team/queries";
import type { Member, TeamProps } from "@/features/team/types";
import { readMoney, sayMoney, totalOf } from "@/lib/amounts";
import { daysSince } from "@/lib/days";
import type { RecordKind } from "@/lib/place";
import type { Act, Filter } from "@/sync/records/act";
import { linesOf } from "@/sync/records/columns";
import type { At } from "@/sync/records/edits";
import { newName } from "@/sync/records/newcomers";
import { nextColour } from "@/sync/records/option-name";
import { ownType } from "@/sync/records/reading";
import type { RecordsOfPage } from "@/sync/records/records";
import type { ChangedOption, FieldType, Option, Query } from "@/sync/records/types";
import { useOf } from "@/sync/records/use-records";
import { KindLooks, type KindLook } from "./record-mark";
import type { KindsOnTimeline } from "./on-timeline";
import type { Way } from "./way-back";

/** How a record is opened. */
type Opened = {
  /** The list that they can go on through. */
  from?: Query | Way | undefined;
  /** They go on to it from the one that is open, and the way back leads to where that began. */
  isNext?: boolean | undefined;
};
export type Opening = Opened & {
  /** In a tab of its own. */
  separate?: boolean | undefined;
  /** The part of its page that it opens at, such as its files. */
  part?: string | undefined;
};
export type OpeningBeside = Opened & {
  /** Once more on the same record closes it. */
  isToggle?: boolean | undefined;
};
/** What a block does in a way of its own with its records, wherever they are shown. */
export type OfBlock = {
  /**
   * Say this in a cell of these, if that takes more than the value, such as why a deal was lost.
   * Gives false for every other cell.
   */
  choose?: (
    ids: string[],
    at: Pick<At, "kind" | "column">,
    next: string,
    filter?: Filter,
  ) => boolean;
  /** What it says of something that somebody did, if the common words say too little. */
  words?: (act: Act) => ReactNode;
  /** A second line of a message, for what else came of that. */
  also?: (act: Act) => ReactNode;
  /** What the history says of the options of the team, and whether this person can change them. */
  options?: {
    say: (change: ChangedOption, records: number) => ReactNode;
    canChange: boolean;
  };
  /** Why something was refused, if the common words say too little. */
  why?: (act: Act) => ReactNode;
  /** The message of an act that looks different, and stays longer. */
  card?: (act: Act) => ReactNode;
  /** Asks again for what the server refused, with what they typed. */
  again?: (act: Act) => (() => void) | undefined;
};
export type Source = {
  records: RecordsOfPage;
  /** Without it nothing on the screen offers to change something. */
  canEdit: boolean;
  /** Whether they may erase something from the trash for good. */
  canErase: boolean;
  /** The account of whoever looks. */
  me: string;
  /** The time zone of the workspace, in which the day of a list begins. */
  zone: string;
  /** The members by their account. Nothing until they are known. */
  members: Map<string, Member> | undefined;
  /** The members and whoever else a record or its history named, to tell them apart. */
  people: People;
  /**
   * What one of each other currency is worth in that of the workspace, by its code. Nothing until
   * somebody asked, which each control for an amount does when it opens.
   */
  rates: Record<string, string>;
  askRates: () => void;
  block: OfBlock;
  /** What stands on the timeline of a record beside its changes. */
  onTimeline: KindsOnTimeline;
  /**
   * Open the page of a record, of a change or of a run. The page with all changes has no ID. A note
   * opens among all notes, and a task on the page of what it is about.
   */
  open: (kind: RecordKind | "changes" | "note" | "task", id: string, how?: Opening) => void;
  /** Show a record beside the page, or on a phone in a sheet over it. */
  beside: (kind: RecordKind, id: string, how?: OpeningBeside) => void;
};
const nobody: People = new Map();
const noRates: Record<string, string> = {};
const noBlock: OfBlock = {};
const nothingElse: KindsOnTimeline = {};
const never = () => {};
const notYet = () => () => {};
const RecordsSource = createContext<Source | null>(null);

/** Everything that shows or edits records is inside of one. */
export function RecordsProvider({
  records,
  kinds,
  canEdit,
  canErase = false,
  people: team,
  open,
  beside,
  rates = noRates,
  askRates = never,
  block = noBlock,
  onTimeline = nothingElse,
  children,
}: Pick<Source, "canEdit" | "open" | "beside"> &
  Partial<Pick<Source, "canErase" | "rates" | "askRates" | "block" | "onTimeline">> & {
    /** Missing until this membership has its records. Then nothing in here may show any. */
    records: RecordsOfPage | undefined;
    /** How each kind looks. A mark is drawn also before there are records. */
    kinds: Record<string, KindLook>;
    people: TeamProps;
    children: ReactNode;
  }) {
  const all = useTeam(team).data;
  const members = useMemo(
    () => (all ? new Map(all.map((member) => [member.account_id, member])) : undefined),
    [all],
  );
  const named = useSyncExternalStore(
    records?.watchNamed ?? notYet,
    () => records?.named() ?? nobody,
  );
  const people = useMemo(
    () => new Map([...named, ...(all ?? []).map((member) => [member.username, member] as const)]),
    [named, all],
  );
  const me = team.actor.account_id;
  const zone = team.workspace.time_zone;
  const source = useMemo(
    () =>
      records
        ? {
            ...{ records, canEdit, canErase, me, zone, members, people },
            ...{ rates, askRates, block, onTimeline, open, beside },
          }
        : null,
    [
      records,
      canEdit,
      canErase,
      me,
      zone,
      members,
      people,
      rates,
      askRates,
      block,
      onTimeline,
      open,
      beside,
    ],
  );
  return (
    <KindLooks value={kinds}>
      <RecordsSource value={source}>{children}</RecordsSource>
    </KindLooks>
  );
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
/** Whether a value looks the same as none: a no, and an amount of nothing that the team added. */
function isQuiet(is: FieldType, text: string) {
  if (is.type === "yes_no") return text === "false";
  if (ownType(is) !== "money") return false;
  const read = readMoney(text);
  return typeof read !== "string" && !Number(totalOf(read));
}
/**
 * What a person sees of a value. Nothing while its record is in the trash, or once it is erased,
 * and nothing for a no.
 */
export function useShown(is: FieldType, text: string) {
  const { records } = useSource();
  return useOf(records, text, () => shownIn(records, is, text));
}
/** The same at this moment. */
export const shownIn = (records: RecordsOfPage, is: FieldType, text: string) =>
  isTrashed(records, is, text) || isQuiet(is, text) ? "" : text;

/**
 * The lines of a cell with all values, without those that lead to a record in the trash or, with
 * `hasTrashed`, only without the erased ones.
 */
export function useShownLines(is: FieldType, text: string, hasTrashed = false): string[] {
  const { records } = useSource();
  const watch = useCallback(
    (changed: () => void) => {
      const stops = linesOf(text).map((id) => records.watch(id, changed));
      return () => stops.forEach((stop) => stop());
    },
    [records, text],
  );
  const isOut = (one: string) =>
    hasTrashed ? records.isMissing(one) : isTrashed(records, is, one);
  const read = () => linesOf(text).filter((one) => !isOut(one));
  return linesOf(useSyncExternalStore(watch, () => read().join("\n")));
}

const number = new Intl.NumberFormat("en", { maximumFractionDigits: 20 });
const dates = { year: "numeric", month: "short", day: "numeric" } as const;
const day = new Intl.DateTimeFormat("en-GB", { ...dates, timeZone: "UTC" });
/** The day on which it was for whoever looks. */
const moment = new Intl.DateTimeFormat("en-GB", dates);
const isDay = (text: string) => /^\d{4}-\d\d-\d\d$/.test(text) && !isNaN(Date.parse(text));

/** These options, and behind them the new ones that a text names and the team does not have yet. */
export const withNew = (options: Option[], text: string): Option[] =>
  linesOf(text).reduce((all, id) => {
    const name = newName(id);
    return name === undefined ? all : [...all, { id, name, colour: nextColour(all) }];
  }, options);
/** The options that a cell names, in their order. Only one of several choices can name more. */
export function choicesIn(is: Extract<FieldType, { type: "choice" }>, text: string) {
  const chosen = linesOf(text);
  return withNew(is.options, text).filter(({ id }) => chosen.includes(id));
}
/** What a cell says to a person, when it is not only an ID. */
export function wordsOf(source: Source, is: FieldType, text: string): string {
  if (!text) return "";
  switch (is.type) {
    case "choice":
      return choicesIn(is, text)
        .map(({ name }) => name)
        .join(", ");
    case "yes_no":
      return text === "true" ? "Yes" : "No";
    case "person": {
      const found = personIn(source, text);
      return found
        ? `${calledAmong(source.people, found.person)}${found.left ? " (left)" : ""}`
        : "";
    }
    case "link":
      return source.records.called(text) || "No name";
    case "number":
      if (ownType(is) === "rating") return `${text} of 5`;
      return isNaN(Number(text)) ? text : number.format(Number(text));
    case "money": {
      const read = readMoney(text);
      return typeof read === "string" ? text : sayMoney(read);
    }
    case "days":
      return number.format(daysSince(text, source.zone));
    case "date":
      return isDay(text) ? day.format(new Date(text)) : text;
    case "moment":
      return moment.format(new Date(text));
    default:
      return text;
  }
}

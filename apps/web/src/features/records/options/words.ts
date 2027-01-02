import type { RecordsOfPage } from "@/sync/records/records";
import type { OptionRefused } from "@/sync/records/types";
import type { Place } from "@/sync/records/uses";
import { nameless, small } from "@/features/records/changes";

/** What a list of options is about. */
export type ListWords = {
  /** What the API calls it. */
  list: string;
  /** Such as "stage", and "open stages" for as many as there can be. */
  one: string;
  many: string;
  /** The fields that have one of them, by the kind of their records. */
  places: Place[];
  /** Records of this kind can have one as well, and nobody counts them by themselves. */
  rest?: string;
  /** Each as somebody undoes it: one of them was changed, or their order. */
  changed: string;
  arranged: string;
  /** Before the one that the records of an option get, such as "Its deals go to". */
  asks?: string;
  /** Which field of the team has them. Without it only the Owner and Admins change them. */
  field?: string;
};

/** The words for the options of a field that the team added, whose list has the name of the field. */
export function wordsOfOwn(records: RecordsOfPage, list: string): ListWords {
  const kind = list.slice(0, list.indexOf("."));
  const field = list.slice(kind.length + 1);
  const of =
    records.fields(kind)?.find((one) => one.field === field) ??
    records.goneField({ kind, column: field })?.field;
  const name = of ? small(of.name) : nameless;
  return {
    ...{ list, one: "option", many: "options", field: name, places: [{ kind, field }] },
    ...{ changed: `an option of ${name}`, arranged: `the options of ${name}` },
  };
}

/** Says how many of a kind these are, such as "2 deals". */
type Counts = (kind: string, count: number) => string;
/** How many records have one of a list, such as "12 companies". */
export const countOf = ({ places, rest }: ListWords, count: number, counts: Counts) =>
  places.length > 1 || rest
    ? `${count.toLocaleString("en")} ${count === 1 ? "record" : "records"}`
    : counts(places[0]!.kind, count);

/** Why a list stays as it is. `now` is what the field says that somebody else changed. */
export function whyNot(
  { problem, most, by, agent, records }: OptionRefused,
  words: ListWords,
  {
    name,
    now,
    counts = (_, count) => `${count.toLocaleString("en")} records`,
  }: { name?: string | undefined; now?: string | undefined; counts?: Counts } = {},
) {
  const { one, many } = words;
  switch (problem) {
    case "option_changed": {
      const who = agent ? (by ? `${agent} for ${by}` : agent) : (by ?? "Somebody");
      return now === undefined ? `${who} changed this meanwhile` : `${who} changed this to ${now}`;
    }
    case "option_name_taken":
      return `There is ${/^[aeiou]/.test(one) ? "an" : "a"} ${one} called ${name?.trim() || "that"} already.`;
    case "invalid_name":
      return "A name has 1 to 60 characters.";
    case "option_limit":
      return `There are ${String(most ?? "many")} ${many}, which is the most. Remove one first.`;
    case "last_option":
      return `This is the last of the ${many}, and one has to stay.`;
    case "option_fixed":
      return "This one always stays as it is. Only its name can change.";
    case "option_unknown":
      return "Somebody removed it meanwhile.";
    case "option_many":
      return `${records === undefined ? "Too many records" : countOf(words, records, counts)} have it, and at most 500 can change together here. Give some of them another ${one} in their table first.`;
    case "forbidden":
    case "options_for_admins":
      return words.field
        ? "You can no longer change this."
        : "Only the Owner and Admins can change this.";
    default:
      return "This was not accepted. Check your access and try again.";
  }
}

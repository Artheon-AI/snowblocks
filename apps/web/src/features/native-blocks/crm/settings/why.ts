import type { OptionRefused } from "@/sync/records/types";

/** What a list of options is about. Another list needs its words here and nothing else. */
export type ListWords = {
  /** What the API calls it. */
  list: string;
  /** The field of a deal that has one of them. */
  field: string;
  /** Such as "stage", and "open stages" for as many as there can be. */
  one: string;
  many: string;
  /** What somebody undoes who changed one of them, or the order. */
  changed: string;
  arranged: string;
};
export const stageWords: ListWords = {
  ...{ list: "stage", field: "stage", one: "stage", many: "open stages" },
  ...{ changed: "a stage", arranged: "the stages" },
};
export const reasonWords: ListWords = {
  ...{ list: "lost_because", field: "lost_because", one: "reason", many: "reasons" },
  ...{ changed: "the reasons for losing", arranged: "the reasons for losing" },
};
export const wordsOf = (list: string) => (list === stageWords.list ? stageWords : reasonWords);

/** "6 deals" */
export const deals = (count: number) =>
  `${count.toLocaleString("en")} ${count === 1 ? "deal" : "deals"}`;

/** Why a list stays as it is. `now` is what the field says that somebody else changed. */
export function whyNot(
  { problem, most, by, agent }: OptionRefused,
  { one, many }: ListWords,
  { name, now }: { name?: string | undefined; now?: string | undefined } = {},
) {
  switch (problem) {
    case "option_changed": {
      const who = agent ? (by ? `${agent} for ${by}` : agent) : (by ?? "Somebody");
      return now === undefined ? `${who} changed this meanwhile` : `${who} changed this to ${now}`;
    }
    case "option_name_taken":
      return `There is a ${one} called ${name ?? "that"} already.`;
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
    case "forbidden":
      return "Only the Owner and Admins can change this.";
    default:
      return "This was not accepted. Check your access and try again.";
  }
}

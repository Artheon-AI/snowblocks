import { Plus } from "lucide-react";
import { use, useEffect, useMemo, useState } from "react";

import { calledAmong, PersonPicture } from "@/components/person";
import type { Item } from "@/components/ui/combobox";
import { editsRecords } from "@/lib/roles";
import { kindsOf, linesOf, offered } from "@/sync/records/columns";
import { newName, newText } from "@/sync/records/newcomers";
import { called, cleanName, LONGEST_NAME, MOST_OPTIONS } from "@/sync/records/option-name";
import { ownType } from "@/sync/records/reading";
import type { FieldType, Option } from "@/sync/records/types";
import { type KindLook, KindLooks, NewMark, RecordMark } from "./record-mark";
import { isTrashed, useSource, withNew, wordsOf, type Source } from "./source";
import { MOST_STARS, Stars } from "./stars";
import { Dot, hasDots, isStatus } from "./value";

/** A yes or no where somebody chooses it from a list. */
export const yesOrNo: FieldType = {
  type: "choice",
  options: [
    { id: "true", name: "Yes", colour: "", means: null },
    { id: "false", name: "No", colour: "", means: null },
  ] as unknown as Extract<FieldType, { type: "choice" }>["options"],
};

/** So many options stand in a list, and whoever types finds the others. */
const MOST_ROWS = 60;
/**
 * Whether whoever gives a record this value can add an option with it. A status or a stage is for
 * everybody and has its place among the others, so those are added where all of them stand.
 */
export function useAddsOptions(is: FieldType) {
  const { canEdit, block } = useSource();
  if (!canEdit || is.type !== "choice" || is === yesOrNo || isStatus(is)) return false;
  return ownType(is) ? true : !!block.options?.canChange;
}
/** The options for a record, the chosen ones always among them, and the offer to add another one. */
function optionsFor(options: Option[], text: string, now: string, kept: string, adds: boolean) {
  const there = withNew(offered(options, ...linesOf(kept)), now);
  const found = text.trim() ? there.filter(({ name }) => fits(name, text)) : there;
  const chosen = linesOf(now);
  const rows = found.filter(({ id }, at) => at < MOST_ROWS || chosen.includes(id));
  const name = cleanName(text);
  const isNew = adds && !!name && !called(there, name);
  const none = { rows, name: undefined };
  if (isNew && name.length > LONGEST_NAME)
    return { ...none, status: `${String(LONGEST_NAME)} letters are the most for a name.` };
  if (isNew && there.length >= MOST_OPTIONS)
    return { ...none, status: `There are ${String(MOST_OPTIONS)}, which is the most.` };
  return {
    ...{ rows, name: isNew ? name : undefined },
    status: rows.length < found.length ? "Type to find another one." : undefined,
  };
}

/** So long nobody types before records are looked for. */
export const PAUSE = 150;

/** Of a record it says the kind, because one that just changed can be unknown here for a moment. */
export type Offered = Item & { kind?: string };
export type Offer = {
  items: Offered[];
  /** Below the list: that it is not all, or not there. */
  status?: string | undefined;
};

/** Whether a name has every word that somebody typed, however they write its letters. */
export function fits(name: string, text: string) {
  const plain = (it: string) => it.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  return plain(text)
    .split(/\s+/)
    .every((word) => plain(name).includes(word));
}

/** Longer names are not saved. */
const LONGEST = 200;
/**
 * The offer to add whoever has this name. It comes only once the server said that nobody has it, so
 * that nobody adds one twice because an answer is slow.
 */
function newOne(kind: string, text: string, there: string[]): Item[] {
  const name = text.trim();
  const isThere = there.some((one) => one.toLowerCase() === name.toLowerCase());
  if (!name || name.length > LONGEST || isThere) return [];
  const mark = <Plus aria-hidden className="size-4 shrink-0" />;
  return [{ value: newText(name), label: `New ${kind} “${name}”`, mark }];
}

/** Everything that this field can say, as far as it is known here. */
export function useOffer(
  is: FieldType,
  text: string,
  taken: string[],
  isOpen: boolean,
  /** What is chosen now, where somebody can also add one. */
  now?: string,
  /** What the record had before. An option stays offered to it also once the team removed that. */
  kept = now ?? "",
): Offer {
  const source = useSource();
  const adds = useAddsOptions(is);
  const { records, members, people } = source;
  const kind = is.type === "link" ? is.kind : undefined;
  const kinds = is.type === "link" ? kindsOf(is).join(" ") : "";
  const severalKinds = kinds.includes(" ");
  const looks = use(KindLooks);
  const [answer, setAnswer] = useState<{
    text: string;
    found: Awaited<ReturnType<typeof records.findAny>>;
  }>();
  useEffect(() => {
    if (!kinds || !isOpen) return;
    let isLate = false;
    const timer = setTimeout(
      () =>
        void records
          .findAny(kinds.split(" "), text)
          .then((found) => isLate || setAnswer({ text, found })),
      text ? PAUSE : 0,
    );
    return () => {
      isLate = true;
      clearTimeout(timer);
    };
  }, [records, kinds, text, isOpen]);
  return useMemo(() => {
    if (is.type === "choice") {
      // Somebody who only asks can name every option.
      const { rows, name, status } =
        now === undefined
          ? { rows: is.options, name: undefined, status: undefined }
          : optionsFor(is.options, text, now, kept, adds);
      const items: Offered[] = rows.map((option) => ({
        ...{ value: option.id, label: option.name },
        mark: hasDots(is) && (
          <span className="mx-1 flex">
            <Dot option={option} />
          </span>
        ),
      }));
      const mark = <Plus aria-hidden className="size-4 shrink-0" />;
      if (name !== undefined) items.push({ value: newText(name), label: `Add “${name}”`, mark });
      return { items, status };
    }
    if (ownType(is) === "rating")
      return {
        items: Array.from({ length: MOST_STARS }, (_, at) => ({
          ...{ value: String(at + 1), label: String(at + 1) },
          mark: <Stars value={at + 1} />,
        })),
      };
    if (is.type === "person") {
      if (!members) return { items: [], status: "Loading the members…" };
      // Whoever only asks can name everybody, and who has it now stays in sight.
      const isAny = !is.edits || now === undefined;
      const those = [...members.values()].filter(
        ({ account_id, role }) => isAny || account_id === now || editsRecords(role),
      );
      const items = those.map((member) => ({
        ...{ value: member.account_id, label: calledAmong(people, member) },
        mark: <PersonPicture person={member} className="size-5 text-[0.625rem]" />,
      }));
      return { items: items.toSorted((a, b) => a.label.localeCompare(b.label, "en")) };
    }
    if (!answer) return { items: [], status: "Searching…" };
    const { found } = answer;
    if (!found) return { items: [], status: "Could not search. Check your connection." };
    // The last answer stays until the next one is here. Enter must not choose a record from it
    // that is not what they typed.
    const isLast = answer.text !== text;
    const items: Offered[] = found.found
      .filter(({ id, name }) => !taken.includes(id) && (!isLast || fits(name, text)))
      .map(({ id, kind, name }) => ({
        ...{ value: id, label: name || "No name", kind },
        mark: <RecordMark kind={kind} name={name || "No name"} />,
        note: severalKinds ? among(source, looks, kind, id) : noteOf(source, kind, id),
      }));
    const chosen = now === undefined ? undefined : newName(now);
    if (chosen !== undefined && fits(chosen, text))
      items.unshift({ value: now!, label: chosen, mark: <NewMark kind={kind!} />, note: "New" });
    if (isLast && !items.length) return { items, status: "Searching…" };
    if (!isLast && now !== undefined && is.type === "link" && is.adds)
      items.push(...newOne(kind!, text, [...found.found.map(({ name }) => name), chosen ?? ""]));
    return { items, status: found.isAll ? undefined : "Type to find another one." };
  }, [
    source,
    looks,
    severalKinds,
    is,
    kind,
    members,
    people,
    answer,
    taken,
    text,
    now,
    kept,
    adds,
  ]);
}
/** Of several kinds it says which one, and of somebody where they work. */
export const among = (source: Source, looks: Record<string, KindLook>, kind: string, id: string) =>
  (looks[kind]?.isPerson && noteOf(source, kind, id)) ||
  `${kind[0]!.toUpperCase()}${kind.slice(1)}`;
/** What tells one record from another one with the same name, such as where a contact works. */
export function noteOf(source: Parameters<typeof wordsOf>[0], kind: string, id: string) {
  const { records } = source;
  const column = records.besideName(kind);
  if (!column || !records.fields(kind)) return undefined;
  const at = { kind, id, column };
  const { is } = records.column(at)!;
  const { text } = records.cell(at);
  return isTrashed(records, is, text) ? undefined : wordsOf(source, is, text) || undefined;
}

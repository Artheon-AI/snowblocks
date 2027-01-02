import { calledAmong } from "@/components/person";
import type { Act, Kept } from "@/sync/records/act";
import { MOST_AT_ONCE } from "@/sync/records/acts";
import type { Left } from "@/sync/records/for-many";
import { idsOf } from "@/sync/records/steps";
import type { Skipped } from "@/sync/records/types";
import { nameless, small } from "./changes";
import { NameOf } from "./record-link";
import { useCount, useCounts } from "./record-mark";
import { onlyReads, removed, whyNoOption } from "./refused";
import { personIn, useSource } from "./source";
import { whoIs } from "./who";

/** What several records say now. Of the owner it says that they have one. */
export function SetTo({
  what,
  isInside = false,
}: {
  what: Extract<Act["what"], { did: "set" }>;
  /** Something stands before it in the sentence. */
  isInside?: boolean;
}) {
  const source = useSource();
  const { records, people } = source;
  const all = useCount(what.kind)(what.ids.length);
  const { label = what.label } = records.column(what) ?? {};
  // Of a field that the team added it says which one.
  if (what.column !== "owner") return `${isInside ? small(label) : label} changed for ${all}`;
  const [id, ...others] = what.ids;
  const owner = personIn(source, what.want);
  if (id && !others.length && !isInside && (owner || !what.want)) {
    const name = <NameOf id={id} missing={`an erased ${what.kind}`} />;
    if (!owner) return <>{name} has no owner now</>;
    return (
      <>
        {calledAmong(people, owner.person, true)} owns {name} now
      </>
    );
  }
  return what.want ? `${all} assigned` : `${all} without an owner`;
}
/** Why some of several records keep what they say, in one sentence wherever that is said. */
export function useWhy() {
  const { records } = useSource();
  const counted = useCounts();
  return (
    { kind, column, label }: { kind: string; column: string; label: string },
    why: Left | Skipped,
    count: number,
  ) => {
    const [some, isOne] = [counted(kind, count), count === 1];
    const [has, is] = isOne ? ["has", "is"] : ["have", "are"];
    const at = { kind, column };
    // The records are there, and what they said stood in a field that is not.
    if (["trashed", "missing", "erased"].includes(why) && label === nameless)
      return `${some} said it in ${nameless}`;
    switch (why) {
      case "borrowed":
        return `${some} ${has} the ${label} of the ${records.borrows(at)?.kind ?? "company"}`;
      case "nowhere":
        return `${some} ${has} no ${records.columnOnce(at)?.needs ?? "company"}`;
      case "alone":
        return `${some} ${isOne ? "needs" : "need"} ${records.needsOneOf(kind) ?? "another one"}`;
      case "barred":
        return `${some} ${isOne ? "stays" : "stay"} the same. ${records.onlyWhere(at) ?? ""}`.trim();
      case "changed":
        return `${some} changed since`;
      case "trashed":
        return `${some} ${is} in the trash`;
      case "missing":
      case "erased":
        return `${some} ${is} not there any more`;
      case "taken":
        return `${some} would say what only one record can have`;
      case "only_reads":
        return `${some} cannot be given to a Viewer`;
      default:
        return `${some} cannot say this`;
    }
  };
}
/** Which of several records kept what they say, and why. Each of them is a line of its own. */
export function useLeft() {
  const { records } = useSource();
  const say = useWhy();
  return ({ what, left = [], change }: Act): string[] => {
    if (what.did !== "set") return [];
    const label = small(records.column(what)?.label ?? what.label);
    const others = left.filter(({ why }) => why !== "same");
    const lines = others.map(({ why, count }) => say({ ...what, label }, why, count));
    return change || !others.length || others.length === left.length
      ? lines
      : [...lines, "The others say that already"];
  };
}
/** What one record is called, or how many they are. */
export function NamesOf({ what: { ids, kind } }: { what: { ids: string[]; kind: string } }) {
  const all = useCount(kind)(ids.length);
  return ids.length === 1 ? <NameOf id={ids[0]!} missing={`an erased ${kind}`} /> : all;
}
/** Where cards of a board are now, or that they went back. */
export function MovedTo({
  act: { does, isAgain, hidden },
  what,
}: {
  act: Act;
  what: Extract<Act["what"], { did: "moved" | "placed" }>;
}) {
  const { records } = useSource();
  const { ids, to } = what;
  const isOne = ids.length === 1;
  const some = <NamesOf what={what} />;
  if (does === "undo" && !isAgain) return <>Undone: moved {some}</>;
  return (
    <>
      {some}
      {what.did === "moved" && what.open
        ? ` ${isOne ? "is" : "are"} open again`
        : ` moved to ${records.optionName(what, to)}`}
      {isAgain && " again"}
      {hidden &&
        `, ${hidden.count < ids.length ? `${String(hidden.count)} of them ` : ""}hidden by the ${hidden.by}`}
    </>
  );
}
/** Which cards did not move, and why. */
export function KeptWhere({ act: { what }, kept }: { act: Act; kept: Kept[] }) {
  const { records, people } = useSource();
  const [first] = kept;
  if (!first || !("to" in what)) return null;
  const all = kept.length + (idsOf(what).some((id) => id === first.id) ? 0 : idsOf(what).length);
  if (first.field && first.reason !== "changed") {
    // Not where they go, but what somebody said with it.
    const { label } = records.column({ kind: what.kind, column: first.field }) ?? {};
    return first.reason === "removed"
      ? removed(label ?? "value")
      : `${label ?? "This"} was not accepted. Try again.`;
  }
  // The message stays while they go on to another record, so it always says which one it is about.
  const name = <NameOf id={first.id} missing={`an erased ${what.kind}`} />;
  if (first.reason === "removed")
    return all > 1 ? "This stage was removed" : <>The stage of {name} was removed</>;
  const count = kept.length.toLocaleString("en");
  const some = all > 1 ? `${count} of them` : name;
  if (first.reason !== "changed") {
    const says = kept.length === 1 ? "is" : "are";
    const where = first.reason === "trashed" ? "in the trash" : "not there any more";
    return (
      <>
        {some} {says} {where}
      </>
    );
  }
  const isSame = kept.every(
    ({ by, now }) => now === first.now && by?.person?.username === first.by?.person?.username,
  );
  if (!isSame) return <>Others moved {some}</>;
  const who = first.by ? whoIs(people, first.by) : "Somebody";
  if (what.did === "noted" && first.now === what.to)
    return (
      <>
        {who} changed {some} meanwhile
      </>
    );
  return (
    <>
      {who} moved {some} to {records.optionName(what, first.now)}
    </>
  );
}
/** Why nothing was changed in any of several records. */
export function whyNoneOf(problem: Act["problem"], label: string) {
  switch (problem) {
    case "changed":
      return "One of them was changed meanwhile. Try again.";
    case "missing":
      return "One of them is not there any more.";
    case "trashed":
      return "One of them is in the trash.";
    case "erased":
      return "Somebody in it was just erased. Take their name out of your text and try again.";
    case "only_reads":
      return onlyReads;
    case "removed":
      return removed(label);
    case "field_gone":
      return "Somebody deleted this field.";
    case "taken":
      return "Only one record can have this.";
    case "invalid":
      return "This does not fit.";
    case "too_many":
      return `The ${small(label)} can be changed for up to ${String(MOST_AT_ONCE)} at once.`;
    default:
      return whyNoOption(problem) ?? "Check your access and try again.";
  }
}

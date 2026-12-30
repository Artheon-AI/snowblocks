import { calledAmong } from "@/components/person";
import type { Act, Kept } from "@/sync/records/act";
import { isThere } from "@/sync/records/acts";
import { idsOf } from "@/sync/records/steps";
import { numbered, small } from "./changes";
import { removed } from "./notice";
import { NameOf } from "./record-link";
import { useCount } from "./record-mark";
import { personIn, useSource } from "./source";
import { howMany, StayedValue } from "./stayed";
import { whoIs } from "./who";

/** What an act comes down to once it is done. */
function Outcome({ act }: { act: Act }) {
  const { records } = useSource();
  const { what, does, isAgain, undone } = act;
  switch (what.did) {
    case "added":
    case "deleted":
    case "restored": {
      const name = <NameOf id={what.id} missing={`An erased ${what.kind}`} />;
      if (does === "add") return act.says ?? <>{name} is added</>;
      return isThere(act) ? <>{name} is back</> : <>{name} is in the trash</>;
    }
    case "trashed": {
      const all = `${what.ids.length.toLocaleString("en")} ${what.called}`;
      return isThere(act) ? `${all} are back` : `${all} are in the trash`;
    }
    case "set":
      return <SetTo what={what} />;
    case "moved":
    case "placed":
      return <MovedTo act={act} what={what} />;
    case "erased":
      return `${act.called ?? `The ${what.kind}`} is erased`;
    case "edited": {
      const name = <NameOf id={what.at.id} missing={`an erased ${what.at.kind}`} />;
      // The column of the name is called after the whole record.
      const label =
        what.at.column === "name" ? "name" : small(records.column(what.at)?.label ?? "value");
      return isAgain ? (
        <>
          Changed the {label} of {name} again
        </>
      ) : (
        <>
          Undone: changed the {label} of {name}
        </>
      );
    }
    case "changed": {
      const name = <NameOf id={what.id} missing={`an erased ${what.kind}`} />;
      return isAgain ? <>The change of {name} counts again</> : <>Undone: changed {name}</>;
    }
    case "save": {
      const count = what.records.toLocaleString("en");
      return isAgain
        ? `The change of ${count} records counts again`
        : `Undone: changed ${count} records`;
    }
    case "part": {
      const field = records.fields(what.kind)?.find((is) => is.field === what.field)?.name;
      const name = <NameOf id={what.id} missing={`an erased ${what.kind}`} />;
      const changed = field ? (
        <>
          the {small(field)} of {name}
        </>
      ) : (
        name
      );
      if (isAgain) return <>The change of {changed} counts again</>;
      return <>{field ?? name} is back to what it was</>;
    }
    case "run": {
      if (what.agent && !isAgain && !undone?.stayed_count)
        return `Everything ${what.agent} changed is back to what it was`;
      const all = undone?.changes ?? what.changes;
      const count = numbered(all, "change");
      return isAgain ? `The ${count} count${all === 1 ? "s" : ""} again` : `Took back ${count}`;
    }
  }
}

/** What several records say now. Of the owner it says that they have one. */
function SetTo({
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
  const { is, label } = records.column(what)!;
  if (is.type !== "person") return `${isInside ? small(label) : label} changed for ${all}`;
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
/** Where cards of a board are now, or that they went back. */
function MovedTo({
  act: { does, isAgain, hidden },
  what,
}: {
  act: Act;
  what: Extract<Act["what"], { did: "moved" | "placed" }>;
}) {
  const { records } = useSource();
  const { ids, kind, to } = what;
  const all = useCount(kind)(ids.length);
  const isOne = ids.length === 1;
  const some = isOne ? <NameOf id={ids[0]!} missing={`an erased ${kind}`} /> : all;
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
function KeptWhere({ act: { what, isUnsure }, kept }: { act: Act; kept: Kept[] }) {
  const { records, people } = useSource();
  const [first] = kept;
  if (!first || !("to" in what)) return null;
  const all = kept.length + (idsOf(what).some((id) => id === first.id) ? 0 : idsOf(what).length);
  if (first.reason === "removed") return "This stage was removed";
  const count = kept.length.toLocaleString("en");
  const some =
    all > 1 ? (
      `${count} of them` // Whoever dropped it long ago does not know any more which one it was.
    ) : isUnsure ? (
      <NameOf id={first.id} missing={`an erased ${what.kind}`} />
    ) : (
      "it"
    );
  if (first.reason !== "changed") {
    const says = `${count} of them ${kept.length === 1 ? "is" : "are"}`;
    const where = first.reason === "trashed" ? "in the trash" : "not there any more";
    return all > 1 ? `${says} ${where}` : `This is ${where}`;
  }
  const isSame = kept.every(
    ({ by, now }) => now === first.now && by?.person?.username === first.by?.person?.username,
  );
  if (!isSame) return <>Others moved {some}</>;
  return (
    <>
      {first.by ? whoIs(people, first.by) : "Somebody"} moved {some} to{" "}
      {records.optionName(what, first.now)}
    </>
  );
}
/** Why nothing was changed in any of several records. */
function whyNoneOf(problem: Act["problem"], label: string) {
  switch (problem) {
    case "changed":
      return "One of them was changed meanwhile. Try again.";
    case "missing":
      return "One of them is not there any more.";
    case "trashed":
      return "One of them is in the trash.";
    case "removed":
      return removed(label);
    default:
      return "Check your access and try again.";
  }
}

/** What a message says about an act. */
export function Words({ act }: { act: Act }) {
  const { records } = useSource();
  const { state, does, target, unsaved, problem, isUnsure, isAgain, undone, taken = [] } = act;
  if (unsaved) {
    const label = small(records.column(unsaved)?.label ?? "value");
    return (
      <>
        The {label} of <NameOf id={unsaved.id} missing={`an erased ${unsaved.kind}`} /> is not saved
      </>
    );
  }
  if (state === "waiting")
    return target
      ? "This waits for what you did before it."
      : "Not saved yet. It is taken back once it is.";
  if (state === "doing") return does === "undo" ? "Undoing…" : "Saving…";
  if (state === "refused" && act.kept) return <KeptWhere {...{ act }} kept={act.kept} />;
  if (state === "unknown" || (state === "refused" && isUnsure))
    return does === "undo" ? (
      "Could not confirm that this was taken back"
    ) : does === "erase" ? (
      `Could not confirm that ${act.called ?? "the record"} is erased`
    ) : (
      <>
        Could not confirm that <Outcome act={act} />
      </>
    );
  if (state === "refused") {
    const some = undone?.changes
      ? ` ${numbered(undone.changes, "change")} ${undone.changes === 1 ? "was" : "were"} taken back.`
      : "";
    if (problem === "forbidden") return `You can no longer change records.${some}`;
    if (act.what.did === "placed" && does === "undo")
      return problem === "changed"
        ? "Somebody moved it since, so it stays."
        : "This stays as it is.";
    if (act.what.did === "set" && does === "edit")
      return `Nothing was changed. ${whyNoneOf(problem, records.column(act.what)?.label ?? "Value")}`;
    if (problem === "options_for_admins")
      return "Nothing was taken back. Only the Owner and Admins change stages and reasons.";
    if (problem === "not_trashed") return "This is not in the trash any more, so it stays.";
    if (problem === "missing" && act.what.did === "trashed")
      return "Nothing was deleted. One of them is not there any more.";
    if (problem === "missing" || problem === "change_unknown") return "This is not there any more.";
    return `This was not accepted. Check your access and try again.${some}`;
  }
  if ((does === "edit" || does === "move") && !act.change) return "They all say that already";
  if (act.kept)
    return (
      <>
        <Outcome act={act} />. <KeptWhere {...{ act }} kept={act.kept} />
      </>
    );
  if (act.what.did === "set" && does === "undo" && undone?.records)
    return (
      <>
        {!isAgain && "Undone: "}
        <SetTo what={act.what} isInside={!isAgain} />
        {isAgain && " again"}
        {undone.stayed_count > 0 && `, but ${howMany(undone)}.`}
      </>
    );
  if (undone && !undone.changes)
    return isAgain ? "This counts again already" : "This was taken back already";
  const stayed = undone?.stayed_count ?? 0;
  const [first] = undone?.stayed ?? [];
  if (stayed && first) {
    if (stayed === 1 && !undone!.records) return <StayedValue one={first} />;
    // What came or went as a whole can be the one that stayed.
    const isIt =
      "id" in act.what &&
      !!undone!.stayed.some((one) => "id" in act.what && one.id === act.what.id);
    return (
      <>
        {!undone!.records ? (
          "Nothing was taken back"
        ) : isIt ? (
          "Took back a part of it"
        ) : (
          <Outcome act={act} />
        )}
        {undone!.records ? ", but " : ": "}
        {howMany(undone!)}. {stayed === 1 && <StayedValue one={first} />}
      </>
    );
  }
  const holder = taken[0]?.has;
  const isOfOne = holder && taken.every(({ has }) => has?.id === holder.id);
  if (taken.length)
    return (
      <>
        <Outcome act={act} />, without{" "}
        {taken.map(({ value }) => String(value as string)).join(", ")}.{" "}
        {isOfOne ? (
          <>
            <NameOf id={holder.id} missing="Another record" /> has{" "}
            {taken.length === 1 ? "it" : "them"} now.
          </>
        ) : (
          holder && "Others have them now."
        )}
      </>
    );
  return <Outcome act={act} />;
}

import type { Act } from "@/sync/records/act";
import { isThere } from "@/sync/records/act";
import type { RecordsOfPage } from "@/sync/records/records";
import { numbered, small } from "./changes";
import { NameOf } from "./record-link";
import { useLook } from "./record-mark";
import { forAdmins, onlyAdmins } from "./refused";
import { useSource } from "./source";
import { howMany, StayedValue } from "./stayed";
import { KeptWhere, MovedTo, NamesOf, SetTo, useLeft, whyNoneOf } from "./where";

/** What an act comes down to once it is done. */
function Outcome({ act }: { act: Act }) {
  const { records, block } = useSource();
  const { what, does, state, isAgain, undone } = act;
  const { Stays, gone } = useLook("kind" in what ? what.kind : undefined) ?? {};
  const own = block.words?.(act);
  if (own) return own;
  switch (what.did) {
    case "added":
    case "deleted":
    case "restored": {
      const name = <NameOf id={what.id} missing={`An erased ${what.kind}`} />;
      if (does === "add") return act.says ?? <>{name} is added</>;
      if (isThere(act)) return <>{name} is back</>;
      return (
        <>
          {name} {gone ?? "is in the trash"}
          {Stays && state === "done" && <Stays id={what.id} />}
        </>
      );
    }
    case "finished":
    case "reopened": {
      const name = <NameOf id={what.id} missing={`An erased ${what.kind}`} />;
      if (does === "undo" && !isAgain)
        return `Undone: ${what.did === "finished" ? `finished a ${what.kind}` : `opened a ${what.kind} again`}`;
      if (what.did === "reopened") return <>{name} is open again</>;
      // Where it stands within a sentence it is one itself.
      return state === "done" ? <>Done: {name}</> : <>{name} is done</>;
    }
    case "completed":
      return `${what.ids.length.toLocaleString("en")} are done`;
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
    case "noted": {
      const all = <NamesOf what={what} />;
      if (does === "undo" && !isAgain) return <>Undone: changed {all}</>;
      return (
        <>
          Changed {all}
          {isAgain && " again"}
        </>
      );
    }
    case "edited": {
      const name = <NameOf id={what.at.id} missing={`an erased ${what.at.kind}`} />;
      // The column of the name is called after the whole record.
      const label = what.at.column === "name" ? "name" : fieldIn(records, what.at);
      return isAgain || does === "edit" ? (
        <>
          Changed the {label} of {name}
          {isAgain && " again"}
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
    // The block that has them says more.
    case "option":
      return `${what.name} is ${what.what}`;
    case "field": {
      const name = `The field ${what.name}`;
      if (does === "delete") return `${name} is deleted`;
      if (does === "restore") return `${name} is back`;
      if (does === "erase") return `${name} is erased`;
      const did = {
        added: "added",
        edited: "changed",
        removed: "deleted",
        restored: "brought back",
        erased: "erased",
      };
      const said = `${did[what.what]} the field ${what.name}`;
      return isAgain ? `${said.charAt(0).toUpperCase()}${said.slice(1)} again` : `Undone: ${said}`;
    }
    case "setting":
      return `Undone: changed ${what.called}`;
    case "run": {
      if (what.agent && !isAgain && !undone?.stayed_count && !undone?.erased)
        return `Everything ${what.agent} changed is back to what it was`;
      const all = undone?.changes ?? what.changes;
      const count = numbered(all, "change");
      if (isAgain) return `The ${count} count${all === 1 ? "s" : ""} again`;
      const erased = undone?.erased ?? 0;
      return `Took back ${count}${erased ? `. What ${numbered(erased, "other")} did was erased since` : ""}`;
    }
  }
}

/** What a field is called within a sentence, such as "closing day". */
const fieldIn = (records: RecordsOfPage, at: { kind: string; column: string }) =>
  records.words(at.kind)[at.column]?.what ?? small(records.columnOnce(at)?.label ?? "value");

/** What a message says about an act. */
export function Words({ act }: { act: Act }) {
  const { records, block } = useSource();
  const [left] = useLeft()(act);
  const { state, does, target, unsaved, problem, isUnsure, isAgain, undone, taken = [] } = act;
  if (unsaved) {
    const label = fieldIn(records, unsaved);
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
    const own = block.why?.(act);
    if (own) return own;
    const some = undone?.changes
      ? ` ${numbered(undone.changes, "change")} ${undone.changes === 1 ? "was" : "were"} taken back.`
      : "";
    if (problem === "forbidden") return `You can no longer change records.${some}`;
    if (act.what.did === "placed" && does === "undo")
      return problem === "changed"
        ? "Somebody moved it since, so it stays."
        : "This stays as it is.";
    if (act.what.did === "set" && does === "edit")
      return `Nothing was changed. ${whyNoneOf(problem, records.column(act.what)?.label ?? act.what.label)}`;
    if (problem === "options_for_admins")
      return does === "undo" ? forAdmins : `Nothing was saved. ${onlyAdmins}`;
    if (does === "erase" && problem === "changed")
      return `${act.called ?? "The record"} is not erased. Something else would go by now than you were shown.`;
    if (problem === "not_trashed") return "This is not in the trash any more, so it stays.";
    if (problem === "missing" && act.what.did === "trashed")
      return "Nothing was deleted. One of them is not there any more.";
    if (problem === "change_unknown") return "Nothing of this is left to take back.";
    if (problem === "missing") return "This is not there any more.";
    return `This was not accepted. Check your access and try again.${some}`;
  }
  if ((does === "edit" || does === "move") && !act.change)
    return left ?? block.words?.(act) ?? "They all say that already";
  if (act.kept)
    return (
      <>
        <Outcome act={act} />. <KeptWhere {...{ act }} kept={act.kept} />
      </>
    );
  if (act.what.did === "set" && does === "undo" && undone?.records)
    return (
      <>
        {block.words?.(act) ?? (
          <>
            {!isAgain && "Undone: "}
            <SetTo what={act.what} isInside={!isAgain} />
            {isAgain && " again"}
          </>
        )}
        {undone.stayed_count > 0 && `, but ${howMany(undone)}.`}
      </>
    );
  if (undone && !undone.changes)
    return undone.erased
      ? "Nothing of this is left to take back"
      : isAgain
        ? "This counts again already"
        : "This was taken back already";
  if (act.what.did === "field" && undone?.stayed.some(({ because }) => because === "erased"))
    return `The field ${act.what.name} is gone for good. Somebody erased it.`;
  const stayed = undone?.stayed_count ?? 0;
  const [first] = undone?.stayed ?? [];
  /** Whether it did anything, also when that was no record. */
  const isPart =
    !!undone && (undone.records > 0 || !!undone.options?.length || !!undone.shapes?.length);
  if (stayed && first) {
    if (stayed === 1 && !isPart) return <StayedValue one={first} />;
    // What came or went as a whole can be the one that stayed.
    const isIt =
      "id" in act.what &&
      !!undone!.stayed.some((one) => "id" in act.what && one.id === act.what.id);
    return (
      <>
        {!isPart ? (
          "Nothing was taken back"
        ) : isIt ? (
          "Took back a part of it"
        ) : (
          <Outcome act={act} />
        )}
        {isPart ? ", but " : ": "}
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

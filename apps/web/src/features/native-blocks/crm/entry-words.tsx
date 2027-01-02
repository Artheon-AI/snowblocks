import type { ReactNode } from "react";

import { calledAmong } from "@/components/person";
import { NameOf } from "@/features/records/record-link";
import { personIn, useSource } from "@/features/records/source";
import { whyNoneOf } from "@/features/records/where";
import { dayLabel } from "@/lib/days";
import { useToday } from "@/lib/today";
import type { Act } from "@/sync/records/act";
import { isThere } from "@/sync/records/act";
import { useOf } from "@/sync/records/use-records";
import type { TaskData } from "./tasks/tasks-of";

/** A note by its title. One without a title has no name that anybody would know it by. */
function Titled({ id }: { id: string }) {
  const { records } = useSource();
  const title = useOf(
    records,
    id,
    () => (records.get(id) as { title?: string } | undefined)?.title,
  );
  return title || "The note";
}

/** How many they are at the start of a message, or after other words. */
const count = (all: number, isFirst: boolean) =>
  all === 1 ? `${isFirst ? "One" : "one"} task` : `${all.toLocaleString("en")} tasks`;
const many = (count: number) => (count === 1 ? "a task" : `${count.toLocaleString("en")} tasks`);
/** The same of tasks, one or several of them. */
function wordsOfTasks(act: Act): ReactNode {
  const { what, does, isAgain, state, change } = act;
  if (does === "undo" && !isAgain)
    switch (what.did) {
      case "added":
        return (
          <>
            Undone: added “<NameOf id={what.id} missing="an erased task" />”
          </>
        );
      case "deleted":
        return "Undone: deleted a task";
      case "restored":
        return "Undone: brought something back";
      case "completed":
        return `Undone: finished ${many(what.ids.length)}`;
      case "changed":
      case "edited":
        return "Undone: changed a task";
      case "set":
        return `Undone: changed ${many(what.ids.length)}`;
      case "trashed":
        return `Undone: deleted ${many(what.ids.length)}`;
      default:
        return undefined;
    }
  const isDone = state === "done";
  const again = isAgain ? " again" : "";
  switch (what.did) {
    case "finished":
      return does === "finish" && isDone && !change ? <DoneBefore id={what.id} /> : undefined;
    case "completed":
      if (does === "finish" && isDone && !change) return "They were all done already";
      return `${count(what.ids.length, isDone)} done${again}`;
    case "set":
      return <SetTo {...{ what, isDone, again }} isSame={does === "edit" && isDone && !change} />;
    case "trashed":
      return `${count(what.ids.length, isDone)} deleted${again}`;
    case "deleted":
      return isThere(act) ? undefined : (
        <>
          <NameOf id={what.id} missing="An erased task" /> is deleted
        </>
      );
    default:
      return undefined;
  }
}

/** Two people finished it, and the first one counts. */
function DoneBefore({ id }: { id: string }) {
  const source = useSource();
  const { records, me, people } = source;
  const by = useOf(
    records,
    id,
    () => (records.seen(id) as TaskData | undefined)?.finished_by ?? undefined,
  );
  const name = <NameOf id={id} missing="an erased task" />;
  const found = by && by !== me ? personIn(source, by) : undefined;
  return found ? (
    <>
      {calledAmong(people, found.person)} finished {name} already
    </>
  ) : (
    <>{name} was done already</>
  );
}

/** Another day or another person, for one task by its name or for several by their number. */
function SetTo({
  what: { ids, column, want, isNamed },
  isDone,
  again,
  isSame,
}: {
  what: Extract<Act["what"], { did: "set" }>;
  isDone: boolean;
  again: string;
  /** It changed nothing. */
  isSame: boolean;
}) {
  const source = useSource();
  const today = useToday(source.zone);
  const [first] = ids;
  const some =
    isNamed && first ? <NameOf id={first} missing="An erased task" /> : count(ids.length, isDone);
  const person = column === "owner" && want ? personIn(source, want)?.person : undefined;
  if (isSame) return isNamed ? <>{some} says that already</> : undefined;
  if (column === "due")
    return (
      <>
        {some} {want ? `moved to ${dayLabel(want, today)}` : "without a date"}
        {again}
      </>
    );
  return (
    <>
      {some} {person ? `assigned to ${calledAmong(source.people, person, true)}` : "changed"}
      {again}
    </>
  );
}

/** Why the server refused what somebody did to tasks, if the common words say too little. */
export function whyNotTasks({ what, does, problem }: Act): ReactNode {
  if (does === "undo" || problem === "forbidden") return undefined;
  if (what.did === "finished" && problem === "trashed")
    return (
      <>
        <NameOf id={what.id} missing="An erased task" /> is in the trash
      </>
    );
  if (what.did === "completed" && what.kind === "task")
    return `Nothing was finished. ${whyNoneOf(problem, "Task")}`;
  if (what.did !== "set" || !what.isNamed || what.kind !== "task") return undefined;
  const why =
    problem === "changed"
      ? "Somebody changed it meanwhile."
      : problem === "trashed"
        ? "It is in the trash."
        : problem === "missing"
          ? "It is not there any more."
          : "Check your access and try again.";
  return (
    <>
      <NameOf id={what.ids[0]!} missing="An erased task" /> was not moved. {why}
    </>
  );
}

/** What the messages say of tasks, notes and files, which people write and put on records. */
export function wordsOfEntry(act: Act): ReactNode {
  const { what, does, isAgain } = act;
  const isOfTasks =
    what.did === "edited"
      ? what.at.kind === "task"
      : what.did === "trashed"
        ? what.called === "tasks"
        : "kind" in what && what.kind === "task";
  if (isOfTasks) return wordsOfTasks(act);
  const { kind, id } = what.did === "edited" ? what.at : "id" in what ? what : { kind: "", id: "" };
  if (kind !== "note" && kind !== "file") return undefined;
  const isNote = kind === "note";
  if (does === "undo" && !isAgain)
    switch (what.did) {
      case "added":
        return isNote ? (
          "Undone: added a note"
        ) : (
          <>
            Undone: added <NameOf id={id} missing="an erased file" />
          </>
        );
      case "deleted":
        return isNote ? "Undone: deleted a note" : "Undone: removed a file";
      case "restored":
        return "Undone: brought something back";
      case "changed":
      case "edited":
        return isNote ? "Undone: changed a note" : undefined;
      default:
        return undefined;
    }
  if (isNote && what.did === "deleted" && !isThere({ what, does, isAgain } as Act))
    return (
      <>
        <Titled id={id} /> is deleted
      </>
    );
  return undefined;
}

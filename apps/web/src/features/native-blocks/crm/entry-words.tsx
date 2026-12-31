import type { ReactNode } from "react";

import { NameOf } from "@/features/records/record-link";
import { useSource } from "@/features/records/source";
import type { Act } from "@/sync/records/act";
import { isThere } from "@/sync/records/acts";
import { useOf } from "@/sync/records/use-records";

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

const many = (count: number) => (count === 1 ? "a task" : `${count.toLocaleString("en")} tasks`);
/** The same of tasks, one or several of them. */
function wordsOfTasks({ what, does, isAgain }: Act): ReactNode {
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
  if (what.did !== "deleted" || isThere({ what, does, isAgain } as Act)) return undefined;
  return (
    <>
      <NameOf id={what.id} missing="An erased task" /> is deleted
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

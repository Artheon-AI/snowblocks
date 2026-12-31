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

/** What the messages say of notes and files, which people write and put on records. */
export function wordsOfEntry({ what, does, isAgain }: Act): ReactNode {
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

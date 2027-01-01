import { useSyncExternalStore } from "react";

import { useSource } from "@/features/records/source";
import { useSeen } from "@/sync/records/use-records";
import { gistIn, gistOf } from "./gist";
import type { NoteRecord } from "./note-head";
import { useNames } from "./use-names";

/** What a closed note says: its title and its first words, also those that are not saved yet. */
export function useWords(id: string) {
  const { records } = useSource();
  const { writing } = records;
  const note = useSeen(records, id) as NoteRecord | undefined;
  const nameOf = useNames(id);
  const watch = (changed: () => void) => writing.watch(id, changed);
  /** What this person wrote in it and the server does not have yet. */
  const [title, text] = [
    useSyncExternalStore(watch, () => writing.text(id, "title")),
    useSyncExternalStore(watch, () => writing.text(id, "text")),
  ];
  const isUnsaved = useSyncExternalStore(watch, () => writing.state(id).isUnsaved);
  const words = text ?? note?.text;
  return {
    note,
    isRead: !!note || text !== undefined,
    title: (title ?? note?.title)?.trim() || "Untitled",
    gist: (words == null ? gistIn(note?.excerpt ?? "") : gistOf(words, nameOf)) || "Empty",
    isUnsaved,
  };
}

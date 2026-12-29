import { useEffect, useEffectEvent, type RefObject } from "react";

import { called } from "@/components/person";
import { chooseIn } from "@/features/records/picker";
import { isTrashed, useSource, wordsOf } from "@/features/records/source";
import { linkedFrom, wayOf } from "@/features/records/way";
import type { At } from "@/sync/records/edits";
import { copied, OWN, pasted, theOne } from "./clipboard";

/** Copies from the selected cell of a table, and pastes into it, while the table has the keyboard. */
export function useClipboard(
  box: RefObject<HTMLElement | null>,
  at: At | undefined,
  /** Opens the cell, which says why nothing can be pasted there. */
  edit: () => void,
  say: (problem: string) => void,
) {
  const source = useSource();
  const { records, canEdit, members } = source;
  /** The value that the selected cell shows, with what it is. */
  function valueAt(cell: At) {
    const [borrows, linked] = [records.borrows(cell), linkedFrom(records, cell)];
    if (linked === "" && !borrows) return undefined;
    const from = borrows && linked ? { ...cell, kind: borrows.kind, id: linked } : cell;
    const [{ is }, { text }] = [records.column(from)!, records.cell(from)];
    return isTrashed(records, is, text) ? undefined : { is, text };
  }
  function copy(event: ClipboardEvent) {
    const value = at && valueAt(at);
    if (!value || !event.clipboardData) return;
    const all = copied(value.is, value.text, wordsOf(source, value.is, value.text));
    for (const [type, text] of Object.entries(all)) event.clipboardData.setData(type, text);
  }
  /** All that something else in a cell takes away, such as a company with the job title there. */
  const seenIn = (cell: At) => {
    const seen = records.seen(cell.id);
    return JSON.stringify(seen && records.column(cell)!.edit(seen, ""));
  };
  async function paste(event: ClipboardEvent) {
    if (!at || !event.clipboardData) return;
    const way = wayOf(records, at, canEdit);
    if (way !== "free") return edit();
    const { is, label } = records.column(at)!;
    const given = {
      words: event.clipboardData.getData("text/plain"),
      own: event.clipboardData.getData(OWN),
    };
    const people = [...(members?.values() ?? [])].map((member) => ({
      ...{ id: member.account_id, name: member.name, called: called(member) },
    }));
    let what = pasted({ is, label }, given, people);
    if (what && "find" in what && is.type === "link") {
      const before = seenIn(at);
      const answer = await records.find(is.kind, what.find);
      // Nobody replaces what they did not see.
      if (seenIn(at) !== before || wayOf(records, at, canEdit) !== "free")
        return say("This changed meanwhile. Paste again.");
      what = answer
        ? theOne(answer.found, what.find, `No ${is.kind} is called “${what.find}”.`)
        : { problem: "Could not search. Check your connection." };
    }
    if (what && "problem" in what) say(what.problem);
    else if (what && "text" in what) chooseIn(records, at, what.text);
  }
  const onClipboard = useEffectEvent((event: ClipboardEvent) => {
    if (document.activeElement !== box.current || !at) return;
    event.preventDefault();
    if (event.type === "copy") copy(event);
    if (event.type === "paste") void paste(event);
  });
  // These happen where somebody last marked a text, and not where the keyboard is. Safari copies
  // and pastes without a marked text only once a page says beforehand that it can.
  useEffect(() => {
    const all = ["beforecopy", "copy", "beforepaste", "paste"] as const;
    const hear = (event: Event) => onClipboard(event as ClipboardEvent);
    for (const what of all) document.addEventListener(what, hear);
    return () => {
      for (const what of all) document.removeEventListener(what, hear);
    };
  }, []);
}

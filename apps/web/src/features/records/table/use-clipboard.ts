import { useEffect, useEffectEvent, type RefObject } from "react";

import { called } from "@/components/person";
import { useSay } from "@/features/records/messages";
import { chooseIn, hiddenIn } from "@/features/records/picker";
import { isTrashed, useSource, wordsOf } from "@/features/records/source";
import { goneFrom, linkedFrom, shownAt, wayOf, writtenAt, type Way } from "@/features/records/way";
import { todayIn } from "@/lib/days";
import { kindsOf, linesOf } from "@/sync/records/columns";
import type { At } from "@/sync/records/edits";
import { readValue } from "@/sync/records/reading";
import type { OwnCell } from "./own-cell";
import { copied, OWN, pasted, theOne } from "./clipboard";

/** Copies from the selected cell of a table, and pastes into it, while the table has the keyboard. */
export function useClipboard(
  box: RefObject<HTMLElement | null>,
  selected: At | undefined,
  /** Opens the cell, which says where its value is changed. */
  edit: () => void,
  /** What the block shows there in place of the value. */
  special: OwnCell | undefined,
) {
  const say = useSay();
  const refuse = (why: string) => say("Nothing was pasted", { why });
  const source = useSource();
  const { records, canEdit, members, zone } = source;
  /** The value that the selected cell shows, with what it is. */
  function valueAt(cell: At) {
    if (linkedFrom(records, cell) === "" && !records.borrows(cell)) return undefined;
    const at = records.changedIn(shownAt(records, cell));
    const { is, isAll } = records.column(at)!;
    const all = isAll ? linesOf(records.cell(at).text) : [records.cell(at).text];
    const shown = all.filter((one) => !isTrashed(records, is, one));
    if (!shown.length) return undefined;
    const words = shown.map((one) => wordsOf(source, is, one)).join(", ");
    return { is, text: shown.join("\n"), words };
  }
  function copy(event: ClipboardEvent) {
    const value = selected && valueAt(selected);
    if (!value || !event.clipboardData) return;
    const all = copied(value.is, value.text, value.words);
    for (const [type, text] of Object.entries(all)) event.clipboardData.setData(type, text);
  }
  /** All that something else in a cell takes away, such as a company with the job title there. */
  const seenIn = (cell: At) => {
    const seen = records.seen(cell.id);
    return JSON.stringify(seen && records.column(cell)?.edit(seen, ""));
  };
  async function paste(event: ClipboardEvent) {
    if (!selected || !event.clipboardData) return;
    const way = wayOf(records, selected, canEdit);
    if (way === "elsewhere") edit();
    if (way !== "free") return refuse(whyNot(selected, way));
    const at = records.changedIn(writtenAt(records, selected));
    const { is, label, isAll } = records.column(at)!;
    const given = {
      words: event.clipboardData.getData("text/plain"),
      own: event.clipboardData.getData(OWN),
    };
    const people = [...(members?.values() ?? [])].map((member) => ({
      ...{ id: member.account_id, name: member.name, called: called(member) },
    }));
    const today = todayIn(zone);
    const before = is.type === "money" ? readValue(is, records.cell(at).text) : undefined;
    const about = { today, days: records.daysOf(at, today), before };
    let what = pasted({ is, label, ...(isAll && { isAll }) }, given, people, about);
    if (what && "find" in what && is.type === "link") {
      const before = seenIn(at);
      const answer = await records.findAny(kindsOf(is), what.find);
      // Nobody replaces what they did not see.
      if (
        seenIn(at) !== before ||
        writtenAt(records, selected).id !== at.id ||
        wayOf(records, selected, canEdit) !== "free"
      )
        return refuse("This changed meanwhile. Paste again.");
      what = answer
        ? theOne(answer.found, what.find, `No ${is.kind} is called “${what.find}”.`)
        : { problem: "Could not search. Check your connection." };
    }
    if (!what) return;
    if ("problem" in what) return refuse(what.problem);
    if (!("text" in what)) return;
    const { edit: change } = records.column(at)!;
    const seen = records.seen(at.id);
    const text = isAll ? [...hiddenIn(records, at), what.text].join("\n") : what.text;
    const isOther = !seen || change(seen, text).length > 0;
    if (!chooseIn(source, at, text)) return;
    // What is there already is nothing to take back.
    say("1 cell pasted", { isChange: isOther });
  }
  function whyNot(cell: At, way: Way) {
    const { label, needs, via } = records.column(cell)!;
    if (!canEdit) return "Viewers can look at records, and not change them.";
    if (way === "unread") return "This is still loading. Paste again.";
    if (goneFrom(records, cell.id)) return "This is in the trash.";
    if (special) return special.takesNothing;
    if (via && !linkedFrom(records, cell))
      return `This ${cell.kind} has no ${via.label.toLowerCase()}.`;
    if (way !== "elsewhere") return records.barred(cell) ?? `${label} cannot be changed.`;
    const borrows = records.borrows(cell);
    return borrows
      ? `The ${label.toLowerCase()} is that of the ${borrows.kind}.`
      : `A ${label.toLowerCase()} needs a ${needs}.`;
  }
  const onClipboard = useEffectEvent((event: ClipboardEvent) => {
    if (document.activeElement !== box.current || !selected) return;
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

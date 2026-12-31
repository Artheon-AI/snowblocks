import type { Tab } from "@/features/tabs/model";
import { createLineHeights } from "@/features/records/use-lines";
import { pageOf } from "@/lib/place";
import { fold } from "@/lib/fold";
import type { RecordsOfPage } from "@/sync/records/records";
import type { Named, Writer } from "@/sync/records/types";

/** What somebody looks for among all notes. */
export type Asked = {
  search: string;
  /** Who wrote them. */
  by?: Writer | undefined;
  /** The record that they are about. */
  about?: Named | undefined;
};
const nothing: Asked = { search: "" };
export const isAsking = ({ search, by, about }: Asked) => !!fold(search).trim() || !!by || !!about;

/** As high as a row with two lines of text is. */
const ROW = 84;
/**
 * What one visit to the page with all notes keeps while they open one after another, look at a
 * record and come back. Like the way of a tab it is only in memory.
 */
function createKept() {
  let asked = nothing;
  let top = 0;
  let hasNarrowed = false;
  const watching = new Set<() => void>();
  return {
    key: crypto.randomUUID(),
    get: () => asked,
    ask: (change: Partial<Asked>) => {
      asked = { ...asked, ...change };
      watching.forEach((tell) => tell());
    },
    watch: (changed: () => void) => {
      watching.add(changed);
      return () => void watching.delete(changed);
    },
    /** How far the list is scrolled. */
    top: () => top,
    scroll: (to: number) => void (top = to),
    heights: createLineHeights(ROW),
    /** They look for something else now, so the open note can be none of what is left. */
    hasNarrowed: () => hasNarrowed,
    narrow: (is: boolean) => void (hasNarrowed = is),
  };
}
export type Kept = ReturnType<typeof createKept>;

const all = new WeakMap<RecordsOfPage, Map<string, Kept>>();
const ofSteps = (records: RecordsOfPage) => {
  const known = all.get(records) ?? new Map<string, Kept>();
  all.set(records, known);
  return known;
};
const isNotes = (one: Pick<Tab, "place"> | undefined) => !!one && pageOf(one.place) === "crm-notes";
/**
 * What this step of a tab keeps. A note that was opened from the page goes on in the same list. The
 * page itself begins anew, so whoever comes from the menu finds all notes.
 */
export function keptAt(records: RecordsOfPage, { step, place, back: [before] }: Tab): Kept {
  const steps = ofSteps(records);
  const known = steps.get(step);
  if (known) return known;
  const goesOn = place !== "crm-notes" && isNotes(before);
  const kept = (goesOn && steps.get(before!.step)) || createKept();
  steps.set(step, kept);
  return kept;
}
/** Another step belongs to the same visit. */
export const keepAt = (records: RecordsOfPage, step: string, kept: Kept) =>
  void ofSteps(records).set(step, kept);
/** Whether the step before belongs to it, so that nobody needs one more for the next note. */
export const isKeptBefore = (records: RecordsOfPage, { back: [before] }: Tab, kept: Kept) =>
  isNotes(before) && ofSteps(records).get(before!.step) === kept;

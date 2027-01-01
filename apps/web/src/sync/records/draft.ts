import type { Adds, KeptWriting, KeptWritings } from "./written";

/** What somebody types in the window for a new record, which is no record before they add it. */
export type Draft = { id: string; texts: Record<string, string>; adds: Adds };

/**
 * It is kept where the texts are that wait, so a closed window, tab or browser takes nothing. Each
 * window of the browser has its own while it is open, and the next one that opens finds it.
 */
export function createDraft(kept: Pick<KeptWritings, "set" | "delete" | "takeDraft" | "restDraft">) {
  let open: Draft | undefined;
  let hasWords = false;
  const own = (texts: Draft["texts"]): KeptWriting["own"] =>
    Object.fromEntries(
      Object.entries(texts).map(([field, mine]) => [field, { base: "", saved: "", mine }]),
    );
  return {
    /** The one that they left, or an empty one. The same until it is closed. */
    open(kind: string): Draft {
      if (open) return open;
      const left = kept.takeDraft(kind);
      hasWords = !!left;
      const texts = Object.entries(left?.own ?? {}).map(([field, { mine }]) => [field, mine]);
      return (open = {
        id: left?.id ?? crypto.randomUUID(),
        texts: Object.fromEntries(texts) as Draft["texts"],
        adds: left?.adds ?? {},
      });
    },
    /** False if the browser has no room, so it goes with this page. Without a word nothing is kept. */
    keep(kind: string, { id, texts, adds }: Draft) {
      if (open?.id !== id) return true;
      open = { id, texts, adds };
      hasWords = Object.values(texts).some((text) => text.trim());
      if (hasWords)
        return kept.set({ kind, id, version: 0, own: own(texts), adds, isDraft: true }) !== "here";
      kept.delete(id);
      return true;
    },
    /** The window is closed, and has it again when it opens. */
    close() {
      if (open && hasWords) kept.restDraft(open.id);
      open = undefined;
    },
    /** They gave it up, or it is a record by now. */
    drop() {
      if (open) kept.delete(open.id);
      open = undefined;
    },
  };
}

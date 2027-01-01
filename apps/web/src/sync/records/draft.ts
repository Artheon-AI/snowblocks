import { createTold } from "./told";
import type { Adds, KeptWriting, KeptWritings } from "./written";

/** What somebody types in the window for a new record, which is no record before they add it. */
export type Draft = {
  kind: string;
  id: string;
  texts: Record<string, string>;
  /** What it says beside them, such as whom it is about. */
  adds: Adds;
};
/** How long a long text is only in memory. A short one is kept at once. */
const [SHORT, STORE] = [5_000, 250];

/**
 * It is kept where the texts are that wait, so a closed window, tab or browser takes nothing. Each
 * window of the browser has its own while it is open, and the next one that opens finds it.
 */
export function createDraft(
  kept: Pick<KeptWritings, "set" | "delete" | "takeDraft" | "restDraft">,
) {
  const told = createTold();
  let open: Draft | undefined;
  let isOnlyHere = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const hasWords = ({ texts }: Draft) => Object.values(texts).some((text) => text.trim());
  function flush() {
    clearTimeout(timer);
    timer = undefined;
    if (!open) return;
    const { kind, id, texts, adds } = open;
    const own: KeptWriting["own"] = Object.fromEntries(
      Object.entries(texts).map(([field, mine]) => [field, { base: "", saved: "", mine }]),
    );
    // Without a word there is nothing to come back to.
    if (!hasWords(open)) kept.delete(id);
    const is = hasWords(open) && kept.set({ kind, id, version: 0, own, adds, isDraft: true });
    if (isOnlyHere === (is === "here")) return;
    isOnlyHere = is === "here";
    told.tell("here");
  }
  /** From now on this page does not write it down any more. */
  function release() {
    clearTimeout(timer);
    timer = open = undefined;
    isOnlyHere = false;
  }
  return {
    /** The one that they left, or an empty one. The same until it is closed. */
    open(kind: string): Draft {
      if (open) return open;
      const left = kept.takeDraft(kind);
      const texts = Object.entries(left?.own ?? {}).map(([field, { mine }]) => [field, mine]);
      const id = left?.id ?? crypto.randomUUID();
      open = {
        kind,
        id,
        texts: Object.fromEntries(texts) as Draft["texts"],
        adds: left?.adds ?? {},
      };
      return open;
    },
    isOpen: () => !!open,
    type(draft: Draft) {
      if (open?.id !== draft.id) return;
      open = draft;
      const isLong = Object.values(draft.texts).some((text) => text.length > SHORT);
      if (isLong) timer ??= setTimeout(flush, STORE);
      else flush();
    },
    flush,
    /** The window is closed, and has it again when it opens. */
    close() {
      flush();
      if (open && hasWords(open)) kept.restDraft(open.id);
      release();
    },
    /** They gave it up. */
    drop() {
      if (open) kept.delete(open.id);
      release();
    },
    release,
    /** It is no record after all, so the window goes on with it. */
    takeBack(draft: Draft) {
      open = draft;
      flush();
    },
    /** The browser has no room for it, so it goes with this page. */
    isOnlyHere: () => isOnlyHere,
    watch: (changed: () => void) => told.watch("here", changed),
  };
}

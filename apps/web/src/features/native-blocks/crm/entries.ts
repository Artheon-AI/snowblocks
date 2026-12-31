import type { Kind } from "@/sync/records/types";

/** A task, a note and a file are each about companies, contacts and deals, in one field. */
const links = ["about"];

export const tasks: Kind = {
  name: "task",
  links,
  finishes: { at: "finished_at", by: "finished_by" },
  words: {
    due: { what: "due day" },
    // Whoever finishes it is the one who did that change.
    finished_at: {
      set: "finished {it}",
      cleared: "opened {it} again",
      along: { finished_by: null },
    },
  },
};
export const notes: Kind = { name: "note", links };
export const files: Kind = { name: "file", links };

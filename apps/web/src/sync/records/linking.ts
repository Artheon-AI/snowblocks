import { cellOf } from "./columns";
import type { At } from "./edits";
import type { Named } from "./types";
import type { Adds } from "./written";

/**
 * What people chose for a new record while its first save was on its way. It waits until somebody
 * knows the fields of its kind, and is then saved as in any other cell.
 */
export function createLinking({
  knows,
  learn,
  set,
  counted,
}: {
  knows: (kind: string) => boolean;
  learn: (kind: string) => void;
  set: (at: At, text: string) => void;
  /** Another number of them waits. */
  counted: () => void;
}) {
  let waiting: { record: Named; adds: Adds }[] = [];
  function go() {
    const ready = waiting.filter(({ record }) => knows(record.kind));
    waiting = waiting.filter((one) => !ready.includes(one));
    for (const one of ready)
      // One that breaks says so and waits on, and keeps no other one from being saved.
      try {
        const { record, adds } = one;
        for (const [field, those] of Object.entries(adds))
          if (Array.isArray(those)) {
            const ids = those.map(({ id }: Named) => id);
            set({ ...record, column: cellOf.all(field) }, ids.join("\n"));
          }
      } catch (error) {
        waiting.push(one);
        reportError(error);
      }
    if (ready.length) counted();
  }
  return {
    /** Somebody knows the fields of another kind. */
    go,
    unsaved: () => waiting.length,
    add(record: Named, adds: Adds) {
      waiting.push({ record, adds });
      counted();
      go();
      if (waiting.length) learn(record.kind);
    },
  };
}

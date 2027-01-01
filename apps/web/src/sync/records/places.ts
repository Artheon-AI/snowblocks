import { namedIn } from "./named";
import type { createSaid } from "./said";
import type { createTold } from "./told";
import type { Writing } from "./written";

/** Where somebody is shown what they wrote while no list has it, or has it no more. */
export function createPlaces({
  all,
  said: { isDirty, isNeeding },
  told,
  changed,
}: {
  all: Map<string, Writing>;
  said: ReturnType<typeof createSaid>;
  told: ReturnType<typeof createTold>;
  changed: (one: Writing) => void;
}) {
  /** The records on whose pages somebody sees the notes. */
  const visited = new Map<string, number>();
  /** Until a list has a new one, only this page can show it there. */
  const isAwaited = (one: Writing) => !!one.isNew && !one.adds && !!visited.get(one.on ?? "");
  const parts = {
    /**
     * Those that this person began on the page of this record and that no list has shown yet, the
     * newest first. `isWritten` is for those with a letter, which are the only ones that count. One
     * that waits is also on the page of whoever it is about, and with `isOfAll` wherever they began it.
     */
    newOn(on: string, isWritten = false, isOfAll = false) {
      const waits = (one: Writing) =>
        !!one.adds &&
        isDirty(one) &&
        (isOfAll || Object.values(one.adds).flatMap(namedIn).includes(on));
      const isHere = (one: Writing) =>
        !!one.isNew && (one.on === on || waits(one)) && !one.isGone && one.stopped !== "trashed";
      const isThere = (one: Writing) => !one.adds || isDirty(one);
      const those = [...all.values()].filter((one) => isHere(one) && (!isWritten || isThere(one)));
      return those
        .map(({ id }) => id)
        .toReversed()
        .join(" ");
    },
    /** Somebody sees what is written on the page of this record until the returned function is called. */
    visit(on: string) {
      visited.set(on, (visited.get(on) ?? 0) + 1);
      return () => {
        visited.set(on, visited.get(on)! - 1);
        // They can be back in the same moment.
        queueMicrotask(() => [...all.values()].forEach((one) => one.on === on && changed(one)));
      };
    },
    /** A list shows these, and says from now on whether they are there. */
    listed(ids: string[]) {
      const those = ids.flatMap((id) => (all.get(id)?.isNew ? [all.get(id)!] : []));
      for (const one of those) {
        one.isNew = false;
        changed(one);
      }
      if (those.length) told.tell("left");
    },
    /**
     * Those in the trash or erased, with something that this person wrote on the page of this record
     * and that is not saved. That page lists them no more. Without a record it is all of them.
     */
    leftOn(on?: string) {
      const isLeft = (one: Writing) => !!one.isGone || one.stopped === "trashed";
      const left = [...all.values()].filter(
        (one) => (on === undefined || one.on === on) && isLeft(one) && isDirty(one),
      );
      return left.map(({ id }) => id).join(" ");
    },
    /** Those that wait for this person and that they do not have open. */
    needing() {
      const those = [...all.values()].filter((one) => !one.viewers && isNeeding(one));
      return those.map(({ id }) => id).join(" ");
    },
  };
  return { isAwaited, parts };
}

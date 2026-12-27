// PROTOTYPE ONLY. The row of records somebody opened one from, so that its page can say "3 of 24
// in Companies" and step to the next. Every table, board and list leaves its order here.
import { useSyncExternalStore } from "react";

export type Trail = { name: string; at: string; refs: string[] };

let trail: Trail | null = null;
const listeners = new Set<() => void>();

export function setTrail(next: Trail): void {
  if (trail?.at === next.at && trail.name === next.name && trail.refs.join() === next.refs.join())
    return;
  trail = next;
  for (const listener of listeners) listener();
}
export const getTrail = (): Trail | null => trail;
export const useTrail = (): Trail | null =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => trail,
  );

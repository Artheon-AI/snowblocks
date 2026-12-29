// PROTOTYPE ONLY. The row of records somebody opened one from, so that its page can say "3 of 24
// in Companies" and step to the next. Every table, board and list leaves its order here.
import { useSyncExternalStore } from "react";

export type Trail = { name: string; at: string; refs: string[] };

const KEPT = "snowblocks-prototype-trail";
/** It is still known after a reload, for as long as the browser tab is open. */
function kept(): Trail | null {
  try {
    return JSON.parse(window.sessionStorage.getItem(KEPT) ?? "null") as Trail | null;
  } catch {
    return null;
  }
}
let trail: Trail | null = kept();
const listeners = new Set<() => void>();

export function setTrail(next: Trail): void {
  if (trail?.at === next.at && trail.name === next.name && trail.refs.join() === next.refs.join())
    return;
  trail = next;
  try {
    window.sessionStorage.setItem(KEPT, JSON.stringify(next));
  } catch {
    // Without it a reload counts all of its kind.
  }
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

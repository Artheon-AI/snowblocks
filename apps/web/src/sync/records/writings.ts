import type { components } from "@snowblocks/api-client";

import { keysOf, read, removeKeys, write } from "@/lib/browser-store";
import type { KeptWriting, KeptWritings } from "./written";

type Place = { instance_id: string; account_id: string; workspace_id: string };
type Ended = (place: Place, membership_id: string) => boolean;
/**
 * What becomes of texts that the server does not have. `signed out` keeps them in this tab, for the
 * same account. `access ended` shows them once more to whoever wrote them, to copy. Without either
 * their person gave them up, or somebody else is here now.
 */
export type Ending = "signed out" | "access ended" | undefined;
/** What somebody wrote where they have no access any more, by its field. */
export type Left = Place & { id: string; texts: Record<string, string> };

const START = "snowblocks:writing:";
const parts = (key: string) => {
  const [instance_id = "", account_id = "", workspace_id = "", membership_id = "", id = ""] = key
    .slice(START.length)
    .split(":");
  return { place: { instance_id, account_id, workspace_id }, membership_id, id };
};
function readAt(key: string) {
  try {
    return JSON.parse(read("sessionStorage", key) ?? "") as KeptWriting;
  } catch {
    return undefined;
  }
}

/** What this tab keeps of them. It belongs to the membership, and a closed tab forgets it. */
export function writingsOf({
  actor,
  workspace_id,
  membership_id,
}: components["schemas"]["WorkspaceContext"]) {
  const start =
    START + [actor.instance_id, actor.account_id, workspace_id, membership_id, ""].join(":");
  return {
    all: () =>
      keysOf("sessionStorage").flatMap((key) => (key.startsWith(start) ? (readAt(key) ?? []) : [])),
    set: (writing) => write("sessionStorage", start + writing.id, JSON.stringify(writing)),
    delete(id) {
      if (read("sessionStorage", start + id) !== null) removeKeys((key) => key === start + id);
    },
  } satisfies KeptWritings;
}

/** Only in memory, because nothing of a workspace may stay on a device that has no access to it. */
let left: Left[] = [];
const watching = new Set<() => void>();
export const watchLeft = (changed: () => void) => {
  watching.add(changed);
  return () => void watching.delete(changed);
};
export const allLeft = () => left;
/** Show this once more to whoever wrote it. */
export function leaveOver(all: Left[]) {
  if (!all.length) return;
  left = [...left.filter(({ id }) => !all.some((one) => one.id === id)), ...all];
  watching.forEach((changed) => changed());
}
export function forgetLeft(only?: string) {
  left = only ? left.filter(({ id }) => id !== only) : [];
  watching.forEach((changed) => changed());
}
export const mineOf = ({ own }: Pick<KeptWriting, "own">) =>
  Object.fromEntries(Object.entries(own).map(([field, { mine }]) => [field, mine]));

/** Remove those of everything that ended. */
export function forgetWritings(ended: Ended, ending: Ending) {
  if (ending === "signed out") return;
  const isEnded = (key: string) => {
    if (!key.startsWith(START)) return false;
    const { place, membership_id } = parts(key);
    return ended(place, membership_id);
  };
  const keys = keysOf("sessionStorage").filter(isEnded);
  if (!keys.length) return;
  if (ending === "access ended")
    leaveOver(
      keys.flatMap((key) => {
        const one = readAt(key);
        return one ? [{ ...parts(key).place, id: one.id, texts: mineOf(one) }] : [];
      }),
    );
  removeKeys(isEnded);
}

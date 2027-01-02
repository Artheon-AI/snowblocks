import type { components } from "@snowblocks/api-client";

import { keysOf, read, removeKeys, write } from "@/lib/browser-store";

/** By the run that they take back, the undos that are not finished. */
export type Undos = {
  get: (run: string) => string | undefined;
  set: (run: string, undo: string) => void;
  delete: (run: string) => void;
  clear: () => void;
};
/**
 * The large changes of this person of which a message still stands, by their job. One that takes
 * something back says whether that counts `again` then.
 */
export type OwnJobs = Undos & { keys: () => Iterable<string> };
type Ended = (
  place: { instance_id: string; account_id: string; workspace_id: string },
  membership_id: string,
) => boolean;
const START = { undos: "snowblocks:undos:", jobs: "snowblocks:jobs:" };
const starts = Object.values(START);

/**
 * What this machine keeps of them, so that somebody can go on after a reload: random IDs. They
 * belong to the membership, like the tabs that are saved.
 */
function keptOf(
  start: string,
  { actor, workspace_id, membership_id }: components["schemas"]["WorkspaceContext"],
): OwnJobs {
  const key = [start + actor.instance_id, actor.account_id, workspace_id, membership_id].join(":");
  const all = () => {
    try {
      return new Map(JSON.parse(read("localStorage", key) ?? "[]") as [string, string][]);
    } catch {
      return new Map<string, string>();
    }
  };
  const save = (now: Map<string, string>) =>
    now.size
      ? write("localStorage", key, JSON.stringify([...now]))
      : removeKeys((one) => one === key);
  return {
    keys: () => [...all().keys()],
    get: (run) => all().get(run),
    set: (run, undo) => save(all().set(run, undo)),
    delete(run) {
      const now = all();
      if (now.delete(run)) save(now);
    },
    clear: () => save(new Map()),
  };
}
type Context = components["schemas"]["WorkspaceContext"];
export const undosOf = (context: Context): Undos => keptOf(START.undos, context);
export const ownJobsOf = (context: Context) => keptOf(START.jobs, context);
/** Hear that one of them was closed in another window. */
export function watchOwnJobs(changed: () => void) {
  const heard = ({ key }: StorageEvent) => {
    if (!key || key.startsWith(START.jobs)) changed();
  };
  window.addEventListener("storage", heard);
  return () => window.removeEventListener("storage", heard);
}
/** Remove those of everything that ended. */
export function forgetUndos(ended: Ended) {
  const isEnded = (key: string) => {
    const start = starts.find((one) => key.startsWith(one));
    if (!start) return false;
    const [instance_id = "", account_id = "", workspace_id = "", membership_id = ""] = key
      .slice(start.length)
      .split(":");
    return ended({ instance_id, account_id, workspace_id }, membership_id);
  };
  if (keysOf("localStorage").some(isEnded)) removeKeys(isEnded);
}

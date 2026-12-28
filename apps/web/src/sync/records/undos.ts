import type { components } from "@snowblocks/api-client";

import { keysOf, read, removeKeys, write } from "@/lib/browser-store";

/** By the run that they take back, the undos that are not finished. */
export type Undos = {
  get: (run: string) => string | undefined;
  set: (run: string, undo: string) => void;
  delete: (run: string) => void;
  clear: () => void;
};
type Ended = (
  place: { instance_id: string; account_id: string; workspace_id: string },
  membership_id: string,
) => boolean;
const START = "snowblocks:undos:";

/**
 * What this machine keeps of them, so that somebody can go on after a reload: two random IDs. They
 * belong to the membership, like the tabs that are saved.
 */
export function undosOf({
  actor,
  workspace_id,
  membership_id,
}: components["schemas"]["WorkspaceContext"]): Undos {
  const key = [START + actor.instance_id, actor.account_id, workspace_id, membership_id].join(":");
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
    get: (run) => all().get(run),
    set: (run, undo) => save(all().set(run, undo)),
    delete(run) {
      const now = all();
      if (now.delete(run)) save(now);
    },
    clear: () => save(new Map()),
  };
}
/** Remove those of everything that ended. */
export function forgetUndos(ended: Ended) {
  const isEnded = (key: string) => {
    if (!key.startsWith(START)) return false;
    const [instance_id = "", account_id = "", workspace_id = "", membership_id = ""] = key
      .slice(START.length)
      .split(":");
    return ended({ instance_id, account_id, workspace_id }, membership_id);
  };
  if (keysOf("localStorage").some(isEnded)) removeKeys(isEnded);
}

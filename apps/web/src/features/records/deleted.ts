import type { Act } from "@/sync/records/act";
import { isThere } from "@/sync/records/act";
import type { List } from "@/sync/records/list";
import { idsOf } from "@/sync/records/steps";

/** What each list dropped after this person deleted it, by the act. */
const through = new WeakMap<List, Set<string>>();

/**
 * The records of a kind that this person deletes, from the moment they press it. Once the list went
 * on without one, the list knows better: somebody else can have brought it back.
 */
export function deletedBy(acts: Act[], kind: string, { list, ids }: { list: List; ids: string[] }) {
  const over = through.get(list) ?? new Set();
  through.set(list, over);
  const gone = new Set<string>();
  for (const act of acts) {
    if (!("kind" in act.what) || act.what.kind !== kind || act.state === "refused") continue;
    for (const id of idsOf(act.what)) {
      const key = `${act.id} ${id}`;
      if (act.does !== "delete") {
        if (isThere(act)) gone.delete(id);
        continue;
      }
      if (act.state === "done" && !ids.includes(id)) over.add(key);
      if (over.has(key) && ids.includes(id)) gone.delete(id);
      else gone.add(id);
    }
  }
  return gone;
}

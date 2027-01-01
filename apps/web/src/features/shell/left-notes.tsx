import type { components } from "@snowblocks/api-client";
import { useSyncExternalStore } from "react";

import { NotSaved } from "@/features/native-blocks/notes/not-saved";
import { rules } from "@/features/native-blocks/notes/rules";
import { forgetLeft, leftOf, readLeft, watchLeft } from "@/sync/records/writings";

export type LeftProps = {
  actor: components["schemas"]["AccountContext"];
  /** Where they have access now. */
  workspaces: components["schemas"]["Workspace"][];
};
/** What somebody wrote in notes and can send nowhere any more, by where it is kept. */
export function useLeft({ actor, workspaces }: LeftProps) {
  const memberships = workspaces.map((one) => one.membership_id);
  const readers = workspaces.filter((one) => one.role === "viewer").map((one) => one.membership_id);
  const all = useSyncExternalStore(watchLeft, () => leftOf(actor, memberships, readers));
  return all ? all.split(" ") : [];
}
/** Each of them to copy, until they are done with it. */
export const LeftNotes = ({ keys }: { keys: string[] }) =>
  keys.map((key) => {
    const one = readLeft(key, rules);
    return (
      one && (
        <NotSaved
          key={key}
          about="What you wrote in a note"
          why="You can no longer write where you wrote this."
          texts={one.texts}
          discard={() => forgetLeft(key)}
        />
      )
    );
  });

import { useSyncExternalStore } from "react";

import { NotSaved } from "@/features/native-blocks/notes/not-saved";
import { allLeft, forgetLeft, watchLeft } from "@/sync/records/writings";

/**
 * What somebody had not saved in the notes of a workspace when their access to it ended. It is only
 * in memory, so it is gone with this page.
 */
export default function LeftNotes({
  instance_id,
  account_id,
  workspace_id,
}: Record<"instance_id" | "account_id" | "workspace_id", string>) {
  const left = useSyncExternalStore(watchLeft, allLeft).filter(
    (one) =>
      one.instance_id === instance_id &&
      one.account_id === account_id &&
      one.workspace_id === workspace_id,
  );
  return left.map(({ id, texts }) => (
    <NotSaved
      key={id}
      about="What you wrote in a note"
      why="You can no longer write in this note."
      texts={texts}
      discard={() => forgetLeft(id)}
    />
  ));
}

import { useSyncExternalStore } from "react";

import { later } from "@/components/later";
import type { LeftProps } from "@/features/shell/left-notes";
import { leftOf, watchLeft } from "@/sync/records/writings";

/** It has the only copy of what they wrote, so a lost connection may not take the page down. */
const LeftNotes = later<LeftProps>("notes that were not saved", async () => {
  const { LeftNotes, useLeft } = await import("@/features/shell/left-notes");
  return (props) => <LeftNotes keys={useLeft(props)} />;
});

/** What somebody wrote in workspaces that they cannot open any more. Nothing without any. */
export function Left({ actor, workspaces }: LeftProps) {
  const memberships = workspaces.map((one) => one.membership_id);
  const has = useSyncExternalStore(watchLeft, () => !!leftOf(actor, memberships));
  return has && <LeftNotes {...{ actor, workspaces }} />;
}

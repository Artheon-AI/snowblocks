import { useState } from "react";

import type { WorkspaceBlocks } from "@/features/blocks/use-blocks";
import type { Arrange } from "@/features/rail/arrange";
import type { Switcher } from "@/features/workspace/workspace-switcher";
import { managesBlock, sharesBlock } from "@/lib/roles";
import { inForm } from "@/sync/edits";
import type { Block } from "@/sync/types";
import type { Edit } from "@/sync/work";
import type { useWindows } from "./use-windows";

/** Which block the form or the question over the page is about, and what opens them. */
export function useBlockWindow(
  list: WorkspaceBlocks,
  role: Switcher["current"]["role"],
  { windowName, visible, open, openedBy }: ReturnType<typeof useWindows>,
) {
  /** The block being edited, shared or removed, as it was when the person asked. */
  const [target, setTarget] = useState<Block>();
  /** The edit in the form. It is gone from the list once it is saved. */
  const [editing, setEditing] = useState<string>();
  /** Open the form or the question about a block, if they may change it. */
  const change: Arrange["change"] = (what, id) => {
    const found = (what === "edit" ? list.blocks : list.saved)?.find((b) => b.block_id === id);
    if (!found || !managesBlock(role, found)) return undefined;
    if (what === "share" && !sharesBlock(role, found, list.saved!)) return undefined;
    return (opener = document.activeElement) => {
      openedBy(opener);
      setTarget(found);
      // One that needs a decision comes first.
      const unfinished = list.edits.find(
        (e) => e.block_id === id && (e.state === "refused" || e.state === "unknown"),
      );
      setEditing(unfinished?.id);
      open(what);
    };
  };
  /** Open the form with an edit that needs a decision. */
  function review(edit: Edit) {
    openedBy(document.activeElement);
    setTarget(list.blocks?.find((b) => b.block_id === edit.block_id) ?? (edit.before as Block));
    setEditing(edit.id);
    open("edit");
  }
  // Nobody removes a name or an address that may not exist.
  const live = list.saved?.find((b) => b.block_id === target?.block_id);
  return {
    ...{ change, review, target, live, editing, setEditing },
    /** The edit that the open form is about. */
    edit: visible && windowName === "edit" ? inForm(list.edits, editing) : undefined,
  };
}

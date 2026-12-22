import type { components } from "@snowblocks/api-client";
import { useRef, useState } from "react";

import { managesTeam } from "@/components/team-settings";
import {
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Alert } from "./block-form";
import { hostOf, useHeldFocus, useOperation, type WorkspaceBlocks } from "./blocks";
import type { Block } from "./pending";

/** Asks before a block is removed. It is there only while there is something to ask. */
export function RemoveBlock({
  block,
  workspace,
  list,
  removed,
  pending,
  setPending,
  finalFocus,
}: {
  /** The block as it is now. */
  block: Block;
  workspace: components["schemas"]["Workspace"];
  list: WorkspaceBlocks;
  removed: (id: string) => void;
  /** The question stays while a request is on its way. */
  pending: boolean;
  setPending: (pending: boolean) => void;
  finalFocus: () => HTMLElement | false | null;
}) {
  // The block they agreed to remove. Another one is shown to them first.
  const [asked, setAsked] = useState(block);
  const same = (["name", "destination", "paint", "glyph"] as const).every(
    (field) => block[field] === asked[field],
  );
  const { problem, run } = useOperation(list.remove, setPending);
  const popup = useRef<HTMLDivElement>(null);
  const onFocus = useHeldFocus(popup);
  const allowed = managesTeam(workspace.role);
  const changed = !pending && problem !== "unknown" && !same;
  // Their own edit goes first. Until it is answered nobody knows which block this is.
  const saving = list.edits.some(
    (e) => e.block_id === block.block_id && (e.state === "waiting" || e.state === "sending"),
  );

  async function remove() {
    if (pending || saving) return;
    const outcome = await run(() => {
      setAsked(block);
      return {
        workspace: list.context,
        operation_id: crypto.randomUUID(),
        block_id: block.block_id,
        version: block.version,
      };
    });
    if (typeof outcome !== "string") removed(block.block_id);
  }

  return (
    <AlertDialogContent ref={popup} onFocus={onFocus} finalFocus={finalFocus}>
      <AlertDialogTitle>
        Remove {block.name} from {workspace.name}?
      </AlertDialogTitle>
      <AlertDialogDescription className="wrap-anywhere">
        {allowed
          ? `It disappears for everyone in ${workspace.name}. The app at ${hostOf(block)} and its data stay as they are.`
          : `Only the Owner and Admins can remove blocks from ${workspace.name}.`}
      </AlertDialogDescription>
      {saving && <p className="text-text-2">Your changes to it are still being saved.</p>}
      {problem === "unknown" ? (
        <Alert>
          Could not confirm that {block.name} was removed.{allowed && " Try again."}
        </Alert>
      ) : (
        allowed &&
        (changed ? (
          <Alert>
            Someone changed this block since you opened this. It is now {block.name} at{" "}
            {block.destination}
          </Alert>
        ) : (
          problem && (
            <Alert>
              {problem === "block_changed"
                ? list.failed
                  ? "Someone changed this block and it could not be loaded. Try again."
                  : "Someone changed this block meanwhile. Try again."
                : `${workspace.name} did not accept this. Check your access and try again.`}
            </Alert>
          )
        ))
      )}
      <div className="mt-2 flex justify-end gap-2">
        <AlertDialogCancel
          disabled={pending}
          render={<Button variant="outline" className="max-sm:h-11 max-sm:flex-1" />}
        >
          {allowed ? "Cancel" : "Close"}
        </AlertDialogCancel>
        {allowed && (
          <Button
            variant="destructive"
            className="max-sm:h-11 max-sm:flex-1"
            disabled={pending || saving}
            focusableWhenDisabled
            onClick={() => void remove()}
          >
            {pending
              ? "Removing…"
              : problem === "unknown"
                ? "Try again"
                : changed
                  ? "Remove anyway"
                  : "Remove"}
          </Button>
        )}
      </div>
    </AlertDialogContent>
  );
}

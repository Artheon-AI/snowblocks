import type { components } from "@snowblocks/api-client";
import { useRef, useState } from "react";

import { Alert } from "@/components/form-window";
import {
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useHeldFocus } from "@/lib/focus";
import { managesBlock } from "@/lib/roles";
import { inFront } from "@/sync/edits";
import type { Block } from "@/sync/types";
import type { WorkspaceBlocks } from "./use-blocks";
import { useOperation } from "./use-operation";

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
  /** The block as it is saved now. */
  block: Block;
  workspace: components["schemas"]["Workspace"];
  list: WorkspaceBlocks;
  removed: (id: string) => void;
  /** The question stays while a request is on its way. */
  pending: boolean;
  setPending: (pending: boolean) => void;
  finalFocus: () => HTMLElement | false | null;
}) {
  // Their own edit goes first. Until it is settled nobody knows which block this is.
  const own = list.edits.find((e) => e.block_id === block.block_id && e.state !== "refused");
  const unsettled = own && inFront(list.edits, own);
  // The block they agreed to remove. Another one is shown to them first.
  const [asked, setAsked] = useState(unsettled ? undefined : block);
  if (unsettled ? asked : !asked) setAsked(unsettled ? undefined : block);
  const same =
    !asked ||
    (["name", "destination", "paint", "glyph"] as const).every(
      (field) => block[field] === asked[field],
    );
  const { problem, run } = useOperation(list.remove, setPending);
  const popup = useRef<HTMLDivElement>(null);
  const onFocus = useHeldFocus(popup);
  const allowed = managesBlock(workspace.role, block);
  const changed = !pending && problem !== "unknown" && !same;

  async function remove() {
    if (pending || unsettled) return;
    const outcome = await run(() => {
      setAsked(block);
      return {
        workspace: list.context,
        operation_id: crypto.randomUUID(),
        seen: list.seen,
        block_id: block.block_id,
        version: block.version,
      };
    });
    if (typeof outcome !== "string") removed(block.block_id);
  }

  return (
    <AlertDialogContent ref={popup} onFocus={onFocus} finalFocus={finalFocus}>
      <AlertDialogTitle>
        Remove {block.name}
        {!block.personal && ` from ${workspace.name}`}?
      </AlertDialogTitle>
      <AlertDialogDescription className="wrap-anywhere">
        {block.personal
          ? "The app itself stays as it is."
          : allowed
            ? `It disappears for everyone in ${workspace.name}. The app itself stays as it is.`
            : `Only the Owner and Admins can remove blocks from ${workspace.name}.`}
      </AlertDialogDescription>
      {allowed && unsettled?.state === "unknown" ? (
        <>
          <Alert>
            Could not confirm your last changes to it. Try them again before you remove it.
          </Alert>
          <Button
            variant="outline"
            className="self-start max-sm:h-11"
            onClick={() => list.retry(unsettled.id)}
          >
            Try changes again
          </Button>
        </>
      ) : (
        unsettled && <p className="text-text-2">Your changes to it are still being saved.</p>
      )}
      {problem === "unknown" ? (
        <Alert>
          Could not confirm that {block.name} was removed.{allowed && " Try again."}
        </Alert>
      ) : (
        allowed &&
        (changed ? (
          <Alert>
            This block changed since you opened this. It is now {block.name} at {block.destination}
          </Alert>
        ) : (
          problem && (
            <Alert>
              {problem === "block_changed"
                ? list.failed
                  ? "This block changed and could not be loaded. Try again."
                  : "This block changed meanwhile. Try again."
                : problem === "restored"
                  ? `${workspace.name} was restored to an earlier state, and this block was not removed. Try again.`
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
            disabled={pending || !!unsettled}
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

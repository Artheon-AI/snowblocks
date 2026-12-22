import type { components } from "@snowblocks/api-client";
import { useState } from "react";

import { managesTeam } from "@/components/team-settings";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Alert } from "./block-form";
import { hostOf, useOperation, type Block, type WorkspaceBlocks } from "./blocks";

type Props = {
  /** The block when the person asked. Nothing is asked without one. */
  opened: Block | undefined;
  workspace: components["schemas"]["Workspace"];
  list: WorkspaceBlocks;
  close: () => void;
  removed: (id: string) => void;
  finalFocus: () => HTMLElement | true | null;
};

export function RemoveBlock({ opened, ...props }: Props) {
  const [pending, setPending] = useState(false);
  const live = props.list.blocks?.find((b) => b.block_id === opened?.block_id);
  // Once the list shows it gone, by whoever, there is nothing left to ask.
  const open = !!opened && (pending || !!live || !props.list.blocks);
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !pending) props.close();
      }}
    >
      {open && (
        <Confirm
          key={opened.block_id}
          {...{ ...props, opened, pending, setPending }}
          block={live ?? opened}
        />
      )}
    </AlertDialog>
  );
}

function Confirm({
  opened,
  block,
  workspace,
  list,
  removed,
  pending,
  setPending,
  finalFocus,
}: Omit<Props, "close" | "opened"> & {
  opened: Block;
  block: Block;
  pending: boolean;
  setPending: (pending: boolean) => void;
}) {
  // The version they agree to remove. Another one is shown to them first.
  const [asked, setAsked] = useState(opened);
  const { problem, run } = useOperation(list.remove, setPending);
  const allowed = managesTeam(workspace.role);
  const changed = !pending && problem !== "unknown" && block.version !== asked.version;

  async function remove() {
    if (pending) return;
    setAsked(block);
    const outcome = await run(() => ({
      workspace: list.context,
      operation_id: crypto.randomUUID(),
      block_id: block.block_id,
      version: block.version,
    }));
    if (typeof outcome !== "string") removed(block.block_id);
  }

  return (
    <AlertDialogContent finalFocus={finalFocus}>
      <AlertDialogTitle>
        Remove {block.name} from {workspace.name}?
      </AlertDialogTitle>
      <AlertDialogDescription className="wrap-anywhere">
        {allowed
          ? `It disappears for everyone in ${workspace.name}. The app at ${hostOf(block)} and its data stay as they are.`
          : `Only the Owner and Admins can remove blocks from ${workspace.name}.`}
      </AlertDialogDescription>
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
                ? "Someone changed this block and it could not be loaded. Try again."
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
            disabled={pending}
            focusableWhenDisabled
            onClick={() => void remove()}
          >
            {pending ? "Removing…" : changed ? "Remove anyway" : "Remove"}
          </Button>
        )}
      </div>
    </AlertDialogContent>
  );
}

import type { components } from "@snowblocks/api-client";

import { AlertDialog } from "@/components/ui/alert-dialog";
import { RemoveBlock } from "@/features/blocks/remove-block";
import { ShareBlock } from "@/features/blocks/share-block";
import type { WorkspaceBlocks } from "@/features/blocks/use-blocks";
import { ResetRail } from "@/features/rail/reset-rail";
import type { Block } from "@/sync/types";
import { EndSetup } from "./start";

const questions = ["share", "remove", "reset", "skip", "finish"] as const;
type Question = (typeof questions)[number];
export const isQuestion = (name: string): name is Question =>
  questions.some((question) => question === name);

/** What is asked before something that is not undone by closing a window. */
export function Questions({
  asking,
  list,
  workspace,
  target,
  pending,
  setPending,
  close,
  end,
  reset,
  removed,
  finalFocus,
}: {
  asking: Question | false;
  list: WorkspaceBlocks;
  workspace: components["schemas"]["Workspace"];
  /** The block to share or to remove. */
  target: Block | undefined;
  pending: boolean;
  setPending: (pending: boolean) => void;
  close: () => void;
  /** Take Get started out of the rail. */
  end: () => void;
  /** Put the rail back as it was at first. */
  reset: () => void;
  removed: (id: string) => void;
  finalFocus: () => HTMLElement | false | null;
}) {
  return (
    <AlertDialog
      open={!!asking}
      onOpenChange={(value) => {
        if (!value && !pending) close();
      }}
    >
      {(asking === "skip" || asking === "finish") && (
        <EndSetup how={asking} {...{ finalFocus, end }} />
      )}
      {asking === "reset" && <ResetRail {...{ finalFocus, reset }} />}
      {asking === "share" && target && (
        <ShareBlock {...{ list, workspace, finalFocus, pending, setPending }} block={target} />
      )}
      {asking === "remove" && target && (
        <RemoveBlock
          {...{ list, workspace, removed, finalFocus, pending, setPending }}
          block={target}
        />
      )}
    </AlertDialog>
  );
}

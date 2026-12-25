import type { components } from "@snowblocks/api-client";
import { useRef, useState, type ComponentProps, type ReactNode } from "react";

import { Alert } from "@/components/form-window";
import {
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useHeldFocus } from "@/lib/focus";
import { inFront } from "@/sync/edits";
import type { Block, Change, Problem } from "@/sync/types";
import type { WorkspaceBlocks } from "./use-blocks";
import { useOperation } from "./use-operation";

export type Asked = {
  /** The block as it is saved now. */
  block: Block;
  workspace: components["schemas"]["Workspace"];
  list: WorkspaceBlocks;
  /** The question stays while a request is on its way. */
  pending: boolean;
  setPending: (pending: boolean) => void;
  finalFocus: () => HTMLElement | false | null;
};

/**
 * Asks before something is done to a whole block that cannot be taken back. It is done only to
 * the block that the person saw. It is there only while there is something to ask.
 */
export function BlockQuestion({
  block,
  workspace,
  list,
  pending,
  setPending,
  finalFocus,
  title,
  allowed,
  words,
  variant,
  send,
  done,
  children,
}: Asked & {
  title: string;
  /** Without it there is only something to read. */
  allowed: boolean;
  /** What is done, as on a button, while it is on its way, and once it is so. */
  words: { act: string; acting: string; acted: string };
  variant?: ComponentProps<typeof Button>["variant"];
  send: (body: components["schemas"]["RemoveBlock"]) => Promise<Change | Problem>;
  done?: () => void;
  /** What it means. */
  children: ReactNode;
}) {
  // Their own edit goes first. Until it is settled nobody knows which block this is.
  const own = list.edits.find((e) => e.block_id === block.block_id && e.state !== "refused");
  const unsettled = own && inFront(list.edits, own);
  // The block they agreed to. Another one is shown to them first.
  const [asked, setAsked] = useState(unsettled ? undefined : block);
  if (unsettled ? asked : !asked) setAsked(unsettled ? undefined : block);
  const same =
    !asked ||
    (["name", "destination", "paint", "glyph"] as const).every(
      (field) => block[field] === asked[field],
    );
  /** Whether it was only theirs when they were asked. Then it is another question now. */
  const [wasOwn, setWasOwn] = useState(block.personal);
  const shared = wasOwn && !block.personal;
  const { problem, run } = useOperation(send, setPending);
  const popup = useRef<HTMLDivElement>(null);
  const onFocus = useHeldFocus(popup);
  const changed = !pending && problem !== "unknown" && (!same || shared);
  const { act, acting, acted } = words;

  async function confirm() {
    if (pending || unsettled) return;
    const outcome = await run(() => {
      setAsked(block);
      setWasOwn(block.personal);
      return {
        workspace: list.context,
        operation_id: crypto.randomUUID(),
        seen: list.seen,
        block_id: block.block_id,
        version: block.version,
      };
    });
    if (typeof outcome !== "string") done?.();
  }

  return (
    <AlertDialogContent ref={popup} onFocus={onFocus} finalFocus={finalFocus}>
      <AlertDialogTitle>{title}</AlertDialogTitle>
      <AlertDialogDescription className="wrap-anywhere">{children}</AlertDialogDescription>
      {allowed && unsettled?.state === "unknown" ? (
        <>
          <Alert>
            Could not confirm your last changes to it. Try them again before you {act.toLowerCase()}{" "}
            it.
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
          Could not confirm that {block.name} was {acted}.{allowed && " Try again."}
        </Alert>
      ) : (
        allowed &&
        (changed ? (
          <Alert>
            {shared && `Everyone in ${workspace.name} has this block now.`}
            {shared && !same && " "}
            {!same &&
              `This block changed since you opened this. It is now ${block.name} at ${block.destination}`}
          </Alert>
        ) : (
          problem && (
            <Alert>
              {problem === "block_changed"
                ? list.failed
                  ? "This block changed and could not be loaded. Try again."
                  : "This block changed meanwhile. Try again."
                : problem === "restored"
                  ? `${workspace.name} was restored to an earlier state, and this block was not ${acted}. Try again.`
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
            variant={variant}
            className="max-sm:h-11 max-sm:flex-1"
            disabled={pending || !!unsettled}
            focusableWhenDisabled
            onClick={() => void confirm()}
          >
            {pending
              ? `${acting}…`
              : problem === "unknown"
                ? "Try again"
                : shared
                  ? `${act} for everyone`
                  : changed
                    ? `${act} anyway`
                    : act}
          </Button>
        )}
      </div>
    </AlertDialogContent>
  );
}

import type { components } from "@snowblocks/api-client";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { managesBlock } from "@/lib/roles";
import type { Queued } from "@/sync/queue";
import { isShared, WORKSPACE } from "@/sync/types";
import type { Edit } from "@/sync/work";
import type { WorkspaceBlocks } from "./use-blocks";

/**
 * Edits that need the person who made them, wherever they are now. An edit that
 * is only slow is announced and shown on its block. All of it says what is so
 * now, so it changes and goes with the edits.
 */
export function UnsavedEdits({
  list,
  workspace,
  review,
  reviewed,
  children,
}: {
  list: WorkspaceBlocks;
  workspace: components["schemas"]["Workspace"];
  /** Open the form with what they typed. */
  review: (edit: Edit) => void;
  /** Already in the form. */
  reviewed: Edit | undefined;
  /** Another notice, which is announced elsewhere. */
  children?: ReactNode;
}) {
  /** What an edit is about, as it is now or as it was last. */
  const nowOf = ({ block_id, before }: Edit) =>
    list.blocks?.find((b) => b.block_id === block_id) ?? before;
  const nameOf = (edit: Edit) => nowOf(edit).name;
  const isName = (e: Edit) => e.block_id === WORKSPACE;
  const waiting = list.edits.find((e) => e.slow && e.state === "sending" && !e.retried);
  const isRefused = (e: Edit) => e.state === "refused";
  /** On its way again, or about to be. Until it is answered there is nothing to press. */
  const isAsked = (e: Queued) => e.state === "sending" || e.state === "waiting";
  // After a restore several edits to one block can be asked about again. They wait for the
  // first of them, so that is the one to say something about. With a notice for each, React
  // would also take them for the same one and leave one on screen for good.
  const stuck = list.edits
    .filter((e) => isRefused(e) || e.state === "unknown" || e.retried)
    .filter(
      (e, at, all) =>
        at === all.findIndex((o) => o.block_id === e.block_id && isRefused(o) === isRefused(e)),
    )
    .filter((e) => e !== reviewed);
  // All that a person does to their rail waits for the first of these.
  const move = list.arranging.find(
    (a) =>
      // That is part of a question, which says what became of it.
      !("keep" in a.act) && (a.state === "refused" || a.state === "unknown" || a.retried),
  );
  const slow = list.arranging.find((a) => a.slow && a.state === "sending" && !a.retried);
  // About no tile in particular, so none of them shows it.
  const whole = !!slow && ["reset", "ungroup", "takeOff"].some((what) => what in slow.act);
  return (
    <>
      <p role="status" className="sr-only">
        {waiting
          ? isName(waiting)
            ? "Saving the new name of the workspace…"
            : `Saving your changes to ${nameOf(waiting)}…`
          : slow && !whole && "Saving your rail…"}
      </p>
      <div
        data-notices=""
        className="pointer-events-none fixed inset-x-2 bottom-2 z-10 flex max-h-[50dvh] flex-col gap-2 overflow-y-auto sm:left-auto sm:right-[calc(var(--inset)+1rem)] sm:bottom-[calc(var(--inset)+1rem)] sm:w-88"
      >
        <div role="status" className="contents">
          {list.restored && (
            <section
              aria-label="Restored workspace"
              className="pointer-events-auto flex flex-col gap-2 rounded-xl border border-hair-2 bg-popover p-3 shadow-(--sh-toast)"
            >
              <div className="flex flex-col gap-0.5">
                <p className="font-medium wrap-anywhere">{workspace.name} was restored</p>
                <p className="text-pretty text-text-2">
                  It is back at an earlier state, so some of the latest changes are gone.
                </p>
                {list.undone.map(({ block_id, name, was }) => (
                  <p key={block_id} className="wrap-anywhere text-text-2">
                    {was === "added"
                      ? `${name}, which you added, is not there any more.`
                      : was === "shared"
                        ? `${name}, which you shared with everyone, is only yours again.`
                        : `${name}, which you removed, is back.`}
                  </p>
                ))}
              </div>
              <div className="flex justify-end">
                <Button variant="ghost" className="max-sm:h-11" onClick={list.noted}>
                  Dismiss
                </Button>
              </div>
            </section>
          )}
          {whole && (
            <p className="pointer-events-auto rounded-xl border border-hair-2 bg-popover p-3 shadow-(--sh-toast)">
              Saving your rail…
            </p>
          )}
          {move && (
            <section
              aria-label="Changes to your rail"
              className="pointer-events-auto flex flex-col gap-2 rounded-xl border border-hair-2 bg-popover p-3 shadow-(--sh-toast)"
            >
              <div className="flex flex-col gap-0.5">
                <p className="font-medium">
                  {move.state === "refused"
                    ? "Your last change to your rail was not saved"
                    : "Could not confirm your changes to your rail"}
                </p>
                <p className="text-pretty text-text-2">
                  {move.state !== "refused"
                    ? "Try again. It won’t undo anything newer."
                    : move.problem === "restored"
                      ? `${workspace.name} was restored. You can arrange your rail again.`
                      : move.problem === "target_gone"
                        ? "Something it needs was removed meanwhile. You can arrange your rail again."
                        : move.problem === "changed_elsewhere"
                          ? "You changed the same thing on another device, and that is what was kept."
                          : "It is back as it was. You can arrange it again."}
                </p>
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  variant="ghost"
                  className="max-sm:h-11"
                  disabled={isAsked(move)}
                  onClick={() => list.arrange.discard(move.id)}
                >
                  Dismiss
                </Button>
                {move.state !== "refused" && (
                  <Button
                    variant="outline"
                    className="max-sm:h-11"
                    disabled={isAsked(move)}
                    focusableWhenDisabled
                    onClick={() => list.arrange.retry(move.id)}
                  >
                    {isAsked(move) ? "Trying again…" : "Try again"}
                  </Button>
                )}
              </div>
            </section>
          )}
          {stuck.map((edit) => {
            const renames = isName(edit);
            const removed =
              !renames && !!list.blocks && !list.blocks.some((b) => b.block_id === edit.block_id);
            const refused = isRefused(edit);
            const allowed = managesBlock(workspace.role, nowOf(edit));
            const name = renames ? "the workspace name" : nameOf(edit);
            return (
              <section
                key={edit.block_id + String(refused)}
                aria-label={`Changes to ${name}`}
                className="pointer-events-auto flex flex-col gap-2 rounded-xl border border-hair-2 bg-popover p-3 shadow-(--sh-toast)"
              >
                <div className="flex flex-col gap-0.5">
                  <p className="font-medium wrap-anywhere">
                    {removed
                      ? `${name} was removed`
                      : refused
                        ? `Your changes to ${name} were not saved`
                        : `Could not confirm your changes to ${name}`}
                  </p>
                  <p className="text-pretty text-text-2">
                    {removed
                      ? "You can still copy your changes."
                      : !allowed
                        ? `Only the Owner and Admins can ${renames ? "rename the workspace" : "edit blocks"}.`
                        : !refused
                          ? "Try again. It won’t undo anything newer."
                          : isShared(edit.before, nowOf(edit))
                            ? `Everyone in ${workspace.name} has the block now.`
                            : edit.problem === "block_changed"
                              ? "The block changed before this was saved."
                              : edit.problem === "name_changed"
                                ? "Someone else renamed it before this was saved."
                                : edit.problem === "restored"
                                  ? `${workspace.name} was restored. What you typed is still here.`
                                  : "What you typed is still here."}
                  </p>
                </div>
                <div className="flex justify-end gap-2">
                  <Button
                    variant="ghost"
                    className="max-sm:h-11"
                    disabled={isAsked(edit)}
                    onClick={() => list.discard(edit.id)}
                  >
                    {refused ? "Discard" : "Dismiss"}
                  </Button>
                  {refused ? (
                    <Button variant="outline" className="max-sm:h-11" onClick={() => review(edit)}>
                      Review
                    </Button>
                  ) : (
                    allowed &&
                    !removed && (
                      <Button
                        variant="outline"
                        className="max-sm:h-11"
                        disabled={isAsked(edit)}
                        focusableWhenDisabled
                        onClick={() => list.retry(edit.id)}
                      >
                        {isAsked(edit) ? "Trying again…" : "Try again"}
                      </Button>
                    )
                  )}
                </div>
              </section>
            );
          })}
        </div>
        {children}
      </div>
    </>
  );
}

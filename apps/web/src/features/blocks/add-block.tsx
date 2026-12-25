import type { components } from "@snowblocks/api-client";
import { useRef, useState, type SubmitEvent } from "react";

import { Alert, FormWindow } from "@/components/form-window";
import { Segmented } from "@/components/segmented";
import { Button } from "@/components/ui/button";
import { managesTeam } from "@/lib/roles";
import type { Details } from "@/sync/types";
import { address, BlockFields, focusField } from "./block-fields";
import { paints, type Paint } from "./catalog";
import type { WorkspaceBlocks } from "./use-blocks";
import { useOperation } from "./use-operation";

export function AddBlock({
  workspace,
  list,
  close,
  added,
  pending,
  setPending,
  finalFocus,
}: {
  workspace: components["schemas"]["Workspace"];
  list: WorkspaceBlocks;
  close: () => void;
  added: (id: string) => void;
  /** The window stays open while a request is on its way. */
  pending: boolean;
  setPending: (pending: boolean) => void;
  finalFocus: () => HTMLElement | false | null;
}) {
  const [details, setDetails] = useState<Details>(() => ({
    name: "",
    destination: "",
    paint:
      (Object.keys(paints) as Paint[]).find((p) => !list.blocks?.some((b) => b.paint === p)) ??
      "blue",
    glyph: null,
  }));
  const { problem, run } = useOperation(list.add, setPending);
  const form = useRef<HTMLFormElement>(null);
  const manages = managesTeam(workspace.role);
  // Only the Owner and Admins are asked. What they meant for everyone stays that, also when they
  // cannot add it any more.
  const [personal, setPersonal] = useState(!manages);
  const allowed = manages || personal;
  const typed = !!(details.name || details.destination);
  const unknown = problem === "unknown";

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !allowed) return;
    const outcome = await run(() => ({
      workspace: list.context,
      operation_id: crypto.randomUUID(),
      seen: list.seen,
      ...{ ...details, personal },
      destination: address(details.destination),
    }));
    // The person may have moved to another workspace by now.
    if (!form.current) return;
    if (typeof outcome === "string") focusField(form.current, outcome);
    else if ("block" in outcome) added(outcome.block.block_id);
    // They removed it on another device before this was answered.
    else close();
  }

  return (
    <FormWindow
      title="Add a block"
      finalFocus={finalFocus}
      description={
        allowed ? undefined : `Only the Owner and Admins can add blocks to ${workspace.name}.`
      }
    >
      <form
        ref={form}
        method="post"
        noValidate
        className="flex flex-col gap-(--space-4)"
        onSubmit={(event) => void submit(event)}
      >
        {(allowed || typed) && (
          <BlockFields
            details={details}
            personal={personal}
            change={(field, value) => setDetails((all) => ({ ...all, [field]: value }))}
            readOnly={!allowed || pending || unknown}
            invalid={problem}
          />
        )}
        {unknown ? (
          <Alert>
            Could not confirm that {details.name.trim()} was added.{" "}
            {allowed && "Try again. It won’t be added twice."}
          </Alert>
        ) : !allowed ? (
          typed && !pending && <Alert>This block was not added. You can still copy it.</Alert>
        ) : (
          problem &&
          problem !== "invalid_name" &&
          problem !== "invalid_destination" && (
            <Alert>
              {problem === "restored"
                ? `${workspace.name} was restored to an earlier state, and this block is not there. Check it and add it again.`
                : `${workspace.name} did not accept this block. Check your access and try again.`}
            </Alert>
          )
        )}
        <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-(--space-4)">
          {manages && (
            <fieldset className="mr-auto flex items-center gap-2.5 max-sm:w-full max-sm:justify-between">
              <legend className="sr-only">Add for</legend>
              <span aria-hidden className="text-text-2">
                Add for
              </span>
              <Segmented
                name="audience"
                options={[
                  ["everyone", "Everyone"],
                  ["me", "Just me"],
                ]}
                now={personal ? "me" : "everyone"}
                disabled={pending || unknown}
                set={(next) => setPersonal(next === "me")}
              />
            </fieldset>
          )}
          <Button
            type="button"
            variant="outline"
            className="max-sm:h-11 max-sm:flex-1"
            disabled={pending}
            onClick={close}
          >
            {allowed ? "Cancel" : "Close"}
          </Button>
          {allowed && (
            <Button
              type="submit"
              className="max-sm:h-11 max-sm:flex-1"
              disabled={pending}
              focusableWhenDisabled
            >
              {pending ? "Adding…" : unknown ? "Try again" : "Add block"}
            </Button>
          )}
        </div>
      </form>
    </FormWindow>
  );
}

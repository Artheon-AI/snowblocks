import { Dialog } from "@base-ui/react/dialog";
import type { components, SnowblocksApiClient } from "@snowblocks/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { Field } from "@/components/field";
import { Scrim } from "@/components/window";
import { FormWindow } from "@/components/form-window";
import { WorkspacePicture } from "@/components/picture";
import { PictureButtons, type PictureChange } from "@/components/picture-buttons";
import { RowButton } from "@/components/row-button";
import { progressNames } from "@/features/blocks/catalog";
import { Conflict, EditButtons, EditNotes, useEditForm } from "@/features/blocks/edit-form";
import type { WorkspaceBlocks } from "@/features/blocks/use-blocks";
import { ask, privateRequest } from "@/lib/api";
import { managesTeam } from "@/lib/roles";
import { useWhileShown } from "@/lib/while-shown";
import { inForm } from "@/sync/edits";
import { WORKSPACE, type Editable } from "@/sync/types";
import { accessChanged } from "./queries";
import { Unit } from "./units";

type Workspace = components["schemas"]["Workspace"];

/** The form for the name of the workspace. It lies over Settings, and a notice can open it. */
export function useRenaming(list: WorkspaceBlocks) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string>();
  /** The edit in the form. Its notice would say the same beside it. */
  const edit = open && list.name ? inForm(list.edits, editing) : undefined;
  return {
    ...{ open, editing, setEditing, edit },
    start: () => {
      // One that needs a decision comes first.
      const unfinished = list.edits.find(
        (e) => e.block_id === WORKSPACE && (e.state === "refused" || e.state === "unknown"),
      );
      setEditing(unfinished?.id);
      setOpen(true);
    },
    /** The window it lies over is closed, so it does not come up in there later. */
    leave: () => setOpen(false),
    close: () => {
      setOpen(false);
      // Whoever closes the form after reading that it was refused gives it up.
      if (edit?.state === "refused") list.discard(edit.id);
    },
  };
}
export type Renaming = ReturnType<typeof useRenaming>;

/** The workspace in Settings. The Owner and Admins can change it, and everyone sees it. */
export function WorkspaceDetails({
  client,
  actor,
  signedOut,
  list,
  workspace,
  renaming,
}: {
  client: SnowblocksApiClient;
  actor: components["schemas"]["AccountContext"];
  signedOut: () => void;
  list: WorkspaceBlocks;
  workspace: Workspace;
  renaming: Renaming;
}) {
  const cache = useQueryClient();
  const whileShown = useWhileShown();
  const { workspace_id, membership_id } = workspace;
  const save = ({ from, image }: PictureChange) => {
    const params = { path: { workspace_id } };
    const context = { actor, workspace_id, membership_id };
    return ask(
      () =>
        image === null
          ? client.POST("/api/workspaces/{workspace_id}/picture/remove", {
              ...privateRequest,
              signal: AbortSignal.timeout(15000),
              params,
              body: { workspace: context, from },
            })
          : client.POST("/api/workspaces/{workspace_id}/picture", {
              ...privateRequest,
              signal: AbortSignal.timeout(65000),
              params,
              body: { workspace: context, from, image },
            }),
      () => whileShown(signedOut),
    );
  };
  const now = list.name?.shown;
  const heading = useRef<HTMLHeadingElement>(null);
  const section = useRef<HTMLElement>(null);
  return (
    <section ref={section} aria-labelledby="details" className="flex flex-col gap-(--space-3)">
      <h2
        ref={heading}
        id="details"
        tabIndex={-1}
        className="type-title w-fit text-lg outline-none"
      >
        Workspace details
      </h2>
      <dl className="surface-card divide-y divide-hair rounded-xl px-(--space-4)">
        <div className="flex min-h-[calc(var(--item-h)+4px)] items-center justify-between gap-4 py-(--space-2-5)">
          <dt>Name</dt>
          <dd className="flex min-w-0 items-center gap-3">
            <span className="flex min-w-0 flex-col text-right">
              <span className="font-medium wrap-anywhere">{workspace.name}</span>
              {now?.progress && (
                <span className="text-xs text-text-2">{progressNames[now.progress]}</span>
              )}
            </span>
            {now && managesTeam(workspace.role) && (
              <RowButton
                className="shrink-0 max-sm:h-11"
                leave={() => heading.current?.focus()}
                onClick={renaming.start}
              >
                Rename
              </RowButton>
            )}
          </dd>
        </div>
        <div className="flex min-h-[calc(var(--item-h)+4px)] items-center justify-between gap-4 py-(--space-2-5)">
          <dt>Your role</dt>
          <dd className="font-medium capitalize">{workspace.role}</dd>
        </div>
        {managesTeam(workspace.role) && (
          <div className="flex min-h-[calc(var(--item-h)+4px)] flex-wrap items-center justify-between gap-x-4 gap-y-2 py-(--space-2-5)">
            <dt>Picture</dt>
            <dd className="flex min-w-0 items-center gap-3 max-sm:w-full">
              <WorkspacePicture
                workspace={workspace}
                className="size-9 rounded-lg text-sm font-semibold"
              />
              <PictureButtons
                small
                what="picture"
                picture={workspace.picture ?? null}
                save={save}
                look={() => accessChanged(cache)}
                forbidden="Only the Owner and Admins can change the picture."
                leave={() => heading.current?.focus()}
              />
            </dd>
          </div>
        )}
        <Unit setting="time_zone" {...{ client, actor, signedOut, workspace }} />
      </dl>
      <Dialog.Root
        open={renaming.open && !!now}
        // A stray click must not throw away what someone typed.
        disablePointerDismissal
        onOpenChange={(open) => {
          if (!open) renaming.close();
        }}
      >
        <Dialog.Portal>
          <Scrim />
          {now && (
            <RenameWorkspace
              {...{ list, workspace, renaming, now }}
              // A notice may have opened it, and its button is gone by then.
              finalFocus={() => section.current?.querySelector("button") ?? heading.current}
            />
          )}
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}

function RenameWorkspace({
  list,
  workspace,
  renaming: { close, editing, setEditing },
  now,
  finalFocus,
}: {
  list: WorkspaceBlocks;
  workspace: Workspace;
  renaming: Renaming;
  now: Editable;
  finalFocus: () => HTMLElement | null;
}) {
  const allowed = managesTeam(workspace.role);
  const form = useEditForm({
    ...{ allowed, list, close, editing, setEditing },
    ...{ opened: now, live: now, confirmed: list.name?.saved },
  });
  return (
    <FormWindow
      title="Rename workspace"
      finalFocus={finalFocus}
      description={
        allowed
          ? "Everyone in the workspace sees the new name."
          : "Only the Owner and Admins can rename the workspace."
      }
    >
      <form
        ref={form.form}
        method="post"
        noValidate
        className="flex flex-col gap-(--space-4)"
        onSubmit={form.submit}
      >
        <Field
          label="Workspace name"
          name="name"
          autoComplete="off"
          autoCapitalize="words"
          value={form.details.name}
          readOnly={form.readOnly}
          error={form.problem === "invalid_name" && "Use 1 to 100 characters."}
          onChange={(event) => form.change("name", event.target.value)}
        />
        {form.conflicts.length > 0 && (
          <Conflict field="name" decide={form.decide}>
            {form.saved.name}
          </Conflict>
        )}
        <EditNotes form={form} what="The name" earlier="to the name" place={form.saved.name} />
        <EditButtons form={form} />
      </form>
    </FormWindow>
  );
}

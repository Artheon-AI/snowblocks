import type { components } from "@snowblocks/api-client";
import type { ReactNode } from "react";

import { FormWindow } from "@/components/form-window";
import { managesBlock } from "@/lib/roles";
import type { Block, Field } from "@/sync/types";
import { BlockFields } from "./block-fields";
import { BlockMark } from "./block-mark";
import { glyphs, paints } from "./catalog";
import { Conflict, EditButtons, EditNotes, useEditForm } from "./edit-form";
import type { WorkspaceBlocks } from "./use-blocks";

/** Change a saved block. */
export function EditBlock({
  opened,
  workspace,
  list,
  finalFocus,
  ...props
}: {
  /** The block when the person started. */
  opened: Block;
  workspace: components["schemas"]["Workspace"];
  list: WorkspaceBlocks;
  close: () => void;
  /** The edit this form sent, or was opened to look at. */
  editing: string | undefined;
  setEditing: (id: string) => void;
  finalFocus: () => HTMLElement | false | null;
}) {
  const same = (b: Block) => b.block_id === opened.block_id;
  const live = list.blocks?.find(same) as Block | undefined;
  const allowed = managesBlock(workspace.role, live ?? opened);
  const form = useEditForm({
    ...{ opened, allowed, list, live, ...props },
    confirmed: list.saved?.find(same),
  });
  const { saved } = form;
  const value: Record<Field, ReactNode> = {
    name: saved.name,
    destination: saved.destination,
    glyph:
      saved.glyph === "logo" ? "Logo" : saved.glyph ? glyphs[saved.glyph]?.label : "First letter",
    paint: paints[saved.paint],
  };
  return (
    <FormWindow
      title={`Edit ${saved.name}`}
      finalFocus={finalFocus}
      description={
        form.removed
          ? `${saved.name} was removed from ${workspace.name}.`
          : saved.personal
            ? undefined
            : allowed
              ? `Everyone in ${workspace.name} sees what you save.`
              : `Only the Owner and Admins can edit blocks in ${workspace.name}.`
      }
    >
      <form
        ref={form.form}
        method="post"
        noValidate
        className="flex flex-col gap-(--space-4)"
        onSubmit={form.submit}
      >
        <BlockFields
          details={form.details}
          app={saved.app}
          personal={saved.personal}
          change={form.change}
          readOnly={form.readOnly}
          invalid={form.problem}
          conflicts={Object.fromEntries(
            form.conflicts.map((field) => [
              field,
              <Conflict key={field} field={field} decide={form.decide}>
                {(field === "glyph" || field === "paint") && <BlockMark block={saved} />}
                <span className="min-w-0">{value[field]}</span>
              </Conflict>,
            ]),
          )}
        />
        <EditNotes form={form} what="This block" earlier="to this block" place={workspace.name} />
        <EditButtons form={form} />
      </form>
    </FormWindow>
  );
}

import type { components } from "@snowblocks/api-client";
import { Pencil, Plus, Trash2 } from "lucide-react";
import type { ComponentProps } from "react";

import { RowButton } from "@/components/row-button";
import { Button } from "@/components/ui/button";
import type { Shown } from "@/sync/edits";
import { BlockMark } from "./block-mark";
import { progressNames } from "./catalog";
import type { WorkspaceBlocks } from "./use-blocks";

/** Opens the form or the question about a block, or nothing when it cannot be changed now. */
type Change = (what: "edit" | "remove", id: string) => (() => void) | undefined;

// The heading and each button have an ID, because the keyboard comes back to them from the window
// that took the place of Settings.
const heading = { id: "blocks", tabIndex: -1 };
const toHeading = () => document.getElementById(heading.id)?.focus();

/** What the workspace has, in the order it was added. A personal block is its member's business. */
export function BlockSettings({
  workspace,
  list,
  add,
  change,
}: {
  workspace: components["schemas"]["Workspace"];
  list: WorkspaceBlocks;
  add: () => void;
  change: Change;
}) {
  const blocks = list.blocks?.filter((block) => !block.personal);
  const addButton = (
    <Button id="add-block" variant="outline" className="max-sm:h-11" onClick={add}>
      <Plus data-icon="inline-start" />
      Add a block
    </Button>
  );
  if (blocks?.length === 0)
    return (
      <section
        aria-labelledby={heading.id}
        className="surface-card flex flex-col items-center gap-4 rounded-xl p-6 text-center text-balance"
      >
        <div className="flex max-w-sm flex-col gap-2">
          <h2 {...heading} className="font-semibold wrap-anywhere outline-none">
            {workspace.name} has no blocks yet
          </h2>
          <p className="text-text-2">Add one, and everyone here finds it.</p>
        </div>
        {addButton}
      </section>
    );
  return (
    <section aria-labelledby={heading.id} className="flex flex-col gap-(--space-3)">
      <div className="flex min-h-(--ctl) items-center justify-between gap-3">
        <h2 {...heading} className="type-title w-fit text-lg outline-none">
          Blocks
        </h2>
        {blocks && addButton}
      </div>
      <div className="surface-card rounded-xl px-(--space-4)">
        {blocks ? (
          <ul aria-label="Blocks" className="divide-y divide-hair">
            {blocks.map((block) => (
              <Row key={block.block_id} {...{ block, change }} />
            ))}
          </ul>
        ) : list.failed ? (
          <div className="flex flex-wrap items-center justify-between gap-2 py-(--space-3)">
            <p role="alert">Could not load the blocks.</p>
            <RowButton
              size="default"
              className="max-sm:h-11"
              disabled={list.checking}
              leave={toHeading}
              onClick={list.refresh}
            >
              Retry
            </RowButton>
          </div>
        ) : (
          <div className="flex min-h-(--item-h) items-center gap-3 py-(--space-2-5)">
            <p role="status" className="sr-only">
              Loading the blocks…
            </p>
            <span aria-hidden className="skeleton size-(--mark-md) rounded-lg" />
            <span aria-hidden className="skeleton h-3 w-40 rounded-xs" />
          </div>
        )}
      </div>
    </section>
  );
}

function Row({ block, change }: { block: Shown; change: Change }) {
  const { block_id: id, name } = block;
  return (
    <li className="flex min-h-(--item-h) items-center gap-x-3 py-(--space-2-5)">
      <BlockMark
        block={block}
        className="size-(--mark-md) rounded-lg text-xs [--plate-zoom:1] [&_svg]:size-1/2"
      />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium" title={name}>
          {name}
        </p>
        <p className="line-clamp-2 text-xs wrap-anywhere text-text-2">
          {block.progress ? progressNames[block.progress] : block.destination}
        </p>
      </div>
      <div className="flex shrink-0">
        <IconButton id={`edit-${id}`} label="Edit" name={name} onClick={change("edit", id)}>
          <Pencil aria-hidden />
        </IconButton>
        <IconButton id={`remove-${id}`} label="Remove" name={name} onClick={change("remove", id)}>
          <Trash2 aria-hidden />
        </IconButton>
      </div>
    </li>
  );
}

function IconButton({
  label,
  name,
  onClick,
  ...props
}: Pick<ComponentProps<typeof Button>, "id" | "children"> & {
  label: string;
  /** The block it is about. */
  name: string;
  onClick: (() => void) | undefined;
}) {
  return (
    <RowButton
      variant="ghost"
      size="default"
      className="w-(--ctl) px-0 text-icon max-sm:size-11 [&_svg]:size-4"
      aria-label={`${label} ${name}`}
      title={label}
      disabled={!onClick}
      leave={toHeading}
      onClick={() => onClick?.()}
      {...props}
    />
  );
}

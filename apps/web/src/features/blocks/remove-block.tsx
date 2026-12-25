import { managesBlock } from "@/lib/roles";
import { BlockQuestion, type Asked } from "./block-question";

/** Asks before a block is removed. */
export function RemoveBlock({ removed, ...asked }: Asked & { removed: (id: string) => void }) {
  const { block, workspace, list } = asked;
  const allowed = managesBlock(workspace.role, block);
  return (
    <BlockQuestion
      {...{ ...asked, allowed }}
      title={`Remove ${block.name}${block.personal ? "" : ` from ${workspace.name}`}?`}
      words={{ act: "Remove", acting: "Removing", acted: "removed" }}
      variant="destructive"
      send={list.remove}
      done={() => removed(block.block_id)}
    >
      {block.personal
        ? "The app itself stays as it is."
        : allowed
          ? `It disappears for everyone in ${workspace.name}. The app itself stays as it is.`
          : `Only the Owner and Admins can remove blocks from ${workspace.name}.`}
    </BlockQuestion>
  );
}

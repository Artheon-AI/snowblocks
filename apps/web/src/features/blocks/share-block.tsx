import { managesTeam } from "@/lib/roles";
import { BlockQuestion, type Asked } from "./block-question";

/** Asks before everyone gets a block that is only this person's. */
export function ShareBlock(asked: Asked) {
  const { block, workspace, list } = asked;
  // The block is still theirs if they lost the role while this was open.
  const allowed = managesTeam(workspace.role);
  return (
    <BlockQuestion
      {...{ ...asked, allowed }}
      title={`Share ${block.name} with everyone?`}
      words={{ act: "Share", acting: "Sharing", acted: "shared" }}
      send={list.share}
    >
      {allowed
        ? `It joins the end of every rail in ${workspace.name} and belongs to the workspace from then on. You cannot make it personal again.`
        : `Only the Owner and Admins can share a block with everyone in ${workspace.name}.`}
    </BlockQuestion>
  );
}

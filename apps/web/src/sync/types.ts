import type { components } from "@snowblocks/api-client";

export type Block = components["schemas"]["Block"];
export type Change = components["schemas"]["BlockChange"];
/** Why a change did not finish. After "unknown" it may have been saved. */
export type Problem = components["schemas"]["Failure"]["error"] | "unknown";
/** The name of a workspace, as the instance keeps it. */
export type WorkspaceName = components["schemas"]["WorkspaceName"];
/**
 * Stands where an edit has the ID of its block when it is about the workspace itself. Of
 * that only the name can be changed, and in the same way as the name of a block.
 */
export const WORKSPACE = "workspace";
/** What an edit is about: a block, or the workspace with nothing but its name. */
export type Editable = Pick<Block, "block_id" | "version" | "name"> & Partial<Block>;
/** Whether everyone got a block that one member had for themselves. They get it as a new one. */
export const isShared = (before: Partial<Block>, now: Partial<Block>) =>
  !!before.personal && !now.personal;
/** What a person can choose for a block. */
export type Details = Pick<Block, "name" | "destination" | "paint" | "glyph">;
export type Field = keyof Details;

/** For each field, the values there that are no news to the person. */
export type Seen = { [F in Field]?: readonly Details[F][] };

import type { components } from "@snowblocks/api-client";

type Role = components["schemas"]["Role"];

export const roleNames: Record<Role, string> = {
  owner: "Owner",
  admin: "Admin",
  editor: "Editor",
  viewer: "Viewer",
};

export const withArticle = (role: Role) => (role === "viewer" ? "a " : "an ") + roleNames[role];

export function managesTeam(role: Role) {
  return role === "owner" || role === "admin";
}

/** Whether they may add and change records. */
export const editsRecords = (role: Role) => role !== "viewer";

type Block = components["schemas"]["Block"];
/**
 * Whether they may give everyone this block of theirs. If everyone has the same app at the same
 * address, there is nothing to share.
 */
export const sharesBlock = (role: Role, block: Block, blocks: Block[]) =>
  block.personal &&
  managesTeam(role) &&
  !(
    block.app &&
    blocks.some((b) => !b.personal && b.app === block.app && b.destination === block.destination)
  );

/** Whether they may change and remove a block: their own, or as Owner or Admin any that they see. */
export const managesBlock = (role: Role, block: { personal?: boolean }) =>
  !!block.personal || managesTeam(role);

/** What the window that adds apps is called, and every way to it. */
export const addTitle = (role: Role) => (managesTeam(role) ? "Add a block" : "Add to your rail");

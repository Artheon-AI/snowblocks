import type { components } from "@snowblocks/api-client";

type Role = components["schemas"]["Role"];

export const roleNames: Record<Role, string> = {
  owner: "Owner",
  admin: "Admin",
  editor: "Editor",
  viewer: "Viewer",
};

export const withArticle = (role: Role) => (role === "viewer" ? "a " : "an ") + roleNames[role];

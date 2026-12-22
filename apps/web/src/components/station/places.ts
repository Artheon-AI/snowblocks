import type { components } from "@snowblocks/api-client";
import { BookOpen, Flag, Home, Keyboard } from "lucide-react";

import { managesTeam } from "@/components/team-settings";

/** Pages every workspace has. Blocks are places too, described by their own records. */
export const places = {
  home: { title: "Home", icon: Home, description: "Search, and the places you opened last." },
  start: {
    title: "Get started",
    icon: Flag,
    description: "Add an app and invite a teammate.",
  },
  help: {
    title: "Getting around",
    icon: BookOpen,
    description: "Help with workspaces, tabs and settings.",
  },
  shortcuts: {
    title: "Keyboard shortcuts",
    icon: Keyboard,
    description: "Use the keyboard to search, navigate and manage tabs.",
  },
};

/** The pages of Help, for people who can do what is on them. */
export const helpPages = (role: components["schemas"]["Role"]) =>
  managesTeam(role) ? (["start", "help", "shortcuts"] as const) : (["help", "shortcuts"] as const);

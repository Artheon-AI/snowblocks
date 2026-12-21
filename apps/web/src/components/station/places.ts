import { BookOpen, Home, Keyboard } from "lucide-react";

/** Pages every workspace has. Blocks are places too, described by their own records. */
export const places = {
  home: { title: "Home", icon: Home, description: "Search this workspace or switch workspaces." },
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

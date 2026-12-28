import {
  BookOpen,
  Building2,
  ContactRound,
  Flag,
  History,
  Home,
  Keyboard,
  Trash2,
} from "lucide-react";

import { recordKinds } from "@/features/crm/kinds";
import { changesIn, recordIn, type Place } from "@/lib/place";

/** Pages every workspace has. Blocks are places too, described by their own records. */
export const places = {
  home: { title: "Home", icon: Home, description: "Search, and the places you opened last." },
  start: {
    title: "Get started",
    icon: Flag,
    description: "Add the apps you use and invite a teammate.",
  },
  "crm-contacts": {
    title: "Contacts",
    icon: ContactRound,
    description: "Everyone your team knows.",
  },
  "crm-companies": {
    title: "Companies",
    icon: Building2,
    description: "The companies your contacts work at.",
  },
  "crm-changes": {
    title: "Recent changes",
    icon: History,
    description: "What people and agents changed, and the way back.",
  },
  "crm-trash": {
    title: "Trash",
    icon: Trash2,
    description: "Everything that was deleted in the last 30 days, and the way back.",
  },
  help: {
    title: "Getting around",
    icon: BookOpen,
    description: "Blocks, search, and switching between workspaces.",
  },
  shortcuts: {
    title: "Keyboard shortcuts",
    icon: Keyboard,
    description: "Use the keyboard to search, navigate and manage tabs.",
  },
};

/**
 * Something with several pages of its own. Its list stands beside them, and the header
 * names the page that is open instead of the workspace.
 */
export type Section = {
  title: string;
  pages: readonly (keyof typeof places)[];
  /** Below a line, because they are about the ones above. */
  below?: Section["pages"];
};
export const help: Section = { title: "Help", pages: ["help", "shortcuts"] };
export const crm = {
  title: "CRM",
  pages: ["crm-contacts", "crm-companies"],
  below: ["crm-changes", "crm-trash"],
} as const satisfies Section;
const sections = [crm, help];
/** The section of a page, and the page of it that a place belongs to. */
export function sectionOf(
  place: Place,
): { section: Section; title: string; page?: keyof typeof places } | undefined {
  const record = recordIn(place);
  if (record) {
    const { many, page } = recordKinds[record.kind];
    return { section: crm, title: many, page };
  }
  const known = changesIn(place) ? "crm-changes" : place;
  for (const section of sections) {
    const page = [...section.pages, ...(section.below ?? [])].find((one) => one === known);
    if (page) return { section, page, title: places[page].title };
  }
  return undefined;
}

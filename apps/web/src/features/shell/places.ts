import {
  BookOpen,
  Flag,
  History,
  Home,
  Keyboard,
  ListChecks,
  NotebookPen,
  type LucideIcon,
} from "lucide-react";

import { allOf, kindNames, recordKinds } from "@/features/native-blocks/crm/kinds";
import { changesIn, pageOf, recordIn, type Place, type RecordsPlace } from "@/lib/place";

type Page = { title: string; icon: LucideIcon; description: string };
const all = kindNames.map((kind) => recordKinds[kind]);
const ofRecords = Object.fromEntries(
  all.map(({ page, many, pageIcon, description }) => [
    page,
    { title: many, icon: pageIcon, description },
  ]),
) as Record<RecordsPlace, Page>;

/** Pages every workspace has. Blocks are places too, described by their own records. */
export const places = {
  home: { title: "Home", icon: Home, description: "Search, and the places you opened last." },
  start: {
    title: "Get started",
    icon: Flag,
    description: "Add the apps you use and invite a teammate.",
  },
  ...ofRecords,
  "crm-tasks": {
    title: "Tasks",
    icon: ListChecks,
    description: "What is late, due today and coming up.",
  },
  "crm-notes": {
    title: "Notes",
    icon: NotebookPen,
    description: "Every note about a company, a contact or a deal.",
  },
  "crm-changes": {
    title: "Recent changes",
    icon: History,
    description: "What people and agents changed, and the way back.",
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
  pages: [...all.map(({ page }) => page), "crm-tasks", "crm-notes"],
  below: ["crm-changes"],
} as const satisfies Section;
const sections = [crm, help];
/** The section of a page, and the page of it that a place belongs to. */
export function sectionOf(
  place: Place,
): { section: Section; title: string; page?: keyof typeof places } | undefined {
  const record = recordIn(place);
  if (record) {
    return { section: crm, title: recordKinds[record.kind].many, page: allOf(record.kind).page };
  }
  const known = changesIn(place) ? "crm-changes" : pageOf(place);
  for (const section of sections) {
    const page = [...section.pages, ...(section.below ?? [])].find((one) => one === known);
    if (page) return { section, page, title: places[page].title };
  }
  return undefined;
}

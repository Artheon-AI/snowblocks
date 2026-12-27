// PROTOTYPE ONLY. What a new list can start from: stages and fields that fit a job many teams have.
import { CalendarClock, HeartHandshake, Landmark, ListPlus, Ticket, Undo2 } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import type { Field, FieldType, Kind, Option, Stage, Tone } from "./model";

export type ListTemplate = {
  id: string;
  name: string;
  of: Kind;
  icon: LucideIcon;
  stages: Stage[];
  fields: Field[];
};

const stages = (...entries: [name: string, tone: Tone][]): Stage[] =>
  entries.map(([name, tone]) => ({ id: name.toLowerCase().replace(/\W+/g, "-"), name, tone }));
const field = (
  id: string,
  name: string,
  type: FieldType,
  width: number,
  options?: Option[],
): Field => ({
  id,
  name,
  type,
  width,
  own: true,
  ...(options ? { options } : {}),
});
const choices = (...entries: [name: string, tone: Tone][]): Option[] => stages(...entries);

export const TEMPLATES: ListTemplate[] = [
  {
    id: "scratch",
    name: "Empty list",
    of: "company",
    icon: ListPlus,
    stages: stages(["To do", "slate"], ["In progress", "amber"], ["Done", "green"]),
    fields: [],
  },
  {
    id: "partners",
    name: "Partners",
    of: "company",
    icon: HeartHandshake,
    stages: stages(
      ["Idea", "slate"],
      ["Talking", "blue"],
      ["Trying it", "amber"],
      ["Agreed", "green"],
      ["Not now", "red"],
    ),
    fields: [
      field(
        "brings",
        "Brings us",
        "select",
        130,
        choices(["Customers", "green"], ["Know-how", "violet"], ["Reach", "blue"]),
      ),
      field("fit", "Fit", "rating", 112),
    ],
  },
  {
    id: "investors",
    name: "Investors",
    of: "company",
    icon: Landmark,
    stages: stages(
      ["To research", "slate"],
      ["Contacted", "blue"],
      ["Meeting", "violet"],
      ["Interested", "amber"],
      ["Committed", "green"],
      ["Passed", "red"],
    ),
    fields: [
      field("amount", "Could invest", "money", 124),
      field("intro", "Introduced by", "text", 160),
      field("asked", "Last asked", "date", 116),
    ],
  },
  {
    id: "guests",
    name: "Event guests",
    of: "person",
    icon: Ticket,
    stages: stages(
      ["To invite", "slate"],
      ["Invited", "blue"],
      ["Coming", "green"],
      ["Cannot come", "red"],
      ["Was there", "violet"],
    ),
    fields: [field("brings", "Brings somebody", "check", 130), field("food", "Food", "text", 160)],
  },
  {
    id: "back",
    name: "Customers to win back",
    of: "company",
    icon: Undo2,
    stages: stages(
      ["Quiet", "slate"],
      ["Contacted", "blue"],
      ["Talking again", "amber"],
      ["Back", "green"],
      ["Let go", "red"],
    ),
    fields: [
      field(
        "why",
        "Why they left",
        "select",
        150,
        choices(
          ["Price", "amber"],
          ["Missing feature", "violet"],
          ["No time for it", "slate"],
          ["Chose another product", "red"],
        ),
      ),
      field("left", "Left on", "date", 116),
    ],
  },
  {
    id: "renewals",
    name: "Renewals",
    of: "deal",
    icon: CalendarClock,
    stages: stages(
      ["To check", "slate"],
      ["Talked", "blue"],
      ["At risk", "red"],
      ["Agreed", "green"],
    ),
    fields: [field("until", "Runs until", "date", 116)],
  },
];

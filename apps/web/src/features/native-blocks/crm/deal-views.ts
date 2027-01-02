import type { Filter } from "@/features/records/table/condition";
import type { Sort } from "@/features/records/table/layout";
import type { ViewOf } from "@/lib/place";
import type { Field } from "@/sync/records/types";

/** One way to look at the records of a page, which has a tab of its own. */
export type View = {
  name: string;
  /** What belongs in it, by what the options of a field mean, whatever a team calls them. */
  where: { field: string; is: "is" | "is_not"; means: string[] }[];
  /** The columns that its table starts with, and its order, if it has one. */
  columns: string[];
  sort?: Sort;
  /** It is a board until somebody wants a table. */
  isBoard?: boolean;
};

/** Neither won nor lost. */
export const isOpen: View["where"][number] = {
  ...{ field: "stage", is: "is_not", means: ["won", "lost"] },
};
const columns = [
  ...["name", "stage", "value", "next_step", "expected_close", "owner", "days_in_stage"],
  "type",
];
const open = {
  columns,
  sort: { field: "expected_close", descending: false },
};
const lastClosed = { field: "closed", descending: true };

/** The tabs of the deals. */
export const dealViews: Record<ViewOf<"crm-deals">, View> = {
  pipeline: { name: "Pipeline", where: [isOpen], columns, isBoard: true },
  open: { ...open, name: "Open deals", where: [isOpen] },
  renewals: {
    ...open,
    name: "Renewals",
    where: [isOpen, { field: "type", is: "is", means: ["renewal"] }],
  },
  won: {
    name: "Won",
    where: [{ field: "stage", is: "is", means: ["won"] }],
    columns: ["name", "value", "closed", "company", "owner", "type"],
    sort: lastClosed,
  },
  lost: {
    name: "Lost",
    where: [{ field: "stage", is: "is", means: ["lost"] }],
    columns: ["name", "lost_because", "lost_in", "value", "closed", "try_again_on", "owner"],
    sort: lastClosed,
  },
};

/** What a view asks for, with the options that this workspace has for it. */
export const filtersOf = (where: View["where"], fields: Field[]): Filter[] =>
  where.map(({ field, is, means }) => {
    const of = fields.find((one) => one.field === field);
    const options = of?.type === "choice" ? of.options : [];
    const value = options.flatMap((one) => (means.includes(one.means ?? "") ? one.id : []));
    return { id: `view ${field}`, field, is, value, isOfView: true };
  });

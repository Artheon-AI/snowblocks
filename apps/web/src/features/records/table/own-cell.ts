import type { ComponentType } from "react";

import type { EditorProps } from "@/features/records/leaving";

/**
 * A column whose cells say more than a value, and in which somebody changes another record than that
 * of the row. The block brings it, and the table puts it at its place.
 */
export type OwnCell = {
  /** Whether it opens for whoever looks. */
  opens: (id: string) => boolean;
  /** Why it is not emptied. Nothing where there is nothing to empty, or nobody could change it. */
  keeps: (id: string) => string | undefined;
  /** Why nothing is pasted into it. */
  takesNothing: string;
  Shows: ComponentType<{
    id: string;
    /** It is selected, and the keyboard is in the table. */
    isActive: boolean;
    edit: () => void;
    leave: EditorProps["leave"];
  }>;
  Edits: ComponentType<{ id: string } & Pick<EditorProps, "label" | "typed" | "leave">>;
  /** What the line of the row says of it on a phone, below all others. */
  Line: ComponentType<{ id: string }>;
};
/** By the name of the column. The same object for as long as the table shows the same. */
export type OwnCells = Partial<Record<string, OwnCell>>;

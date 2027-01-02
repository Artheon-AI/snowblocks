import { cellOf, edited, linesOf, textsOf } from "./columns";
import type { At } from "./edits";
import type { Store } from "./store";
import type { Column, EditField, Field, Kind, Option, RecordData } from "./types";

/**
 * Why one of several records keeps what it says. It has the value of another record, or needs one
 * to say this, it is not as `only` of its kind asks, it would be about nobody, or it says so already.
 */
export type Left = "borrowed" | "nowhere" | "barred" | "alone" | "same";

/** What saying the same in one cell changes in each of several records, or why it changes nothing. */
export function createForMany({
  columnOf,
  kindOf,
  fields,
  optionOf,
  store,
}: {
  columnOf: (at: Pick<At, "kind" | "column">) => Column | undefined;
  kindOf: (kind: string) => Kind | undefined;
  fields: ReadonlyMap<string, Field[]>;
  optionOf: (record: RecordData, field: string) => Option | undefined;
  store: Pick<Store, "get" | "isGone">;
}) {
  /** Whether that record is in the trash or erased. Nobody sees a link to it. */
  const isOut = (id: string) => !!store.get(id)?.trashed_at || store.isGone(id);
  return function changeIn(
    { kind, column: name }: Pick<At, "kind" | "column">,
    record: RecordData,
    want: string,
  ): EditField[] | Left {
    const about = kindOf(kind);
    const first = columnOf({ kind, column: name })!;
    /** Whom this cell of the record leads to, as far as anybody sees it. */
    const linked = (column: string) => {
      const id = columnOf({ kind, column })!.read(record);
      return isOut(id) ? "" : id;
    };
    const only = about?.only?.[name];
    if (only && !only.means.includes(optionOf(record, only.field)?.means ?? null)) return "barred";
    const through = about?.borrows?.[name]?.through;
    if (through && linked(through)) return "borrowed";
    if (first.through && !linked(first.through)) return want ? "nowhere" : "same";

    const edits = editsOf();
    if (!edits.length) return "same";
    const { fields: those = [] } = about?.together ?? {};
    if (first.fields.some((field) => those.includes(field))) {
      const after = edited(fields.get(kind) ?? [], record, edits);
      if (those.every((field) => !textsOf(after, field).some(Boolean))) return "alone";
    }
    return edits;

    function editsOf() {
      // They are chosen together, and a link to one in the trash stays.
      const column = first.all ? columnOf({ kind, column: first.all })! : first;
      const now = column.read(record);
      if (column.isAll && column.is.type === "link")
        return column.edit(record, [...linesOf(now).filter(isOut), want].join("\n"));
      if (!column.of || column.part || column.is.type !== "link" || !now || !isOut(now))
        return column.edit(record, want);
      // That one keeps its link too, so another one goes beside it and is the main one then.
      if (!want) return [];
      const beside = columnOf({ kind, column: cellOf.added(column.of) })!.edit(record, want);
      const chosen = column.main && columnOf({ kind, column: cellOf.chosen(column.main) });
      return [...beside, ...(chosen ? chosen.edit(record, want) : [])];
    }
  };
}
export type ChangeIn = ReturnType<typeof createForMany>;

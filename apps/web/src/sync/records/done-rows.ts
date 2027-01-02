import type { Leaving, Rows } from "./finishing";
import type { List } from "./list";
import type { Kind, RecordData } from "./types";

/** The rows of what is done and of what is not, in all lists that a page has. */
export function rowsOfDone(
  lists: Map<string, List>,
  kindOf: (kind: string) => Kind | undefined,
): Rows {
  /**
   * Whether a list has only what is not done yet, or only what is. Then a row of it goes when
   * somebody finishes that, or opens it again. Nothing for any other list.
   */
  function hasDone({ query: { kind, where = [] } }: List) {
    const { finishes } = kindOf(kind) ?? {};
    const says = finishes && where.find(({ field }) => field === finishes.at)?.is;
    return says === "filled" ? true : says === "empty" ? false : undefined;
  }
  /** Whether a list has rows that are about to go there. */
  function holdsBefore(list: List, to: Leaving) {
    const has = hasDone(list);
    return has === undefined ? undefined : to === "trash" || has !== (to === "done");
  }
  return {
    settle: (kind) => lists.forEach((list) => list.kind === kind && list.settle()),
    leave: (ids, to) =>
      lists.forEach((list) => holdsBefore(list, to) && !list.query.trash && list.leave(ids)),
    left: (ids, to, isTaken) =>
      lists.forEach((list) => {
        const isBefore = holdsBefore(list, to);
        if (isBefore === undefined || list.query.trash) return;
        // It has no rows, so only the server knows whether it is another one.
        if (list.query.count_only) return isTaken ? list.refresh() : undefined;
        if (!isTaken) return isBefore ? list.putBack(ids) : undefined;
        if (isBefore) {
          // An undo says it only now.
          list.takeOut(ids);
          return list.taken(ids);
        }
        list.putBack(ids);
        list.admit(ids);
        list.refresh();
      }),
  };
}

/** What a record shows as soon as somebody finishes it or opens it again. */
export function shownAsDone(
  kind: Kind | undefined,
  /** Not read yet, it has nothing to show either. */
  saw: RecordData | undefined,
  isDone: boolean,
) {
  if (!kind?.finishes || !saw) return [];
  const field = kind.finishes.at;
  const { [field]: since = null } = saw as Record<string, unknown>;
  const want = isDone ? new Date().toISOString() : null;
  const at = { kind: kind.name, id: saw.id, column: field };
  return [{ at, fields: [{ field, saw: since, want }] }];
}

import { totalOf, type Money } from "@/lib/amounts";
import type { Source } from "@/features/records/source";
import type { TaskData } from "@/features/native-blocks/crm/tasks/tasks-of";
import { textsOf } from "@/sync/records/columns";
import { isSeveral } from "@/sync/records/reading";
import type { Field, Query, RecordData } from "@/sync/records/types";

type Key = string | number | undefined;
/** By what a record stands in the order of this field. One that says nothing has no key. */
function keyOf({ records, members }: Pick<Source, "records" | "members">, is: Field) {
  return (record: RecordData): Key => {
    const says = (record as Record<string, unknown>)[is.field];
    // Whoever never answered stands with no.
    if (is.type === "yes_no") return says === true ? 1 : 0;
    if (says == null) return undefined;
    switch (is.type) {
      case "choice":
        if (isSeveral(is)) {
          const names = is.options.filter(({ id }) => textsOf(record, is.field).includes(id));
          return names.length
            ? names
                .map(({ name }) => name.toLowerCase())
                .toSorted()
                .join(", ")
            : undefined;
        }
        return is.options.findIndex(({ id }) => id === says);
      case "number":
        return Number(says);
      case "money":
        return Number(records.worth(record.id) ?? totalOf(says as Money));
      case "days":
        // The longer it is there, the earlier it came.
        return -Date.parse((says as { since: string }).since);
      case "person":
        return members?.get(textsOf(record, is.field)[0] ?? "")?.name.toLowerCase();
      case "link":
        // The next step stands by its day, as on the server.
        if (is.kind === "task") {
          const [task = ""] = textsOf(record, is.field);
          return (records.seen(task) as TaskData | undefined)?.due ?? undefined;
        }
        return records.called(textsOf(record, is.field)[0] ?? "")?.toLowerCase();
      default:
        return typeof says === "string" ? says.toLowerCase() : undefined;
    }
  };
}

/**
 * Before how many of these a card stands on a board that is sorted, as far as the page can say. The
 * next answer of the server puts it right.
 */
export function sortedAt(
  source: Pick<Source, "records" | "members">,
  { kind, sort = [] }: Query,
  id: string,
  ids: string[],
) {
  const { records } = source;
  const fields = records.fields(kind) ?? [];
  const by = sort.flatMap(({ field, descending }) => {
    const is = fields.find((one) => one.field === field);
    return is ? [{ key: keyOf(source, is), up: descending ? -1 : 1 }] : [];
  });
  const card = records.seen(id);
  if (!card) return ids.length;
  const isBefore = (other: RecordData) => {
    for (const { key, up } of by) {
      const [mine, its] = [key(card), key(other)];
      if (mine === its) continue;
      // Whoever says nothing comes last in both directions.
      if (mine === undefined || its === undefined) return its === undefined;
      return (mine < its ? -1 : 1) * up < 0;
    }
    return false;
  };
  const at = ids.findIndex((one) => {
    const other = records.seen(one);
    return !!other && isBefore(other);
  });
  return at < 0 ? ids.length : at;
}

// PROTOTYPE ONLY. The rows of a view in groups by one field: headings in a table, lanes on a board.
import { PEOPLE } from "../../data";
import { STRENGTHS, valueOf, type Row } from "./derive";
import { memberName, OptionMark, RecordLink } from "./marks";
import { Stars, StrengthMark } from "./fields";
import {
  blank,
  recordIn,
  type Data,
  type Field,
  type Kind,
  type Option,
  type Value,
} from "./model";
import { textOf } from "./values";

export type RowGroup = { id: string; value: Value; name: string; option?: Option; rows: Row[] };

const EMPTY = "none";
const idOf = (field: Field, value: Value) =>
  field.type === "check" ? (value === true ? "yes" : "no") : blank(value) ? EMPTY : String(value);

/** Every value the field can have, as far as that is known without looking at the rows. */
function given(field: Field): RowGroup[] {
  switch (field.type) {
    case "status":
    case "select":
      return (field.options ?? []).map((option) => ({
        id: option.id,
        value: option.id,
        name: option.name,
        option,
        rows: [],
      }));
    case "user":
      return PEOPLE.map(({ id }) => ({ id, value: id, name: memberName(id), rows: [] }));
    case "rating":
      return [5, 4, 3, 2, 1].map((value) => ({
        id: String(value),
        value,
        name: `${String(value)} of 5`,
        rows: [],
      }));
    case "check":
      return [
        { id: "yes", value: true, name: field.name, rows: [] },
        { id: "no", value: false, name: `Not ${field.name.toLowerCase()}`, rows: [] },
      ];
    case "strength":
      return [...STRENGTHS].reverse().map((value) => ({
        id: value,
        value,
        name: value === "None" ? "No relationship" : value,
        rows: [],
      }));
    default:
      return [];
  }
}

/** In the order of the options, with what says nothing last. `all` keeps groups without a row. */
export function groupRows(
  data: Data,
  rows: Row[],
  path: string,
  field: Field,
  all = false,
): RowGroup[] {
  const groups = new Map(given(field).map((group) => [group.id, group]));
  const free = groups.size === 0;
  const none: RowGroup = {
    id: EMPTY,
    value: null,
    name: `No ${field.name.split(" › ").at(-1)?.toLowerCase() ?? ""}`,
    rows: [],
  };
  for (const row of rows) {
    const value = valueOf(data, row, path);
    const id = idOf(field, value);
    if (id === EMPTY) {
      none.rows.push(row);
      continue;
    }
    let group = groups.get(id);
    if (!group) groups.set(id, (group = { id, value, name: textOf(data, field, value), rows: [] }));
    group.rows.push(row);
  }
  const named = [...groups.values()];
  if (free) named.sort((a, b) => a.name.localeCompare(b.name));
  return [...named.filter((group) => all || group.rows.length > 0), none].filter(
    (group) => group !== none || none.rows.length > 0,
  );
}

/** What stands at the head of a group. */
export function GroupName({ data, field, group }: { data: Data; field: Field; group: RowGroup }) {
  if (group.option) return <OptionMark option={group.option} />;
  if (field.type === "strength" && group.value !== "None")
    return <StrengthMark value={group.value as "Good"} />;
  if (field.type === "rating" && group.value) return <Stars value={Number(group.value)} />;
  if (field.type === "record" && recordIn(data, String(group.value)))
    return <RecordLink to={String(group.value)} plain />;
  return <span className="truncate">{group.name}</span>;
}

const LANES: Record<Kind, string> = { company: "status", person: "owner", deal: "stage" };
/** Where the lanes come from when a board was not told. */
export const lanesOf = (kind: Kind, listId?: string): string =>
  listId ? "list.stage" : LANES[kind];

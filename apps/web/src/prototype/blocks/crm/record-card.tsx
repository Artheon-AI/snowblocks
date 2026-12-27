// PROTOTYPE ONLY. A card of a board of companies, contacts or a list: the name, and what the first
// columns of the view say. Changing the columns changes the card.
import { valueOf, type Row } from "./derive";
import { Show } from "./fields";
import { RecordMark } from "./marks";
import { blank, useCrm, type Column, type FieldType } from "./model";
import { fieldAt, total } from "./schema";

/** These say what they are without their name. */
const PLAIN = new Set<FieldType>([
  "status",
  "select",
  "multi",
  "user",
  "record",
  "email",
  "strength",
  "rating",
]);

export function RecordCard({
  row,
  columns,
  group,
}: {
  row: Row;
  columns: Column[];
  /** The lane says this already. */
  group: string;
}) {
  const data = useCrm();
  const { rec, list } = row;
  const shown = columns
    .slice(1)
    .flatMap(({ field: path }) => {
      const field = path === group ? undefined : fieldAt(data, rec.kind, path, list?.id);
      const value = field && valueOf(data, row, path);
      const nothing =
        blank(value) ||
        value === false ||
        value === "None" ||
        ((field?.type === "money" || field?.type === "value") && total(value) === 0);
      return field && !nothing ? [{ path, field }] : [];
    })
    .slice(0, 4);
  return (
    <>
      <div className="flex items-center gap-2">
        <RecordMark rec={rec} />
        <span className="min-w-0 flex-1 truncate font-medium">{rec.name}</span>
      </div>
      {shown.length > 0 && (
        <dl className="flex flex-col gap-1 text-text-2">
          {shown.map(({ path, field }) => (
            <div key={path} title={field.name} className="flex min-w-0 items-center gap-2">
              <dt className={PLAIN.has(field.type) ? "sr-only" : "shrink-0"}>
                {field.name.replace(/^.* › /, "")}
              </dt>
              <dd className="flex min-w-0 items-center text-foreground">
                <Show data={data} row={row} path={path} field={field} plain />
              </dd>
            </div>
          ))}
        </dl>
      )}
    </>
  );
}

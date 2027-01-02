import { columnOf } from "./columns";
import { columnAt, stepIn } from "./paths";
import type { At } from "./edits";
import type { Column, Field, Kind } from "./types";

type Known = { of: Field[] | undefined; its?: Column | undefined; column: Column | undefined };

type Needs = {
  kinds: Kind[];
  fields: { get: (kind: string) => Field[] | undefined; has: (kind: string) => boolean };
  /** The kind of a record that is there. */
  kindOf: (id: string) => string | undefined;
};

/** What each cell is about. It is the same object until somebody changes the fields behind it. */
export function createColumns({ kinds, fields, kindOf }: Needs) {
  const columns = new Map<string, Known>();
  /** What a cell is about. Nothing as long as nobody knows the fields of its kind. */
  return function column({ kind, column: name }: Pick<At, "kind" | "column">): Column | undefined {
    const [key, of] = [`${kind} ${name}`, fields.get(kind)];
    const known = columns.get(key);
    const step = of && stepIn(of, name);
    if (!step) {
      if (known && known.of === of) return known.column;
      const made = columnOf(
        kinds.find((one) => one.name === kind)!,
        of ?? [],
        name,
        kindOf,
      );
      columns.set(key, { of, column: made });
      return made;
    }
    const { path } = step;
    const its = fields.has(path.kind)
      ? column({ kind: path.kind, column: step.column })
      : undefined;
    if (known && known.of === of && known.its === its) return known.column;
    const { label = "" } = column({ kind, column: path.cell }) ?? {};
    const made = its && columnAt(path, step.column, label, its);
    columns.set(key, { of, its, column: made });
    return made;
  };
}

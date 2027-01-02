import { cellsOf } from "./columns";
import type { Column, Field, Kind } from "./types";

/** One step from a record to the one that it belongs to, such as from a contact to its company. */
export type Path = {
  /** What stands before the fields of that one, such as `company` in `company.status`. */
  name: string;
  /** The kind of the other one. */
  kind: string;
  /** The cell that leads there. */
  cell: string;
};

/** What the server says about a step. With `several` it leads to more than one record. */
type Said = { kind: string; several: boolean };

/**
 * The fields, of which each one that leads to a single other record says by what name a list takes
 * that step. The others are only for filters.
 */
export function withPaths(fields: Field[], paths: Record<string, Said> = {}): Field[] {
  const steps = Object.entries(paths).flatMap(([name, { kind, several }]) => {
    if (several) return [];
    const leads = (field: string) =>
      fields.some((one) => one.field === field && one.type === "link" && one.kind === kind);
    const found =
      fields.find((one) => one.field === name && leads(name)) ??
      fields.find((one) => one.type === "main" && leads(one.of));
    return found ? [[found.field, { name, kind }] as const] : [];
  });
  const byField = new Map(steps);
  if (!byField.size) return fields;
  return fields.map((one) => {
    const path = byField.get(one.field);
    return path ? { ...one, path } : one;
  });
}

/** The steps that a table can take from records with these fields. */
export const pathsOf = (fields: Field[] = []): Path[] =>
  fields.flatMap(({ field, path }) => (path ? [{ ...path, cell: field }] : []));

/** The step in the name of a cell, and the cell there. Nothing for a cell of the record itself. */
export function stepIn(fields: Field[], name: string) {
  // What a link says has a name with a dot as well.
  if (fields.some(({ parts = [] }) => parts.some(({ field }) => field === name))) return undefined;
  const path = pathsOf(fields).find((one) => name.startsWith(`${one.name}.`));
  return path && { path, column: name.slice(path.name.length + 1) };
}

/** The cells of the other record that a table can have a column of, all but its name. */
export const cellsAt = (path: Path, kind: Kind, fields: Field[]) =>
  cellsOf(kind, fields)
    .filter((name) => name !== "name")
    .map((name) => `${path.name}.${name}`);

/**
 * A column with what another record says. The cell of that one has the value, see `shownAt` in
 * `way.ts`, so by itself this says nothing and changes nothing.
 */
export const columnAt = (path: Path, column: string, label: string, its: Column): Column => ({
  ...{ label: `${label} › ${its.label}`, is: its.is, fields: [] },
  ...{ by: `${path.name}.${its.by}`, asks: `${path.name}.${its.asks}` },
  ...{ through: path.cell, needs: path.kind },
  ...(its.made && { made: true }),
  ...(its.needed && { needed: true }),
  via: { name: path.cell, label, kind: path.kind, column, called: its.label },
  read: () => "",
  edit: () => [],
});

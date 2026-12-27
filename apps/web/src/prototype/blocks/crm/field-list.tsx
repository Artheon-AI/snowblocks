// PROTOTYPE ONLY. The fields of a kind of record to choose from: its own, a list's, and those of
// the company or contact it belongs to. Columns, filters and sorting pick from it.
import { useMemo } from "react";

import type { Data, Field, Kind } from "./model";
import { Pick, type Choice } from "./pickers";
import { fieldAt, fieldsOf } from "./schema";

/** Every path somebody can show, filter or sort by. */
export function pathsOf(data: Data, kind: Kind, listId?: string): { path: string; field: Field }[] {
  const list = listId ? data.lists[listId] : undefined;
  const paths = [
    ...(list
      ? ["list.stage", ...list.fields.map((field) => `list.${field.id}`), "list.added"]
      : []),
    ...fieldsOf(data, kind).map((field) => field.id),
    // One step further, to the company.
    ...fieldsOf(data, kind)
      .filter((field) => field.type === "record")
      .flatMap((via) =>
        fieldsOf(data, via.to ?? "company")
          .filter((field) => field.id !== "name")
          .map((field) => `${via.id}.${field.id}`),
      ),
  ];
  return paths.flatMap((path) => {
    const field = fieldAt(data, kind, path, listId);
    return field ? [{ path, field }] : [];
  });
}

export function FieldList({
  data,
  kind,
  listId,
  hide = [],
  onPick,
}: {
  data: Data;
  kind: Kind;
  listId?: string | undefined;
  hide?: string[];
  onPick: (path: string) => void;
}) {
  const choices = useMemo<Choice[]>(
    () =>
      pathsOf(data, kind, listId)
        .filter(({ path }) => !hide.includes(path))
        .map(({ path, field }) => ({
          id: path,
          name: field.name,
          ...(path.startsWith("list.") ? { note: "This list" } : {}),
        })),
    [data, kind, listId, hide],
  );
  return (
    <Pick
      choices={choices}
      value={[]}
      search
      placeholder="Find a field"
      onPick={([path]) => path && onPick(path)}
    />
  );
}

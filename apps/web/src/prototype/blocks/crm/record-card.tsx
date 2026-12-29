// PROTOTYPE ONLY. A card of a board of companies, contacts or a list: the name, and what the first
// columns of the view say. Changing the columns changes the card.
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { useDevice } from "../../nav";
import { useProto } from "../../state";
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "../../ui/context-menu";
import { focusCard } from "./deal-card";
import { valueOf, type Row } from "./derive";
import { Show } from "./fields";
import { RecordMark } from "./marks";
import { blank, useCrm, type Column, type FieldType } from "./model";
import { BesideButton } from "../../shared/beside-button";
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
  menu,
}: {
  row: Row;
  columns: Column[];
  /** The lane says this already. */
  group: string;
  /** What a right press on it offers, as on a row of a table. */
  menu: ReactNode;
}) {
  const data = useCrm();
  const phone = useDevice() === "phone";
  const { rec, list } = row;
  const beside = useProto((s) => s.peek === rec.ref);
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
    <ContextMenu>
      <ContextMenuTrigger
        className="-m-(--space-2-5) flex flex-col gap-(--space-2) p-(--space-2-5)"
        // A finger that rests on a card picks it up.
        onTouchStart={(event) => event.preventBaseUIHandler()}
      >
        <div className="flex items-center gap-2">
          <RecordMark rec={rec} />
          <span className="min-w-0 flex-1 truncate font-medium">{rec.name}</span>
          {!phone && (
            <BesideButton
              of={rec.ref}
              name={rec.name}
              open={beside}
              onOpen={focusCard}
              className={cn(
                "-my-0.5 -mr-1",
                !beside &&
                  "hidden group-focus-within/card:grid group-hover/card:grid pointer-coarse:grid",
              )}
            />
          )}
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
      </ContextMenuTrigger>
      <ContextMenuContent
        className="w-52"
        onClick={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
      >
        {menu}
      </ContextMenuContent>
    </ContextMenu>
  );
}

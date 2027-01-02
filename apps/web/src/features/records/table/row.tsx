import type { ComponentProps, MouseEvent } from "react";

import { useSource } from "@/features/records/source";
import type { RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import { TableCell } from "./cell";
import type { Selected } from "./cursor";
import type { OwnCells } from "./own-cell";
import { Tick } from "./tick";
import type { Ticks } from "./ticks";
import type { Goal } from "./use-finds";

type Cell = ComponentProps<typeof TableCell>;

/** One record of the table, at its place. */
export function Row({
  kind,
  id,
  index,
  height,
  names,
  own,
  selected,
  hasKeyboard,
  found,
  look,
  ticks,
  isTicking,
  isOpened,
  keepKeyboard,
  acts,
}: {
  kind: RecordKind;
  id: string;
  index: number;
  height: number;
  /** Its cells, in their order. */
  names: string[];
  /** Those that the block shows in a way of its own. */
  own: OwnCells | undefined;
  /** Only while the cell is in this row. */
  selected: Selected | undefined;
  hasKeyboard: boolean;
  found: Goal | undefined;
  look: string;
  ticks: Ticks | undefined;
  isTicking: boolean;
  /** It is open beside the table. */
  isOpened: boolean;
  keepKeyboard: {
    onMouseDown: (event: MouseEvent) => void;
    onClick: () => void;
  };
  acts: Pick<Cell, "select" | "edit" | "press" | "leave">;
}) {
  const { records } = useSource();
  const isTicked = !!ticks?.ids.has(id);
  return (
    <div
      role="row"
      data-row={id}
      aria-rowindex={index + 2}
      aria-selected={ticks && isTicked}
      data-on={isTicked || isOpened ? "" : undefined}
      style={{ top: index * height }}
      className={cn(
        "group/row absolute inset-x-0 grid h-(--line-h) grid-cols-(--cols) border-b border-hair hover:bg-(--wash-hover) data-on:bg-(--wash-on)",
        // Its question lies over the rows below and over their names.
        selected && "z-11",
      )}
    >
      {ticks && (
        <Tick
          {...{ id, isTicked }}
          isShown={isTicking}
          toggle={(isStretch) => ticks.toggle(id, isStretch)}
          {...keepKeyboard}
        />
      )}
      {names.map((name, at) => {
        const isSelected = name === selected?.column;
        return (
          <TableCell
            key={name}
            {...{ kind, id, isSelected, ...acts }}
            // What the search does not count has no colour either.
            look={records.column({ kind, column: name })!.via ? "" : look}
            column={name}
            label={records.column({ kind, column: name })!.label}
            place={at + (ticks ? 2 : 1)}
            isFirst={at === 0}
            special={own?.[name]}
            isOpened={at === 0 && isOpened}
            isActive={isSelected && hasKeyboard}
            isFound={!!look && found?.id === id && found.column === name && isSelected}
            isEdited={isSelected && selected.isEdited}
            typed={isSelected ? selected.typed : undefined}
          />
        );
      })}
    </div>
  );
}

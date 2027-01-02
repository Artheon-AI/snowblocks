import { useSyncExternalStore } from "react";

import { RecordMark } from "@/features/records/record-mark";
import { shownIn, useShown, useSource } from "@/features/records/source";
import { Value } from "@/features/records/value";
import { ownType } from "@/sync/records/reading";
import type { At } from "@/sync/records/edits";
import type { Column, FieldType } from "@/sync/records/types";
import { useAside, useCell, useColumn, useOf } from "@/sync/records/use-records";
import { Loading, MarkOrTick, Ways, type CardProps } from "./card-head";

/** So many of its columns fit on a card. */
const MOST = 4;
/** These say what they are without their name. */
const isPlain = (is: FieldType) =>
  ["choice", "person", "link", "email"].includes(is.type) || ownType(is) === "rating";

/** The first of these fields in which the record says something. */
function useFilled({ kind, id, shows }: Pick<CardProps, "kind" | "id" | "shows">) {
  const { records } = useSource();
  const cellsIn = () =>
    shows.flatMap((column) => {
      const is = records.column({ kind, column })?.is;
      return is && column !== "name"
        ? [{ column, is, text: records.cell({ kind, id, column }).text }]
        : [];
    });
  return useSyncExternalStore(
    (changed) => {
      // One that a link leads to can come into the trash by itself.
      const links = cellsIn().flatMap(({ is, text }) => (is.type === "link" && text ? [text] : []));
      const ends = ["fields", id, ...links].map((one) => records.watch(one, changed));
      return () => ends.forEach((end) => end());
    },
    () =>
      cellsIn()
        .filter(({ is, text }) => shownIn(records, is, text))
        .slice(0, MOST)
        .map(({ column }) => column)
        .join(" "),
  );
}

/**
 * What a company or a contact says on a board: its name, and the first columns that say something.
 * `shows` are the columns of the view, without the one that the board has its own columns by.
 */
export function OfRecord(props: CardProps) {
  const { kind, id } = props;
  const { records } = useSource();
  const isRead = useOf(records, id, () => !!records.get(id));
  const name = useOf(records, id, () => records.called(id)) || "No name";
  const filled = useFilled(props);
  if (!isRead) return <Loading />;
  return (
    <div className="flex flex-col gap-(--space-2)">
      <div className="relative flex min-h-5 items-center gap-2">
        <MarkOrTick {...props} {...{ name }}>
          <RecordMark {...{ kind, name }} />
        </MarkOrTick>
        <span className="min-w-0 flex-1 truncate font-medium" title={name}>
          {name}
        </span>
        <Ways {...props} {...{ name }} />
      </div>
      {filled && (
        <dl className="flex flex-col gap-1 text-text-2">
          {filled.split(" ").map((column) => (
            <Fact key={column} at={{ kind, id, column }} />
          ))}
        </dl>
      )}
    </div>
  );
}
function Fact({ at }: { at: At }) {
  const { records } = useSource();
  const column = useColumn(records, at);
  if (!column) return null;
  return (
    <div title={column.label} className="flex min-w-0 items-center gap-2">
      <dt className={isPlain(column.is) ? "sr-only" : "shrink-0"}>{column.label}</dt>
      <dd className="flex min-w-0 items-center text-foreground">
        <SaidOnCard {...{ at, column }} />
      </dd>
    </div>
  );
}

/** What a cell says, where nobody changes it. */
export function SaidOnCard({ at, column: { is } }: { at: At; column: Column }) {
  const { records, zone } = useSource();
  const text = useShown(is, useCell(records, at).text);
  const aside = useAside(records, at, zone);
  return <Value {...{ is, text, aside }} />;
}

// PROTOTYPE ONLY. Cells as a spreadsheet knows them: what a value is as copied text, what pasted
// text means for a field, and how a block of cells lands on another one.
import { PEOPLE } from "../../data";
import { canEdit, told } from "./actions";
import { valueOf, type Row } from "./derive";
import {
  crm,
  recordIn,
  recordsOf,
  same,
  setCells,
  type CellChange,
  type Data,
  type Field,
  type Value,
} from "./model";
import { exportOf, readValue } from "./values";

export type Cell = { field: Field; path: string };

const plain = (text: string) => text.trim().toLowerCase();

/** What a text means for a field. `undefined` when it means nothing there. */
export function readCell(data: Data, field: Field, text: string): Value {
  const said = text.trim();
  if (!said) return null;
  switch (field.type) {
    case "status":
    case "select":
      return field.options?.find((option) => plain(option.name) === plain(said))?.id;
    case "multi": {
      const ids = said
        .split(/\s*[,;]\s*/)
        .map((name) => field.options?.find((option) => plain(option.name) === plain(name))?.id);
      return ids.every((id) => id !== undefined) ? ids : undefined;
    }
    case "user":
      return PEOPLE.find(
        (person) =>
          plain(person.name) === plain(said) ||
          plain(person.name.split(" ")[0] ?? "") === plain(said) ||
          person.id === plain(said),
      )?.id;
    case "record":
      return recordsOf(data, field.to ?? "company").find((rec) => plain(rec.name) === plain(said))
        ?.ref;
    case "records": {
      const all = recordsOf(data, field.to ?? "person");
      const refs = said
        .split(/\s*[,;]\s*/)
        .map((name) => all.find((rec) => plain(rec.name) === plain(name))?.ref);
      return refs.every((ref) => ref !== undefined) ? refs : undefined;
    }
    case "link":
      return said.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
    default:
      return readValue(field, said);
  }
}

/** Whether a cell can be written to. A contact without a company has no company's status. */
export function writable(data: Data, row: Row, path: string, field: Field): boolean {
  if (path.startsWith("list.") && !row.entry) return false;
  const dot = path.indexOf(".");
  if (dot !== -1 && !path.startsWith("list."))
    return (
      !field.computed && recordIn(data, String(row.rec.values[path.slice(0, dot)])) !== undefined
    );
  return canEdit(row.rec, path, field);
}

/** Where a cell keeps its value: on the record, on its company, or on its line in a list. */
export function changeOf(data: Data, row: Row, path: string, value: Value): CellChange {
  if (path.startsWith("list.") && row.list)
    return { ref: row.rec.ref, field: path.slice(5), value, list: row.list.id };
  const dot = path.indexOf(".");
  if (dot === -1) return { ref: row.rec.ref, field: path, value };
  const via = recordIn(data, String(row.rec.values[path.slice(0, dot)]));
  return { ref: via?.ref ?? row.rec.ref, field: path.slice(dot + 1), value };
}

const cannotBeEmpty = (field: Field, path: string) =>
  field.type === "status" || path === "name" || field.type === "step";

type Block = { text: string; cells: { type: Field["type"]; value: Value }[][] };
/** What was copied here last. Text alone would lose the monthly part of an amount. */
let kept: Block | null = null;

const clean = (text: string) => text.replace(/[\t\r\n]+/g, " ");
export function copyCells(data: Data, rows: Row[], cols: Cell[]): string {
  const cells = rows.map((row) =>
    cols.map(({ path, field }) => ({ type: field.type, value: valueOf(data, row, path) })),
  );
  const text = cells
    .map((line, at) =>
      line
        .map((cell, index) => {
          const col = cols[index];
          return col && rows[at] ? clean(exportOf(data, col.field, cell.value)) : "";
        })
        .join("\t"),
    )
    .join("\n");
  kept = { text, cells };
  return text;
}

const lines = (text: string) =>
  text
    .replaceAll("\r", "")
    .replace(/\n$/, "")
    .split("\n")
    .map((line) => line.split("\t"));

const cellsOf = (count: number) => `${String(count)} ${count === 1 ? "cell" : "cells"}`;

/**
 * Pastes text over cells. One copied cell fills everything that is marked, a block lands from the
 * upper left. What makes no sense in a field is left out, and the words say so.
 */
export function pasteCells(
  text: string,
  rows: Row[],
  cols: Cell[],
  at: { row: number; col: number; rows: number; cols: number },
): { rows: number; cols: number } | undefined {
  const data = crm();
  const said = lines(text);
  const own = kept?.text === text ? kept.cells : undefined;
  const [height, width] = [said.length, Math.max(...said.map((line) => line.length))];
  const one = height === 1 && width === 1;
  // A block goes into what is marked as often as it fits, as in any spreadsheet.
  const tall = at.rows % height === 0 ? at.rows : height;
  const wide = at.cols % width === 0 ? at.cols : width;
  const changes: CellChange[] = [];
  let left = 0;
  let wrong = "";
  for (let down = 0; down < tall; down += 1)
    for (let over = 0; over < wide; over += 1) {
      const [row, col] = [rows[at.row + down], cols[at.col + over]];
      const words = said[down % height]?.[over % width];
      if (!row || !col || words === undefined) {
        left += 1;
        continue;
      }
      const copied = own?.[down % height]?.[over % width];
      const value =
        copied?.type === col.field.type && col.field.type !== "step"
          ? copied.value
          : readCell(data, col.field, words);
      if (
        !writable(data, row, col.path, col.field) ||
        col.field.type === "step" ||
        value === undefined ||
        (value === null && cannotBeEmpty(col.field, col.path))
      ) {
        left += 1;
        if (value === undefined && !wrong) wrong = `${col.field.name} does not know “${words}”`;
        continue;
      }
      if (!same(valueOf(data, row, col.path), value))
        changes.push(changeOf(data, row, col.path, value));
    }
  if (changes.length > 0 || left > 0)
    told(
      changes.length === 0 ? "Nothing was pasted" : `${cellsOf(changes.length)} pasted`,
      changes.length > 0 ? setCells(`Pasted ${cellsOf(changes.length)}`, changes) : "",
      left > 0 ? wrong || `${cellsOf(left)} left out, because nobody can type in them` : undefined,
    );
  return one ? undefined : { rows: tall, cols: wide };
}

/** Empties every cell that can be empty. */
export function clearCells(rows: Row[], cols: Cell[]): void {
  const data = crm();
  const changes = rows.flatMap((row) =>
    cols.flatMap(({ path, field }) =>
      writable(data, row, path, field) &&
      !cannotBeEmpty(field, path) &&
      !same(valueOf(data, row, path), null)
        ? [changeOf(data, row, path, null)]
        : [],
    ),
  );
  if (changes.length === 0) return;
  const commit = setCells(`Cleared ${cellsOf(changes.length)}`, changes);
  if (changes.length > 1) told(`${cellsOf(changes.length)} cleared`, commit);
}

/** The first `from` rows again and again over the rows after them. */
export function fillDown(rows: Row[], cols: Cell[], from: number): void {
  const data = crm();
  const changes = rows.slice(from).flatMap((row, index) =>
    cols.flatMap(({ path, field }) => {
      const source = rows[index % from];
      if (!source || !writable(data, row, path, field) || field.type === "step") return [];
      const value = valueOf(data, source, path);
      return path === "name" || same(valueOf(data, row, path), value)
        ? []
        : [changeOf(data, row, path, value)];
    }),
  );
  if (changes.length > 0)
    told(
      `${cellsOf(changes.length)} filled`,
      setCells(`Filled ${cellsOf(changes.length)}`, changes),
    );
}

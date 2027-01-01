import type { Column, EditField, Kind, RecordData } from "@/sync/records/types";

/** A task, a note and a file are each about companies, contacts and deals, in one field. */
const links = ["about"];

type Dated = RecordData & { title?: string | null; due?: string | null };
/** What the cell with the line of a task says: its title, and its day on a line of its own. */
export const textOfTask = ({ title, day }: { title: string; day?: string | undefined }) =>
  day ? `${title}\n${day}` : title;
export function readTask(text: string): { title: string; day?: string | undefined } {
  const [title = "", day] = text.split("\n");
  return { title, day: day || undefined };
}
/**
 * The title of a task and its day, which people change together in one line. As one cell they are
 * one save and one step back, and only what differs is sent.
 */
const line: Column = {
  ...{ label: "Task", by: "title", asks: "title", fields: ["title", "due"], needed: true },
  // As long as a title can be.
  is: { type: "text", longest: 400, lines: false },
  read: (record) => {
    const { title, due } = record as Dated;
    return textOfTask({ title: title ?? "", day: due ?? undefined });
  },
  edit(saw, want) {
    const { title, due } = saw as Dated;
    const next = readTask(want);
    const all: EditField[] = [
      { field: "title", saw: title ?? null, want: next.title || null },
      { field: "due", saw: due ?? null, want: next.day ?? null },
    ];
    return all.filter((one) => one.saw !== one.want);
  },
};

export const tasks: Kind = {
  name: "task",
  unnamed: "Task",
  columns: { line },
  links,
  isEntry: true,
  finishes: { at: "finished_at", by: "finished_by" },
  words: {
    due: { what: "due day" },
    // Whoever finishes it is the one who did that change.
    finished_at: {
      set: "finished {it}",
      cleared: "opened {it} again",
      along: { finished_by: null },
    },
  },
};
export const notes: Kind = { name: "note", unnamed: "Untitled note", links, isEntry: true };
export const files: Kind = { name: "file", links, isEntry: true };

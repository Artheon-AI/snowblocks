import { NotebookPen, SquareCheck } from "lucide-react";

import { later } from "@/components/later";
import type { OtherWindow, OtherWindows, PartOfRecord } from "@/features/native-blocks/crm/around";
import { kinds as ofCrm } from "@/features/native-blocks/crm/kinds";
import { TaskCount, TasksOfRecord } from "@/features/native-blocks/crm/tasks/tasks-of-record";
import { FileCount } from "@/features/native-blocks/files/file-count";
import { LostFiles } from "@/features/native-blocks/files/lost-files";
import { startNote } from "@/features/native-blocks/notes/fresh";
import { NoteCount } from "@/features/native-blocks/notes/note-count";
import type { NotesPageProps } from "@/features/native-blocks/notes/notes-page";
import { byLines } from "@/features/native-blocks/notes/together";
import { idsIn } from "@/features/native-blocks/notes/use-names";
import { byValue } from "@/sync/records/together";

/** What a note says is written by several people at once, so it is put together and not replaced. */
const writes = {
  title: byValue((title) => title.replace(/\s+/g, " ").trim()),
  text: { ...byLines, names: idsIn },
};
/** What all records can say, with what a block knows about writing in its own. */
export const kinds = ofCrm.map((kind) => (kind.name === "note" ? { ...kind, writes } : kind));

/** Every note, with one of them open. */
export const NotesPage = later<NotesPageProps>("notes", async () => {
  return (await import("@/features/native-blocks/notes/notes-page")).NotesPage;
});
/** With all that it takes to begin a note, so that nobody needs a connection for that later. */
const NewNote: OtherWindow = later("window", async () => {
  import("@/features/native-blocks/notes/note-writing").catch(() => {});
  NotesOfRecord.ready().catch(() => {});
  return (await import("@/features/native-blocks/notes/new-note")).NewNote;
});
/** The windows that add a record of another block. */
export const windows: OtherWindows = { note: NewNote };
type OfRecord = { id: string };
const NotesOfRecord = later<OfRecord>("notes", async () => {
  return (await import("@/features/native-blocks/notes/notes-of-record")).NotesOfRecord;
});
const FilesOfRecord = later<OfRecord>("files", async () => {
  return (await import("@/features/native-blocks/files/files-of-record")).FilesOfRecord;
});
export const partsOfRecord: PartOfRecord[] = [
  {
    ...{ name: "Notes", Count: NoteCount, Shows: NotesOfRecord },
    begins: { name: "Note", key: "c", icon: NotebookPen, kind: "note", begin: startNote },
  },
  {
    ...{ name: "Tasks", Count: TaskCount, Shows: TasksOfRecord, isInTrash: true },
    begins: { name: "Task", key: "t", icon: SquareCheck, line: "task" },
  },
  { name: "Files", Count: FileCount, Shows: FilesOfRecord, Everywhere: LostFiles },
];

import type { PartOfRecord } from "@/features/native-blocks/crm/around";
import { kinds as ofCrm } from "@/features/native-blocks/crm/kinds";
import { NoteCount, NotesOfRecord } from "@/features/native-blocks/notes/notes-of-record";
import { byLines } from "@/features/native-blocks/notes/together";
import { byValue } from "@/sync/records/together";

/** What a note says is written by several people at once, so it is put together and not replaced. */
const writes = { title: byValue((title) => title.trim()), text: byLines };
/** What all records can say, with what a block knows about writing in its own. */
export const kinds = ofCrm.map((kind) => (kind.name === "note" ? { ...kind, writes } : kind));

export const partsOfRecord: PartOfRecord[] = [
  { name: "Notes", Count: NoteCount, Shows: NotesOfRecord },
];

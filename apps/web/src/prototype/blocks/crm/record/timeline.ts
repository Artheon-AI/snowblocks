// PROTOTYPE ONLY. What happened on a record in one row of items, for the tab Activity and for the
// conversation in the middle of the page.
import { NOW } from "../dates";
import { around } from "../derive";
import type { Data, Email, Entry, Meeting, Note, Rec, Task } from "../model";
import { threadsOf } from "./who";

export type Item =
  | { kind: "email"; at: string; id: string; thread: Email[] }
  | { kind: "meeting"; at: string; id: string; meeting: Meeting }
  | { kind: "note"; at: string; id: string; note: Note }
  | { kind: "task"; at: string; id: string; task: Task }
  /** One change, or a run of small ones that count as one line. */
  | { kind: "change"; at: string; id: string; entries: Entry[] }
  /** What another block did: a reply, a booking. */
  | { kind: "block"; at: string; id: string; entry: Entry };
export type ItemKind = Item["kind"];

/** Everything until now, newest first. `threads` puts a conversation where its last email is. */
export function itemsOf(data: Data, rec: Rec, threads: boolean): Item[] {
  const near = around(data, rec.ref);
  const mails = threads ? threadsOf(near.emails) : near.emails.map((mail) => [mail]);
  return [
    ...mails.flatMap((thread): Item[] =>
      thread[0] ? [{ kind: "email", at: thread[0].at, id: thread[0].id, thread }] : [],
    ),
    ...near.meetings
      .filter((meeting) => meeting.start <= NOW)
      .map((meeting): Item => ({ kind: "meeting", at: meeting.start, id: meeting.id, meeting })),
    ...near.notes.map((note): Item => ({ kind: "note", at: note.created, id: note.id, note })),
    ...near.tasks.flatMap((task): Item[] =>
      task.done ? [{ kind: "task", at: task.done, id: `${task.id}-done`, task }] : [],
    ),
    ...near.history
      .filter((entry) => !entry.undoes)
      .map((entry): Item =>
        entry.what === "block"
          ? { kind: "block", at: entry.at, id: entry.id, entry }
          : { kind: "change", at: entry.at, id: entry.id, entries: [entry] },
      ),
  ].sort((a, b) => b.at.localeCompare(a.at));
}

/** Three or more changes in a row on one day become one line. */
export function folded(items: Item[]): Item[] {
  const result: Item[] = [];
  let run: Extract<Item, { kind: "change" }>[] = [];
  const end = () => {
    const [first] = run;
    // What an agent did for one request is one line as soon as there are two of it.
    const asked = first?.entries[0]?.who.run;
    const together =
      run.length >= 2 && !!asked && run.every((one) => one.entries[0]?.who.run === asked);
    if (first && (run.length >= 3 || together))
      result.push({ ...first, id: `run-${first.id}`, entries: run.flatMap((one) => one.entries) });
    else result.push(...run);
    run = [];
  };
  for (const item of items) {
    if (item.kind === "change" && (!run[0] || run[0].at.slice(0, 10) === item.at.slice(0, 10))) {
      run.push(item);
      continue;
    }
    end();
    if (item.kind === "change") run.push(item);
    else result.push(item);
  }
  end();
  return result;
}

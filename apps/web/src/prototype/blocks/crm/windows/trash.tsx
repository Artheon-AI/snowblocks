// PROTOTYPE ONLY. What was deleted in the last 30 days: records, lists, notes, tasks and files. It
// comes back as it was, with everything that hung on it. A record can be erased at once and
// everywhere, once its name was typed.
import { Check, FileText, List as ListIcon, NotebookPen } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { closeOverlay } from "../../../nav";
import { FormWindow, Question, TextField } from "../../../shared/form-window";
import { Button } from "../../../ui/button";
import { Input } from "../../../ui/input";
import { told } from "../actions";
import { daysSince } from "../dates";
import { RecordMark } from "../marks";
import {
  bringBack,
  eraseGone,
  eraseRecord,
  KIND_NAME,
  restoreRecords,
  useCrm,
  type Gone,
} from "../model";

const KEPT = 30;
const KINDS: Record<Gone["at"], { name: string; mark: ReactNode }> = {
  lists: { name: "List", mark: <ListIcon /> },
  notes: { name: "Note", mark: <NotebookPen /> },
  tasks: { name: "Task", mark: <Check /> },
  files: { name: "File", mark: <FileText /> },
};

type Item = {
  id: string;
  name: string;
  kind: string;
  mark: ReactNode;
  deleted: string;
  /** A record, whose name is typed before it is erased. */
  record: boolean;
  restore: () => string;
  erase: () => void;
};

export function TrashWindow() {
  const data = useCrm();
  const [erase, setErase] = useState<Item | null>(null);
  const [text, setText] = useState("");
  const records = Object.values(data.records).flatMap((rec): Item[] => {
    const { one } = KIND_NAME[rec.kind];
    return rec.deleted && !rec.merged
      ? [
          {
            id: rec.ref,
            name: rec.name,
            kind: `${one.charAt(0).toUpperCase()}${one.slice(1)}`,
            mark: <RecordMark rec={rec} size="md" />,
            deleted: rec.deleted,
            record: true,
            restore: () => restoreRecords([rec.ref]),
            erase: () => eraseRecord(rec.ref),
          },
        ]
      : [];
  });
  const others = Object.values(data.trash).map((gone): Item => {
    const { name, mark } = KINDS[gone.at];
    return {
      id: gone.id,
      name: gone.name,
      kind: name,
      mark: (
        <span
          aria-hidden
          className="grid size-7 shrink-0 place-items-center text-icon [&>svg]:size-4"
        >
          {mark}
        </span>
      ),
      deleted: gone.deleted,
      record: false,
      restore: () => bringBack(gone.id),
      erase: () => eraseGone(gone.id),
    };
  });
  const gone = [...records, ...others]
    .filter((item) => daysSince(item.deleted) <= KEPT)
    .sort((a, b) => b.deleted.localeCompare(a.deleted));
  const shown = gone.filter((item) => item.name.toLowerCase().includes(text.trim().toLowerCase()));
  return (
    <FormWindow title="Trash" close={closeOverlay}>
      {gone.length === 0 && <p className="text-text-2">Nothing is in the trash.</p>}
      {gone.length > 8 && (
        <Input
          aria-label="Find in the trash"
          placeholder="Find"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      )}
      {gone.length > 0 && (
        <ul className="flex max-h-[60dvh] flex-col divide-y divide-hair overflow-y-auto">
          {shown.slice(0, 200).map((item) => {
            const left = KEPT - daysSince(item.deleted);
            return (
              <li key={item.id} className="flex min-h-(--item-h) items-center gap-2.5 py-1.5">
                {item.mark}
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium">{item.name}</span>
                  <span className="truncate text-text-2">
                    {item.kind},{" "}
                    <span className={cn("tabular-nums", left <= 3 && "text-destructive")}>
                      {left === 1 ? "1 day left" : `${String(left)} days left`}
                    </span>
                  </span>
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="font-normal"
                  onClick={() => setErase(item)}
                >
                  Erase now
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => told(`${item.name} is back`, item.restore())}
                >
                  Restore
                </Button>
              </li>
            );
          })}
          {shown.length === 0 && <li className="py-3 text-text-2">Nothing found</li>}
        </ul>
      )}
      <Button type="button" className="self-end" onClick={closeOverlay}>
        Done
      </Button>
      {erase && <Erase item={erase} close={() => setErase(null)} />}
    </FormWindow>
  );
}

function Erase({ item, close }: { item: Item; close: () => void }) {
  const [typed, setTyped] = useState("");
  return (
    <Question
      title={`Erase ${item.name} now?`}
      text={
        item.kind === "Contact"
          ? "They go from everywhere: their emails, their history and what was written only about them. If they opted out, only their address is kept, so that nobody writes to them again. This cannot be undone."
          : item.record
            ? "It goes from everywhere, with its history and what was written only about it. This cannot be undone."
            : "This cannot be undone."
      }
      action="Erase now"
      destructive
      disabled={item.record && typed.trim().toLowerCase() !== item.name.toLowerCase()}
      over
      close={close}
      onConfirm={() => {
        item.erase();
        toast(`${item.name} is erased`);
        close();
      }}
    >
      {item.record && (
        <TextField
          label={`Type ${item.name} to confirm`}
          value={typed}
          onChange={setTyped}
          autoFocus
        />
      )}
    </Question>
  );
}

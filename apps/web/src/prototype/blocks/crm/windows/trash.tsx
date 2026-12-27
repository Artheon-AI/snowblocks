// PROTOTYPE ONLY. What was deleted in the last 30 days. It comes back as it was, with everything
// that hung on it, or goes for good once its name was typed.
import { useState } from "react";
import { toast } from "sonner";

import { closeOverlay } from "../../../nav";
import { FormWindow, Question, TextField } from "../../../shared/form-window";
import { Button } from "../../../ui/button";
import { Input } from "../../../ui/input";
import { told } from "../actions";
import { agoLabel, daysSince } from "../dates";
import { around } from "../derive";
import { RecordMark } from "../marks";
import { eraseRecord, KIND_NAME, restoreRecords, useCrm, type Data, type Rec } from "../model";

const KEPT = 30;

export function TrashWindow() {
  const data = useCrm();
  const [erase, setErase] = useState<Rec | null>(null);
  const [text, setText] = useState("");
  const gone = Object.values(data.records)
    .filter((rec) => rec.deleted && !rec.merged && daysSince(rec.deleted) <= KEPT)
    .sort((a, b) => (b.deleted ?? "").localeCompare(a.deleted ?? ""));
  const shown = gone.filter((rec) => rec.name.toLowerCase().includes(text.trim().toLowerCase()));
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
          {shown.slice(0, 200).map((rec) => {
            const left = KEPT - daysSince(rec.deleted ?? "");
            return (
              <li key={rec.ref} className="flex min-h-(--item-h) items-center gap-2.5 py-1.5">
                <RecordMark rec={rec} size="md" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium">{rec.name}</span>
                  <span className="truncate text-text-2">
                    {KIND_NAME[rec.kind].one.charAt(0).toUpperCase()}
                    {KIND_NAME[rec.kind].one.slice(1)}, deleted{" "}
                    {agoLabel(rec.deleted ?? "").toLowerCase()}
                  </span>
                </span>
                <span
                  className={`shrink-0 tabular-nums ${left <= 3 ? "text-destructive" : "text-text-2"} max-sm:hidden`}
                >
                  {left === 1 ? "1 day left" : `${String(left)} days left`}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="font-normal"
                  onClick={() => setErase(rec)}
                >
                  Erase
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => told(`${rec.name} is back`, restoreRecords([rec.ref]))}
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
      {erase && <Erase data={data} rec={erase} close={() => setErase(null)} />}
    </FormWindow>
  );
}

function Erase({ data, rec, close }: { data: Data; rec: Rec; close: () => void }) {
  const [typed, setTyped] = useState("");
  const { notes, tasks, files } = around(data, rec.ref);
  // Only what hangs on nothing else goes too.
  const alone = (items: { about: string[] }[]) =>
    items.filter((item) => item.about.length === 1 && item.about[0] === rec.ref).length;
  const parts = [
    [alone(notes), "note", "notes"],
    [alone(tasks), "task", "tasks"],
    [alone(files), "file", "files"],
  ] as const;
  const said = parts
    .filter(([count]) => count > 0)
    .map(([count, one, many]) => `${String(count)} ${count === 1 ? one : many}`);
  return (
    <Question
      title={`Erase ${rec.name} for good?`}
      text={`${said.length > 0 ? `${said.join(", ")} and the history go` : "The history goes"} with it. Nobody can bring it back, and there is no undo.`}
      action="Erase for good"
      destructive
      disabled={typed.trim().toLowerCase() !== rec.name.toLowerCase()}
      over
      close={close}
      onConfirm={() => {
        eraseRecord(rec.ref);
        toast(`${rec.name} is erased`);
        close();
      }}
    >
      <TextField label={`Type ${rec.name} to go on`} value={typed} onChange={setTyped} autoFocus />
    </Question>
  );
}

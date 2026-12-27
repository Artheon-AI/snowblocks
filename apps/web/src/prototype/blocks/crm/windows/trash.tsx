// PROTOTYPE ONLY. What was deleted in the last 30 days.
import { useState } from "react";

import { closeOverlay } from "../../../nav";
import { FormWindow, Question } from "../../../shared/form-window";
import { Button } from "../../../ui/button";
import { told } from "../actions";
import { agoLabel, daysSince } from "../dates";
import { RecordMark } from "../marks";
import { eraseRecord, restoreRecords, useCrm, type Rec } from "../model";

export function TrashWindow() {
  const data = useCrm();
  const [erase, setErase] = useState<Rec | null>(null);
  const gone = Object.values(data.records)
    .filter((rec) => rec.deleted && !rec.merged)
    .sort((a, b) => (b.deleted ?? "").localeCompare(a.deleted ?? ""));
  return (
    <FormWindow title="Trash" close={closeOverlay}>
      {gone.length === 0 && <p className="text-text-2">Nothing is in the trash.</p>}
      <ul className="flex max-h-[60dvh] flex-col overflow-y-auto">
        {gone.map((rec) => (
          <li
            key={rec.ref}
            className="flex min-h-(--item-h) items-center gap-2.5 border-b border-hair py-1.5 last:border-b-0"
          >
            <RecordMark rec={rec} size="md" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-medium">{rec.name}</span>
              <span className="truncate text-text-2">
                Deleted {agoLabel(rec.deleted ?? "").toLowerCase()},{" "}
                {30 - daysSince(rec.deleted ?? "")} days left
              </span>
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-text-2"
              onClick={() => setErase(rec)}
            >
              Erase now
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
        ))}
      </ul>
      <Button type="button" className="self-end" onClick={closeOverlay}>
        Done
      </Button>
      {erase && (
        <Question
          title={`Erase ${erase.name} for good?`}
          text="Its notes, tasks and history go with it. This cannot be undone."
          action="Erase"
          destructive
          over
          close={() => setErase(null)}
          onConfirm={() => {
            eraseRecord(erase.ref);
            setErase(null);
          }}
        />
      )}
    </FormWindow>
  );
}

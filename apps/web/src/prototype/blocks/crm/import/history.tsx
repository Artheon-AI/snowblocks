// PROTOTYPE ONLY. Every file that was brought in, what came of it, and the way to take it back.
import { FileSpreadsheet } from "lucide-react";
import { useState } from "react";

import { closeOverlay } from "../../../nav";
import { FormWindow, Question } from "../../../shared/form-window";
import { Button } from "../../../ui/button";
import { openWindow } from "../actions";
import { agoLabel } from "../dates";
import { KIND_NAME, undoImport, useCrm, type ImportRun } from "../model";
import { showImported } from ".";

/** "24 contacts, 3 updated, 1 not imported" */
function said(run: ImportRun): string {
  const { one, many } = KIND_NAME[run.kind ?? "company"];
  return [
    `${String(run.made)} new ${run.made === 1 ? one : many}`,
    run.updated > 0 && `${String(run.updated)} updated`,
    run.failed?.length && `${String(run.failed.length)} not imported`,
  ]
    .filter(Boolean)
    .join(", ");
}

export function ImportsWindow() {
  const data = useCrm();
  const [asking, setAsking] = useState<ImportRun | null>(null);
  const runs = Object.values(data.imports).sort((a, b) => b.at.localeCompare(a.at));
  return (
    <FormWindow title="Past imports" close={closeOverlay}>
      {runs.length === 0 && <p className="text-text-2">No file was imported yet.</p>}
      {runs.length > 0 && (
        <ul className="flex max-h-[60dvh] flex-col divide-y divide-hair overflow-y-auto">
          {runs.map((run) => (
            <li key={run.id} className="flex items-center gap-3 py-(--space-2)">
              <FileSpreadsheet className="size-4 shrink-0 text-icon" aria-hidden />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium">{run.file}</span>
                <span className="truncate text-text-2">
                  {run.undone ? "Undone" : said(run)}, {agoLabel(run.at).toLowerCase()}
                </span>
              </span>
              {!run.undone && (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="font-normal"
                    onClick={() => showImported(run.kind ?? "company", run.file, run.list)}
                  >
                    Show
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => setAsking(run)}>
                    Undo
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => openWindow("import")}>
          Import a file
        </Button>
        <Button type="button" onClick={closeOverlay}>
          Done
        </Button>
      </div>
      {asking && (
        <Question
          over
          title={`Undo the import of ${asking.file}?`}
          text={`${asking.made === 1 ? "1 new record goes" : `${String(asking.made)} new records go`} to the trash${asking.updated > 0 ? `, and ${String(asking.updated)} get their old values back` : ""}. Anything changed since then stays.`}
          action="Undo import"
          destructive
          close={() => setAsking(null)}
          onConfirm={() => {
            undoImport(asking.id);
            setAsking(null);
          }}
        />
      )}
    </FormWindow>
  );
}

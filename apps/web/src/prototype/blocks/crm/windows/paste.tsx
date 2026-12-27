// PROTOTYPE ONLY. Many records from pasted lines, read while somebody looks. Rows of a spreadsheet
// with headings go on to the import, which asks what each column is.
import { useMemo, useState } from "react";

import { cn } from "@/lib/utils";

import { closeOverlay } from "../../../nav";
import { FormWindow } from "../../../shared/form-window";
import { Button } from "../../../ui/button";
import { Textarea } from "../../../ui/textarea";
import { openWindow, told, type Ask } from "../actions";
import { SamePick, toggled } from "../import/same";
import { guess, readSheet } from "../import/read";
import { planLines, readLines } from "../lines";
import { createMany, KIND_NAME, useCrm, type Kind } from "../model";
import { price } from "../schema";

const EXAMPLE: Record<Kind, string> = {
  company: "Fjellpost\nmarrowby.example\nOsterlund Pack, osterlund.example",
  person:
    "Jana Holm, jana@fjellpost.example\nTom Reyes <tom@marrowby.example>\nAda Brandt, Osterlund Pack",
  deal: "Second warehouse, Fjellpost, 14500\nTraining days, Marrowby, 3200",
};

export function PasteWindow({ ask }: { ask: Ask }) {
  const data = useCrm();
  const kind = ask.kind ?? "company";
  const list = ask.list ? data.lists[ask.list] : undefined;
  const { one, many } = KIND_NAME[kind];
  const [text, setText] = useState(ask.text ?? "");
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const lines = useMemo(
    () =>
      readLines(data, kind, text).map((line) =>
        line.maybe && chosen.has(line.name) ? { ...line, there: line.maybe } : line,
      ),
    [data, kind, text, chosen],
  );
  const plan = useMemo(() => planLines(data, kind, lines), [data, kind, lines]);
  const columns = useMemo(() => {
    const sheet = readSheet(text);
    return sheet.rows.length > 0 ? guess(data, kind, sheet.head).filter(Boolean).length : 0;
  }, [data, kind, text]);
  const fresh = plan.records.length - plan.companies;
  const has = new Set(list?.entries.map((entry) => entry.ref));
  const joining = list ? plan.refs.filter((ref) => !has.has(ref)).length : 0;
  const total = list ? joining : fresh;
  const counted = (count: number, single = one, several = many) =>
    `${count.toLocaleString("en-GB")} ${count === 1 ? single : several}`;
  return (
    <FormWindow
      title={list ? `Paste into ${list.name}` : `Paste ${many}`}
      submit={total > 0 ? `Add ${counted(total)}` : `Add ${many}`}
      close={closeOverlay}
      onSubmit={() => {
        if (total === 0) return;
        const { commit } = createMany(`Added ${counted(total)}`, plan.records, {
          ...(list
            ? {
                lists: {
                  [list.id]: plan.refs.filter((ref) => !has.has(ref)).map((ref) => ({ ref })),
                },
              }
            : {}),
        });
        closeOverlay();
        told(
          list ? `${counted(total)} added to ${list.name}` : `${counted(total)} added`,
          commit,
          plan.companies > 0
            ? `With ${counted(plan.companies, "new company", "new companies")}`
            : undefined,
        );
      }}
    >
      <Textarea
        autoFocus
        aria-label={`${many} to add, one a line`}
        placeholder={EXAMPLE[kind]}
        value={text}
        onChange={(event) => setText(event.target.value)}
        className="max-h-48 min-h-28"
      />
      {columns > 1 && (
        <div className="flex items-center justify-between gap-3 rounded-lg bg-(--wash) py-1.5 pr-1.5 pl-3">
          <span>The first row has headings</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => openWindow("import", { ...ask, kind, text })}
          >
            Match the columns
          </Button>
        </div>
      )}
      {lines.length > 0 && (
        <ul
          aria-label="What is read from it"
          className="max-h-64 divide-y divide-hair overflow-y-auto rounded-lg border border-hair"
        >
          {lines.slice(0, 200).map((line, index) => {
            const listed = line.there !== undefined && has.has(line.there.ref);
            const quiet = line.not !== undefined || (list ? listed : line.there !== undefined);
            return (
              <li
                // Two lines can say the same.
                // oxlint-disable-next-line react/no-array-index-key
                key={index}
                className={cn(
                  "flex items-center gap-3 px-3 py-(--space-1-5)",
                  quiet && "text-text-3",
                )}
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className={cn("truncate", !quiet && "font-medium")}>{line.name}</span>
                  <span className={cn("truncate text-xs", !quiet && "text-text-2")}>
                    {[
                      kind === "deal" && line.values.value ? price(line.values.value) : line.detail,
                      line.maybe ? `Same name as ${line.maybe.name}` : line.company,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                </span>
                {line.maybe && !line.not ? (
                  <SamePick
                    name={line.name}
                    same={line.there !== undefined}
                    onChange={(same) => setChosen(toggled(chosen, line.name, same))}
                  />
                ) : (
                  <span className="shrink-0 text-xs text-text-2">
                    {line.not
                      ? line.not
                      : listed
                        ? "In the list already"
                        : line.there
                          ? list
                            ? "Known"
                            : "Already here"
                          : "New"}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </FormWindow>
  );
}

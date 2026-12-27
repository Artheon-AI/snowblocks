// PROTOTYPE ONLY. Bringing in a file or pasted lines: choose it, match its columns, see what
// would happen, and only then do it. The whole import is one change, so one undo.
import { FileSpreadsheet, Upload } from "lucide-react";
import { useMemo, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { closeOverlay } from "../../../nav";
import { Button } from "../../../ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "../../../ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../../ui/select";
import { Switch } from "../../../ui/switch";
import { Textarea } from "../../../ui/textarea";
import { told, type Ask } from "../actions";
import { createMany, KIND_NAME, useCrm, type Kind } from "../model";
import { guess, importable, planOf, readSheet, type Sheet } from "./read";
import { SAMPLE } from "./sample";

const LEAVE = "leave";

export function ImportWindow({ ask }: { ask: Ask }) {
  const data = useCrm();
  const kind: Kind = ask.kind ?? "company";
  const { one, many } = KIND_NAME[kind];
  const [file, setFile] = useState("");
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [columns, setColumns] = useState<(string | null)[]>([]);
  const [overwrite, setOverwrite] = useState(false);
  const [text, setText] = useState("");
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const fields = importable(data, kind);
  const plan = useMemo(
    () => sheet && planOf(data, kind, sheet, columns, overwrite),
    [data, kind, sheet, columns, overwrite],
  );

  const take = (name: string, said: string) => {
    const read = readSheet(said);
    setFile(name);
    setSheet(read);
    setColumns(guess(data, kind, read.head));
  };
  const open = (chosen: File | undefined) => {
    if (chosen) void chosen.text().then((said) => take(chosen.name, said));
  };
  const items = [
    { value: LEAVE, label: "Leave out" },
    ...fields.map((field) => ({
      value: field.id,
      label: field.id === "name" ? "Name" : field.name,
    })),
  ];
  const count = (number: number) => `${String(number)} ${number === 1 ? one : many}`;
  return (
    <Dialog open onOpenChange={(next) => !next && closeOverlay()}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-2xl"
      >
        <DialogHeader>
          <DialogTitle>{sheet ? `Import ${file}` : `Import ${many}`}</DialogTitle>
        </DialogHeader>
        {!sheet || !plan ? (
          <div className="flex flex-col gap-(--space-3)">
            <div
              onDragOver={(event) => {
                event.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={(event) => {
                event.preventDefault();
                setOver(false);
                open(event.dataTransfer.files[0]);
              }}
              className={cn(
                "flex flex-col items-center gap-(--space-3) rounded-lg bg-(--wash) px-4 py-(--space-7) text-center",
                over && "outline-2 outline-hair-3 outline-dashed",
              )}
            >
              <FileSpreadsheet className="size-5 text-icon" aria-hidden />
              <p className="text-text-2">Drop a CSV file here</p>
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => input.current?.click()}>
                  <Upload data-icon="inline-start" />
                  Choose a file
                </Button>
                <Button
                  variant="ghost"
                  className="font-normal"
                  onClick={() => take(`${many}.csv`, SAMPLE[kind])}
                >
                  Try an example
                </Button>
              </div>
              <input
                ref={input}
                type="file"
                accept=".csv,.tsv,.txt"
                hidden
                onChange={(event) => open(event.target.files?.[0])}
              />
            </div>
            <Textarea
              aria-label="Paste rows"
              placeholder={
                kind === "person"
                  ? "Or paste rows, names or email addresses"
                  : "Or paste rows from a spreadsheet"
              }
              value={text}
              onChange={(event) => setText(event.target.value)}
              className="min-h-24"
            />
          </div>
        ) : (
          <div className="flex min-h-0 flex-col gap-(--space-4) overflow-y-auto">
            <table className="w-full table-fixed text-left">
              <thead className="text-text-2">
                <tr className="h-(--th-h) border-b border-hair">
                  <th className="w-1/3 font-normal">Column</th>
                  <th className="font-normal">First row</th>
                  <th className="w-44 font-normal">Goes to</th>
                </tr>
              </thead>
              <tbody>
                {sheet.head.map((name, index) => (
                  // oxlint-disable-next-line react/no-array-index-key
                  <tr
                    key={`${name}-${String(index)}`}
                    className="h-(--line-h) border-b border-hair"
                  >
                    <td className="truncate pr-3 font-medium">{name}</td>
                    <td className="truncate pr-3 text-text-2">{sheet.rows[0]?.[index]}</td>
                    <td>
                      <Select
                        items={items}
                        value={columns[index] ?? LEAVE}
                        onValueChange={(next) =>
                          setColumns(
                            columns.map((now, at) =>
                              at === index
                                ? next === LEAVE
                                  ? null
                                  : String(next)
                                : now === next
                                  ? null
                                  : now,
                            ),
                          )
                        }
                      >
                        <SelectTrigger
                          size="sm"
                          className={cn("w-full", !columns[index] && "text-text-3")}
                          aria-label={`Field for ${name}`}
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {items.map((item) => (
                            <SelectItem key={item.value} value={item.value}>
                              {item.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <label className="flex items-center justify-between gap-4">
              <span>Overwrite values that are filled in already</span>
              <Switch checked={overwrite} onCheckedChange={setOverwrite} />
            </label>
            <dl className="grid grid-cols-4 gap-px overflow-hidden rounded-lg border border-hair bg-(--line) bg-clip-padding max-sm:grid-cols-2">
              {(
                [
                  ["New", plan.made.length, plan.made.map((rec) => rec.name)],
                  ["Updated", plan.changed.length, plan.changed.map((rec) => rec.name)],
                  ["Left as they are", plan.same.length, plan.same],
                  [
                    "Cannot be read",
                    plan.failed.length,
                    plan.failed.map((bad) => `Row ${String(bad.row)}: ${bad.text}`),
                  ],
                ] as const
              ).map(([name, number, names]) => (
                <div
                  key={name}
                  title={names.slice(0, 12).join("\n")}
                  className="flex min-w-0 flex-col bg-popover px-(--space-3) py-(--space-2-5)"
                >
                  <dt className="truncate text-text-2">{name}</dt>
                  <dd className="text-lg font-semibold tabular-nums">{number}</dd>
                  <dd className="truncate text-xs text-text-3">{names[0] ?? ""}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => (sheet ? setSheet(null) : closeOverlay())}>
            {sheet ? "Back" : "Cancel"}
          </Button>
          {plan ? (
            <Button
              disabled={plan.made.length + plan.changed.length === 0}
              onClick={() => {
                const { commit } = createMany(`Imported ${file}`, plan.made, {
                  who: { type: "import", name: file },
                  run: { file },
                  changes: plan.changed,
                });
                closeOverlay();
                told(
                  `${count(plan.made.length)} added`,
                  commit,
                  plan.changed.length ? `${String(plan.changed.length)} updated` : undefined,
                );
              }}
            >
              Import {plan.made.length + plan.changed.length}
            </Button>
          ) : (
            <Button disabled={!text.trim()} onClick={() => take("Pasted rows", text)}>
              Continue
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

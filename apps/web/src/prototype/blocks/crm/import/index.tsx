// PROTOTYPE ONLY. Bringing in a file in three steps: choose it, say what its columns are, and look
// at what would happen. Only then is it done. The whole import is one change, so one undo.
import { Check, FileSpreadsheet, FileUp, Undo2 } from "lucide-react";
import { useMemo, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { closeOverlay, go } from "../../../nav";
import { Button } from "../../../ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "../../../ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../../ui/dropdown-menu";
import { Progress } from "../../../ui/progress";
import { openWindow, type Ask } from "../actions";
import { pairsIn } from "../duplicates";
import { FormField } from "../form";
import {
  createMany,
  crm,
  KIND_NAME,
  recordIn,
  undoImport,
  useCrm,
  type Field,
  type Kind,
} from "../model";
import { viewsOf } from "../schema";
import { Segments } from "../segments";
import { openViewWith } from "../view-state";
import {
  failedSheet,
  fieldFor,
  FIRST,
  guess,
  kindFor,
  LAST,
  planOf,
  programOf,
  readSheet,
  type Mode,
  type Plan,
  type Sheet,
} from "./read";
import { SamePick, toggled } from "./same";
import { SAMPLES } from "./sample";
import { Target } from "./target";

const count = (kind: Kind, many: number) =>
  `${many.toLocaleString("en-GB")} ${many === 1 ? KIND_NAME[kind].one : KIND_NAME[kind].many}`;

type Step = "file" | "columns" | "check" | "running" | "done";
const STEPS: { id: Step; name: string }[] = [
  { id: "file", name: "File" },
  { id: "columns", name: "Columns" },
  { id: "check", name: "Check" },
];

/** Leave a page at the records an import brought. */
export function showImported(kind: Kind, file: string, listId?: string): void {
  const page = listId ? `list-${listId}` : KIND_NAME[kind].page;
  const view = viewsOf(crm(), page).find((one) => one.layout === "table");
  closeOverlay();
  go(`b/crm/${page}`);
  if (view)
    openViewWith(view, {
      filters: [{ id: "imported", field: "by", op: "has", value: file }],
      match: "all",
    });
}

export function ImportWindow({ ask }: { ask: Ask }) {
  const data = useCrm();
  const list = ask.list ? data.lists[ask.list] : undefined;
  const [kind, setKind] = useState<Kind>(list?.of ?? ask.kind ?? "company");
  // Rows that were pasted elsewhere start at their columns.
  const [sheet, setSheet] = useState<Sheet | null>(() => (ask.text ? readSheet(ask.text) : null));
  const [step, setStep] = useState<Step>(sheet ? "columns" : "file");
  const [file, setFile] = useState(sheet ? "Pasted rows" : "");
  const [columns, setColumns] = useState<(string | null)[]>(() =>
    sheet ? guess(data, kind, sheet.head, list?.id) : [],
  );
  const [fresh, setFresh] = useState<Field[]>([]);
  const [mode, setMode] = useState<Mode>("fill");
  const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set());
  const [into, setInto] = useState<string | null>(list?.id ?? null);
  const [done, setDone] = useState(0);
  const listId = list?.id ?? into ?? undefined;
  const over = step === "done";
  const plan = useMemo(
    // What it did is in the result. The plan would only find what the import made itself.
    () => (sheet && !over ? planOf(data, kind, sheet, columns, mode, listId, fresh, chosen) : null),
    [over, data, kind, sheet, columns, mode, listId, fresh, chosen],
  );
  const [result, setResult] = useState<{ plan: Plan; id: string; twins: number } | null>(null);

  const take = (name: string, said: string, of?: Kind) => {
    const read = readSheet(said);
    const next = list?.of ?? of ?? kindFor(read.head, kind);
    setFile(name);
    setSheet(read);
    setKind(next);
    setFresh([]);
    setChosen(new Set());
    setColumns(guess(data, next, read.head, list?.id));
    setStep("columns");
  };
  const finish = (made: Plan) => {
    const before = pairsIn(crm()).length;
    createMany(`Imported ${file}`, made.records, {
      who: { type: "import", name: file },
      run: {
        file,
        kind,
        list: listId,
        skipped: made.left.length,
        failed: made.failed.map(({ row, text }) => ({ row, text })),
      },
      changes: made.changed,
      before: (change) => {
        const { all } = change.all("config");
        change.set("config", "all", { ...all, fields: made.data.config.all.fields });
        const own = listId ? change.all("lists")[listId] : undefined;
        const grown = listId ? made.data.lists[listId] : undefined;
        if (own && grown) change.set("lists", own.id, { ...own, fields: grown.fields });
      },
      ...(listId ? { lists: { [listId]: made.entries } } : {}),
    });
    const id = Object.values(crm().imports).at(-1)?.id ?? "";
    setResult({ plan: made, id, twins: Math.max(0, pairsIn(crm()).length - before) });
    setStep("done");
  };
  const run = () => {
    if (!plan) return;
    setStep("running");
    const advance = (at: number) => {
      setDone(at);
      setTimeout(() => (at < 100 ? advance(Math.min(100, at + 23)) : finish(plan)), 180);
    };
    advance(8);
  };

  const named = columns.some((path) => path === "name" || path === FIRST || path === LAST);
  const known = named || columns.includes(kind === "person" ? "email" : "domain");
  const coming = plan ? plan.made.length + plan.changed.length : 0;
  const joining = listId && plan ? plan.entries.length : 0;
  const title =
    step === "file"
      ? list
        ? `Import into ${list.name}`
        : "Import a file"
      : step === "done"
        ? "It is in"
        : file;
  return (
    <Dialog
      open
      // A press outside does not stop an import half way.
      onOpenChange={(open) => !open && step !== "running" && closeOverlay()}
    >
      <DialogContent
        showCloseButton={false}
        className={cn(
          "flex max-h-[calc(100dvh-1rem)] max-w-[calc(100%-1rem)] flex-col overflow-hidden",
          step === "columns" || step === "check" ? "sm:max-w-2xl" : "sm:max-w-md",
        )}
      >
        <DialogHeader>
          <div className="flex min-w-0 items-center justify-between gap-4">
            <DialogTitle className="truncate">{title}</DialogTitle>
            {(step === "columns" || step === "check") && (
              <ol aria-label="Steps" className="flex shrink-0 items-center gap-1 text-text-2">
                {STEPS.map((one, index) => {
                  const now = STEPS.findIndex((other) => other.id === step);
                  return (
                    <li key={one.id} className="flex items-center gap-1">
                      {index > 0 && <span aria-hidden>›</span>}
                      <button
                        type="button"
                        disabled={index >= now}
                        aria-current={index === now ? "step" : undefined}
                        onClick={() => setStep(one.id)}
                        className="rounded-sm px-1 outline-none enabled:hover:text-foreground enabled:hover:underline focus-visible:ring-2 focus-visible:ring-ring aria-[current=step]:font-medium aria-[current=step]:text-foreground"
                      >
                        {one.name}
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </DialogHeader>
        {step === "file" && (
          <Choose
            ask={{ ...ask, kind }}
            take={take}
            samples={SAMPLES.filter((one) => !list || one.kind === list.of)}
          />
        )}
        {step === "columns" && sheet && (
          <Columns
            {...{ data, kind, sheet, columns, fresh }}
            listId={list?.id}
            program={programOf(sheet.head)}
            fixed={list !== undefined}
            onKind={(next) => {
              setKind(next);
              setFresh([]);
              setChosen(new Set());
              setColumns(guess(data, next, sheet.head));
            }}
            onColumns={setColumns}
            onFresh={setFresh}
          />
        )}
        {step === "check" && plan && (
          <Look
            {...{ kind, plan, mode, into, chosen }}
            onChosen={setChosen}
            onMode={setMode}
            onInto={list ? undefined : setInto}
            sheet={sheet}
          />
        )}
        {step === "running" && plan && (
          <div className="flex flex-col gap-(--space-3) py-(--space-4)">
            <Progress value={done} aria-label="Importing" />
            <p role="status" className="text-text-2 tabular-nums">
              {Math.round((plan.made.length + plan.changed.length) * (done / 100))} of{" "}
              {count(kind, coming)}
            </p>
          </div>
        )}
        {step === "done" && result && <Result {...{ kind, result, sheet, file }} listId={listId} />}
        {step !== "running" && step !== "done" && (
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() =>
                step === "file" ? closeOverlay() : setStep(step === "check" ? "columns" : "file")
              }
            >
              {step === "file" ? "Cancel" : "Back"}
            </Button>
            {step === "columns" && (
              <Button
                disabled={!known}
                title={known ? undefined : "One column has to be the name"}
                onClick={() => setStep("check")}
              >
                Continue
              </Button>
            )}
            {step === "check" && (
              <Button disabled={coming + joining === 0} onClick={run}>
                Import {count(kind, Math.max(coming, joining))}
              </Button>
            )}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- the file

function Choose({
  ask,
  take,
  samples,
}: {
  ask: Ask;
  take: (name: string, text: string, kind?: Kind) => void;
  samples: typeof SAMPLES;
}) {
  const [over, setOver] = useState(false);
  const [wrong, setWrong] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const open = (chosen: File | undefined) => {
    if (!chosen) return;
    if (!/\.(csv|tsv|txt)$/i.test(chosen.name)) {
      setWrong("Save it as a CSV file first.");
      return;
    }
    void chosen
      .text()
      .then((said) =>
        readSheet(said).rows.length === 0
          ? setWrong(`${chosen.name} has no rows.`)
          : take(chosen.name, said),
      );
  };
  return (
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
          "flex flex-col items-center gap-(--space-3) rounded-xl bg-(--wash) px-4 py-(--space-8) text-center",
          over && "bg-(--wash-press) outline-2 outline-ring outline-dashed",
        )}
      >
        <FileSpreadsheet className="size-6 text-icon" aria-hidden />
        <p className="text-text-2">Drop a CSV file here</p>
        <Button onClick={() => input.current?.click()}>
          <FileUp data-icon="inline-start" />
          Choose a file
        </Button>
        {wrong && (
          <p role="alert" className="text-destructive">
            {wrong}
          </p>
        )}
        <input
          ref={input}
          type="file"
          accept=".csv,.tsv,.txt"
          aria-label="A CSV file"
          hidden
          onChange={(event) => open(event.target.files?.[0])}
        />
      </div>
      <div className="flex flex-wrap items-center justify-center gap-1">
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button variant="ghost" size="sm" className="font-normal" />}
          >
            Try an example
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-60" align="center">
            <DropdownMenuGroup>
              {samples.map((one) => (
                <DropdownMenuItem key={one.file} onClick={() => take(one.file, one.text, one.kind)}>
                  {one.name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          variant="ghost"
          size="sm"
          className="font-normal"
          onClick={() => openWindow("paste", ask)}
        >
          Paste rows
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="font-normal"
          onClick={() => openWindow("imports")}
        >
          Past imports
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- the columns

function Columns({
  data,
  kind,
  listId,
  sheet,
  columns,
  fresh,
  program,
  fixed,
  onKind,
  onColumns,
  onFresh,
}: {
  data: ReturnType<typeof crm>;
  kind: Kind;
  listId?: string | undefined;
  sheet: Sheet;
  columns: (string | null)[];
  fresh: Field[];
  program: string | undefined;
  fixed: boolean;
  onKind: (kind: Kind) => void;
  onColumns: (columns: (string | null)[]) => void;
  onFresh: (fields: Field[]) => void;
}) {
  const set = (index: number, path: string | null) =>
    onColumns(columns.map((now, at) => (at === index ? path : now === path ? null : now)));
  const left = columns.filter((path) => path === null).length;
  return (
    <div className="flex min-h-0 flex-col gap-(--space-4)">
      {!fixed && (
        <Segments
          legend={program ? `From ${program}. Each row is a` : "Each row is a"}
          value={kind}
          onChange={onKind}
          options={[
            { id: "company", name: "Company" },
            { id: "person", name: "Contact" },
            { id: "deal", name: "Deal" },
          ]}
        />
      )}
      <div className="-mx-1 min-h-0 overflow-y-auto px-1">
        <div role="table" aria-label="Columns of the file">
          <div
            role="row"
            className="sticky top-0 z-10 grid h-(--th-h) grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] items-center gap-3 border-b border-hair bg-popover text-xs text-text-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_15rem]"
          >
            <span role="columnheader">In the file</span>
            <span role="columnheader" className="max-sm:hidden">
              It says
            </span>
            <span role="columnheader">Goes to</span>
          </div>
          {sheet.head.map((name, index) => {
            const examples = [
              ...new Set(sheet.rows.map((row) => row[index] ?? "").filter(Boolean)),
            ].slice(0, 3);
            const path = columns[index] ?? null;
            return (
              <div
                role="row"
                key={`${name}-${String(index)}`}
                className="grid min-h-(--line-h) grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] items-center gap-3 border-b border-hair py-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_15rem]"
              >
                <span role="cell" className="flex min-w-0 flex-col">
                  <span className="truncate font-medium">{name}</span>
                  <span className="truncate text-xs text-text-2 sm:hidden">{examples[0]}</span>
                </span>
                <span role="cell" className="truncate text-text-2 max-sm:hidden">
                  {examples.join(", ") || "Nothing"}
                </span>
                <span role="cell" className="min-w-0">
                  <Target
                    data={data}
                    kind={kind}
                    listId={listId}
                    column={name}
                    path={path}
                    taken={columns.filter((one): one is string => one !== null && one !== path)}
                    fresh={fresh.find((field) => field.id === path)}
                    onPick={(next) => set(index, next)}
                    onNew={() => {
                      const made = fieldFor(
                        name,
                        sheet.rows.map((row) => row[index] ?? ""),
                      );
                      onFresh([...fresh, made]);
                      set(index, made.id);
                    }}
                  />
                </span>
              </div>
            );
          })}
        </div>
      </div>
      {left > 0 && (
        <p className="text-text-2">
          {left === 1 ? "One column is left out." : `${String(left)} columns are left out.`}
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- what would happen

const MODES: { id: Mode; name: string }[] = [
  { id: "fill", name: "Fill what is empty" },
  { id: "overwrite", name: "Use the file’s values" },
  { id: "leave", name: "Change nothing" },
];

function Look({
  kind,
  plan,
  mode,
  into,
  chosen,
  onChosen,
  onMode,
  onInto,
  sheet,
}: {
  kind: Kind;
  plan: Plan;
  mode: Mode;
  into: string | null;
  chosen: ReadonlySet<number>;
  onChosen: (rows: ReadonlySet<number>) => void;
  onMode: (mode: Mode) => void;
  onInto: ((list: string | null) => void) | undefined;
  sheet: Sheet | null;
}) {
  const data = useCrm();
  const groups = [
    { id: "made", name: "New", rows: plan.made },
    { id: "changed", name: "Updated", rows: plan.changed },
    { id: "left", name: "Left as they are", rows: plan.left },
    {
      id: "failed",
      name: "Failed",
      rows: plan.failed.map((bad) => ({ name: `Row ${String(bad.row)}`, note: bad.text })),
    },
  ];
  const [tab, setTab] = useState(() => groups.find((one) => one.rows.length > 0)?.id ?? "made");
  const shown = groups.find((one) => one.id === tab) ?? groups[0];
  const there = plan.changed.length + plan.left.length > 0 || mode !== "fill";
  const lists = Object.values(data.lists).filter((list) => list.of === kind);
  const notes: ReactNode[] = [
    plan.companies.length > 0 &&
      `This also adds ${plan.companies.length === 1 ? "a company" : `${String(plan.companies.length)} companies`}: ${plan.companies.slice(0, 4).join(", ")}${plan.companies.length > 4 ? " and others" : ""}.`,
    ...plan.added.map(
      (one) =>
        `${one.field} gets ${one.names.length === 1 ? "a new choice" : "new choices"}: ${one.names.slice(0, 5).join(", ")}.`,
    ),
    ...plan.lost
      .slice(0, 4)
      .map(
        (one) =>
          `“${one.text}” does not fit ${one.field}, which stays empty${one.count > 1 ? ` in ${String(one.count)} rows` : ""}.`,
      ),
  ].filter(Boolean);
  return (
    <div className="flex min-h-0 flex-col gap-(--space-4) overflow-y-auto">
      {there && (
        <Segments
          legend={`${KIND_NAME[kind].many.charAt(0).toUpperCase()}${KIND_NAME[kind].many.slice(1)} that are here already`}
          value={mode}
          onChange={onMode}
          options={MODES}
        />
      )}
      <div className="flex min-h-0 flex-col rounded-xl border border-hair">
        <div
          role="tablist"
          aria-label="What happens to the rows"
          className="grid shrink-0 grid-cols-4 border-b border-hair"
        >
          {groups.map((one) => (
            <button
              key={one.id}
              type="button"
              role="tab"
              aria-selected={one.id === tab}
              onClick={() => setTab(one.id)}
              className={cn(
                "relative flex min-w-0 flex-col px-(--space-3) py-(--space-2) text-left text-text-2 outline-none first:rounded-tl-xl last:rounded-tr-xl hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                one.id === tab &&
                  "text-foreground after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-foreground",
              )}
            >
              <span
                className={cn(
                  "text-lg font-semibold tabular-nums",
                  one.rows.length === 0
                    ? "text-text-3"
                    : one.id === "failed"
                      ? "text-destructive"
                      : "text-foreground",
                )}
              >
                {one.rows.length.toLocaleString("en-GB")}
              </span>
              <span className="text-xs leading-tight text-balance">{one.name}</span>
            </button>
          ))}
        </div>
        <ul className="h-44 divide-y divide-hair overflow-y-auto">
          {shown?.rows.length === 0 && <li className="px-3 py-3 text-text-2">None</li>}
          {shown?.rows.slice(0, 200).map((row, index) => (
            // Two rows can say the same.
            // oxlint-disable-next-line react/no-array-index-key
            <li key={index} className="flex items-baseline gap-3 px-3 py-(--space-1-5)">
              <span className="min-w-0 flex-1 truncate font-medium">{row.name}</span>
              <span
                className={cn(
                  "min-w-0 flex-1 truncate text-right",
                  tab === "failed" ? "text-destructive" : "text-text-2",
                )}
              >
                {row.note}
              </span>
            </li>
          ))}
        </ul>
        {tab === "failed" && plan.failed.length > 0 && sheet && (
          <div className="flex shrink-0 justify-end border-t border-hair p-1.5">
            <Button variant="ghost" size="sm" onClick={() => saveFailed(sheet, plan)}>
              Download these rows
            </Button>
          </div>
        )}
      </div>
      {plan.maybe.length > 0 && (
        <section aria-label="Might be the same" className="flex shrink-0 flex-col gap-1">
          <h3 className="flex items-baseline gap-2 font-medium">
            Might be the same
            <span className="font-normal text-text-3 tabular-nums">{plan.maybe.length}</span>
          </h3>
          <ul className="divide-y divide-hair border-y border-hair">
            {plan.maybe.slice(0, 50).map((one) => (
              <li key={one.row} className="flex min-h-(--line-h) items-center gap-3 py-1">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium">{one.name}</span>
                  <span className="truncate text-xs text-text-2">
                    {one.why} as{" "}
                    {[
                      one.rec.name,
                      recordIn(data, String(one.rec.values.company ?? ""))?.name ??
                        one.rec.values.domain,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                </span>
                <SamePick
                  name={one.name}
                  same={chosen.has(one.row)}
                  onChange={(same) => onChosen(toggled(chosen, one.row, same))}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
      {notes.length > 0 && (
        <ul className="flex flex-col gap-1 text-pretty text-text-2">
          {notes.map((note, index) => (
            // oxlint-disable-next-line react/no-array-index-key
            <li key={index}>{note}</li>
          ))}
        </ul>
      )}
      {onInto && lists.length > 0 && (
        <FormField
          kind="deal"
          field={{
            id: "into",
            name: "Also put them in a list",
            type: "select",
            options: lists.map((list) => ({ id: list.id, name: list.name })),
          }}
          value={into}
          placeholder="No list"
          onChange={(next) => onInto(typeof next === "string" ? next : null)}
        />
      )}
    </div>
  );
}

function saveFailed(sheet: Sheet, plan: Plan) {
  const url = URL.createObjectURL(
    new Blob([failedSheet(sheet, plan.failed)], { type: "text/csv" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "rows to fix.csv";
  link.click();
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------- what happened

function Result({
  kind,
  result: { plan, id, twins },
  sheet,
  file,
  listId,
}: {
  kind: Kind;
  result: { plan: Plan; id: string; twins: number };
  sheet: Sheet | null;
  file: string;
  listId: string | undefined;
}) {
  const data = useCrm();
  const run = data.imports[id];
  const undone = run?.undone !== undefined;
  const lines: [string, number][] = [
    ["New", plan.made.length],
    ["Updated", plan.changed.length],
    ["Left as they are", plan.left.length],
    ["Not imported", plan.failed.length],
  ];
  return (
    <div className="flex flex-col gap-(--space-4)">
      <p className="flex items-center gap-2">
        <span
          aria-hidden
          className={cn(
            "grid size-5 shrink-0 place-items-center rounded-full",
            undone ? "bg-(--wash-press) text-text-2" : "bg-mark-green text-background",
          )}
        >
          {undone ? <Undo2 className="size-3" /> : <Check className="size-3" strokeWidth={3} />}
        </span>
        <span className="min-w-0 truncate">
          {undone ? `The import of ${file} is undone.` : file}
        </span>
      </p>
      {!undone && (
        <dl className="divide-y divide-hair border-y border-hair">
          {lines
            .filter(([, many]) => many > 0)
            .map(([name, many]) => (
              <div key={name} className="flex h-(--row-h) items-center justify-between">
                <dt className="text-text-2">{name}</dt>
                <dd className="flex items-center gap-2 font-medium tabular-nums">
                  {name === "Not imported" && sheet && (
                    <Button variant="ghost" size="xs" onClick={() => saveFailed(sheet, plan)}>
                      Download these rows
                    </Button>
                  )}
                  {many.toLocaleString("en-GB")}
                </dd>
              </div>
            ))}
          {twins > 0 && (
            <div className="flex h-(--row-h) items-center justify-between">
              <dt className="text-text-2">Possible duplicates</dt>
              <dd className="flex items-center gap-2 font-medium tabular-nums">
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => openWindow("duplicates", { kind })}
                >
                  Review
                </Button>
                {twins}
              </dd>
            </div>
          )}
        </dl>
      )}
      <DialogFooter>
        {undone ? (
          <Button onClick={closeOverlay}>Done</Button>
        ) : (
          <>
            <Button variant="outline" onClick={() => undoImport(id)}>
              Undo the import
            </Button>
            {plan.made.length > 0 ? (
              <Button onClick={() => showImported(kind, file, listId)}>
                Show {plan.made.length === 1 ? "it" : `the ${String(plan.made.length)} new`}
              </Button>
            ) : (
              <Button onClick={closeOverlay}>Done</Button>
            )}
          </>
        )}
      </DialogFooter>
    </div>
  );
}

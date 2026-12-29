// PROTOTYPE ONLY. Two records become one. They stand side by side: the first is kept, and where the
// two differ a press chooses which value stays. What comes along is counted before it happens.
import { ArrowLeftRight } from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { closeOverlay, openRecord } from "../../../nav";
import { FormWindow } from "../../../shared/form-window";
import { store } from "../../../state";
import { Button } from "../../../ui/button";
import { openWindow, told, type Ask } from "../actions";
import { dayLabel, fullDate } from "../dates";
import { around } from "../derive";
import { Show } from "../fields";
import { FormField } from "../form";
import { RecordMark } from "../marks";
import { manyOf } from "../many";
import {
  blank,
  kindOf,
  KIND_NAME,
  mergeRecords,
  recordIn,
  same,
  useCrm,
  type Field,
  type Rec,
  type Value,
} from "../model";
import { fieldsOf } from "../schema";

const GRID = "grid grid-cols-2 gap-x-1.5 sm:grid-cols-[7.5rem_1fr_1fr]";

export function MergeWindow({ ask }: { ask: Ask }) {
  const data = useCrm();
  const [refs, setRefs] = useState<(string | undefined)[]>(ask.refs ?? []);
  const [picked, setPicked] = useState<Record<string, "kept" | "gone">>({});
  const kept = recordIn(data, refs[0]);
  const other = recordIn(data, refs[1]);
  const gone = other && other.ref !== kept?.ref ? other : undefined;
  if (!kept) return null;
  const kind = kindOf(kept.ref);
  const { one, many } = KIND_NAME[kind];
  const at = (rec: Rec, id: string): Value => (id === "name" ? rec.name : rec.values[id]);
  const fields = fieldsOf(data, kind).filter((field) => !field.computed);
  // Both say something else, or only the one that goes says anything at all.
  const differ = fields.filter(
    (field) =>
      gone &&
      !blank(at(kept, field.id)) &&
      !blank(at(gone, field.id)) &&
      !same(at(kept, field.id), at(gone, field.id)),
  );
  const filled = fields.filter(
    (field) => gone && blank(at(kept, field.id)) && !blank(at(gone, field.id)),
  );
  const theirs = gone && around(data, gone.ref);
  const lists = theirs?.lists.map(({ list }) => list.name) ?? [];
  const along = theirs
    ? (
        [
          [theirs.contacts.length, "contact", "contacts"],
          [theirs.deals.length, "deal", "deals"],
          [theirs.emails.length, "email", "emails"],
          [theirs.meetings.length, "meeting", "meetings"],
          [theirs.notes.length, "note", "notes"],
          [theirs.tasks.length, "task", "tasks"],
          [theirs.files.length, "file", "files"],
        ] as const
      )
        .filter(([count]) => count > 0)
        .map(([count, single, several]) => `${String(count)} ${count === 1 ? single : several}`)
    : [];
  const leave = () => {
    if (ask.name === "duplicates") openWindow("duplicates", { kind });
    else closeOverlay();
  };
  const said = (rec: Rec, field: Field): ReactNode =>
    field.id === "name" ? (
      <span className="truncate">{rec.name}</span>
    ) : (
      <Show plain data={data} row={{ key: rec.ref, rec }} path={field.id} field={field} />
    );
  return (
    <FormWindow
      wide
      title={`Merge two ${many}`}
      submit="Merge"
      close={leave}
      onSubmit={() => {
        if (!gone) return;
        const values = Object.fromEntries(
          differ
            .filter((field) => picked[field.id] === "gone" && field.id !== "name")
            .map((field) => [field.id, gone.values[field.id]]),
        );
        const commit = mergeRecords(
          kept.ref,
          gone.ref,
          // What the kept one lacks comes from the other.
          {
            ...Object.fromEntries(filled.map((field) => [field.id, gone.values[field.id]])),
            ...values,
          },
          picked.name === "gone" ? gone.name : kept.name,
        );
        const open = store.get().peek === gone.ref;
        leave();
        if (open) openRecord(kept.ref, { beside: true, step: true });
        told(
          gone.name === kept.name
            ? `Merged into one ${kept.name}`
            : `${gone.name} is merged into ${kept.name}`,
          commit,
        );
      }}
    >
      {ask.refs?.[1] === undefined && (
        <FormField
          kind="deal"
          field={{ id: "with", name: `Merge ${kept.name} with`, type: "record", to: kind }}
          value={refs[1]}
          onChange={(ref) => setRefs([kept.ref, typeof ref === "string" ? ref : undefined])}
          placeholder={`Choose a ${one}`}
        />
      )}
      {other && !gone && (
        <p role="alert" className="text-destructive">
          Choose another one.
        </p>
      )}
      {gone && (
        <div className="flex max-h-[62dvh] flex-col overflow-y-auto">
          <div className={cn(GRID, "sticky top-0 z-10 items-end bg-popover pb-(--space-2)")}>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-ml-2 justify-self-start font-normal text-text-2 max-sm:col-span-2"
              onClick={() => {
                setRefs([gone.ref, kept.ref]);
                setPicked({});
              }}
            >
              <ArrowLeftRight data-icon="inline-start" />
              Swap
            </Button>
            {[kept, gone].map((rec, index) => (
              <div key={rec.ref} className="flex min-w-0 items-center gap-2 px-2">
                <RecordMark rec={rec} size="md" />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-medium">{rec.name}</span>
                  <span className="truncate text-xs text-text-2" title={fullDate(rec.created)}>
                    {index === 0 ? "Kept" : "Merged into it"}, added {dayLabel(rec.created)}
                  </span>
                </span>
              </div>
            ))}
          </div>
          {differ.map((field) => (
            <div
              key={field.id}
              role="radiogroup"
              aria-label={field.name}
              className={cn(GRID, "items-center border-t border-hair py-1")}
            >
              <span className="truncate text-text-2 max-sm:col-span-2 max-sm:px-2 max-sm:text-xs">
                {field.id === "name" ? "Name" : field.name}
              </span>
              {(["kept", "gone"] as const).map((side) => {
                const on = (picked[field.id] ?? "kept") === side;
                return (
                  <button
                    key={side}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setPicked({ ...picked, [field.id]: side })}
                    className={cn(
                      "flex min-h-(--ctl) min-w-0 items-center gap-2 rounded-lg px-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      on
                        ? "bg-(--wash-press) font-medium"
                        : // A contact keeps both, and the chosen one is the main one.
                          kind === "person" && manyOf(field.id)
                          ? "text-text-2 hover:bg-(--wash-hover)"
                          : "text-text-3 line-through decoration-text-3/50 hover:bg-(--wash-hover)",
                    )}
                  >
                    {said(side === "kept" ? kept : gone, field)}
                  </button>
                );
              })}
            </div>
          ))}
          {filled.map((field) => (
            <div key={field.id} className={cn(GRID, "items-center border-t border-hair py-1")}>
              <span className="truncate text-text-2 max-sm:col-span-2 max-sm:px-2 max-sm:text-xs">
                {field.name}
              </span>
              <span className="px-2 text-text-3">Empty</span>
              <span className="flex min-h-(--ctl) min-w-0 items-center rounded-lg bg-(--wash-press) px-2 font-medium">
                {said(gone, field)}
              </span>
            </div>
          ))}
          <p className="border-t border-hair pt-(--space-3) text-pretty text-text-2">
            {differ.length + filled.length === 0 && "Both have the same values. "}
            {along.length > 0
              ? `${along.join(", ")} ${along.length === 1 && along[0]?.startsWith("1 ") ? "comes" : "come"} along.`
              : `${gone.name} has nothing else to move.`}
            {lists.length > 0 && ` It keeps its place in ${lists.join(" and ")}.`}
          </p>
        </div>
      )}
    </FormWindow>
  );
}

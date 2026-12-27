// PROTOTYPE ONLY. Two records become one. Where they differ, a press chooses which value wins.
import { useState } from "react";

import { cn } from "@/lib/utils";

import { closeOverlay, openRecord } from "../../../nav";
import { FormWindow } from "../../../shared/form-window";
import { store } from "../../../state";
import { told, type Ask } from "../actions";
import { FormField } from "../form";
import { RecordMark } from "../marks";
import {
  blank,
  kindOf,
  KIND_NAME,
  mergeRecords,
  recordIn,
  same,
  useCrm,
  type Value,
} from "../model";
import { fieldsOf } from "../schema";
import { textOf } from "../values";

export function MergeWindow({ ask }: { ask: Ask }) {
  const data = useCrm();
  const [first, second] = ask.refs ?? [];
  const [other, setOther] = useState<Value>(second);
  const [picked, setPicked] = useState<Record<string, "kept" | "gone">>({});
  const kept = recordIn(data, first);
  const gone = recordIn(data, typeof other === "string" ? other : undefined);
  if (!kept) return null;
  const kind = kindOf(kept.ref);
  const fields = fieldsOf(data, kind).filter((field) => !field.computed);
  const at = (rec: typeof kept, id: string): Value => (id === "name" ? rec.name : rec.values[id]);
  const differ = gone
    ? fields.filter((field) => {
        const [a, b] = [at(kept, field.id), at(gone, field.id)];
        return !blank(a) && !blank(b) && !same(a, b);
      })
    : [];
  return (
    <FormWindow
      title={`Merge ${KIND_NAME[kind].many}`}
      submit="Merge"
      close={closeOverlay}
      onSubmit={() => {
        if (!gone || gone.ref === kept.ref) return;
        const values = Object.fromEntries(
          differ
            .filter((field) => picked[field.id] === "gone" && field.id !== "name")
            .map((field) => [field.id, gone.values[field.id]]),
        );
        const commit = mergeRecords(
          kept.ref,
          gone.ref,
          values,
          picked.name === "gone" ? gone.name : kept.name,
        );
        const open = store.get().peek === gone.ref;
        closeOverlay();
        if (open) openRecord(kept.ref);
        told(`${gone.name} is part of ${kept.name} now`, commit);
      }}
    >
      {!second && (
        <FormField
          kind="deal"
          field={{ id: "with", name: `Merge ${kept.name} with`, type: "record", to: kind }}
          value={other}
          onChange={setOther}
          placeholder={`Choose a ${KIND_NAME[kind].one}`}
        />
      )}
      {gone && gone.ref === kept.ref && <p className="text-destructive">Choose another one.</p>}
      {gone && gone.ref !== kept.ref && (
        <div className="flex max-h-[50dvh] flex-col overflow-y-auto">
          {differ.length === 0 && (
            <p className="text-text-2">Nothing differs. What one lacks comes from the other.</p>
          )}
          {differ.map((field) => (
            <div
              key={field.id}
              role="radiogroup"
              aria-label={field.name}
              className="flex flex-col gap-1 border-b border-hair py-(--space-2) first:pt-0"
            >
              <span className="text-text-2">
                {field.name === KIND_NAME[kind].one ? "Name" : field.name}
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {(["kept", "gone"] as const).map((side) => {
                  const rec = side === "kept" ? kept : gone;
                  const on = (picked[field.id] ?? "kept") === side;
                  return (
                    <button
                      key={side}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => setPicked({ ...picked, [field.id]: side })}
                      className={cn(
                        "flex min-h-(--ctl) min-w-0 items-center gap-2 rounded-lg px-2 text-left outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring",
                        on
                          ? "bg-(--wash-press) font-medium hover:bg-(--wash-press)"
                          : "text-text-2",
                      )}
                    >
                      {field.id === "name" && <RecordMark rec={rec} />}
                      <span className="truncate">
                        {field.id === "name" ? rec.name : textOf(data, field, at(rec, field.id))}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          <p className="pt-(--space-3) text-pretty text-text-2">
            Emails, notes, tasks, files and deals of both come together.
          </p>
        </div>
      )}
    </FormWindow>
  );
}

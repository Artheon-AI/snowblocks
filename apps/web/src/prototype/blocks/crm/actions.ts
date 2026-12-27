// PROTOTYPE ONLY. What the pages do with the store, with the words that follow: one place that
// knows where a value is kept and which changes are told in a toast with Undo.
import { useSyncExternalStore } from "react";
import { toast } from "sonner";

import { openOverlay } from "../../nav";
import type { Row } from "./derive";
import { nextStep, statusOf } from "./derive";
import {
  addTask,
  crm,
  deleteRecords,
  finishTask,
  isOpen,
  moveStage,
  recordIn,
  setField,
  setListValue,
  setOwnField,
  setTask,
  stageOf,
  TONES,
  undo,
  type Field,
  type Kind,
  type Rec,
  type Ref,
  type Value,
} from "./model";
import { readLine } from "./when";

/** Say what happened, with Undo beside it. */
export function told(text: string, commit: string, description?: string): void {
  toast(text, {
    id: commit,
    ...(description ? { description } : {}),
    action: {
      label: "Undo",
      onClick: () => {
        undo(commit);
      },
    },
  });
}

/** ⌘Z. */
export function undoLast(): void {
  const label = undo();
  toast(label ? `Undone: ${label.charAt(0).toLowerCase()}${label.slice(1)}` : "Nothing to undo", {
    id: "undo",
  });
}

// ---------------------------------------------------------------- windows that need to know more

export type Ask = {
  kind?: Kind;
  refs?: Ref[];
  values?: Record<string, Value>;
  name?: string;
  list?: string;
};
let asked: Ask = {};
/** Open one of the CRM's windows, see windows.tsx. `ask` is what it starts from. */
export function openWindow(name: string, ask: Ask = {}): void {
  asked = ask;
  openOverlay(`crm/${name}`);
}
/** What the open window starts from. It is taken once, so a link to the window starts empty. */
export function takeAsk(): Ask {
  const ask = asked;
  asked = {};
  return ask;
}

// ---------------------------------------------------------------- values

/** Whether somebody can change this value here. */
export function canEdit(rec: Rec, path: string, field: Field): boolean {
  if (field.type === "step") return rec.kind === "deal" && isOpen(crm(), rec);
  if (field.computed) return false;
  // A contact at a company shows the company's status.
  return !(path === "status" && rec.kind === "person" && rec.values.company);
}

/** One more option for a field of the team's own. Returns its id. */
export function addOption(row: Row, path: string, field: Field, name: string): string {
  const id = path.split(".").at(-1) ?? path;
  const kind = path.includes(".") && !path.startsWith("list.") ? "company" : row.rec.kind;
  const option = {
    id: `${id}-${name.toLowerCase().replace(/\W+/g, "-")}`,
    name,
    tone: TONES[(field.options?.length ?? 0) % TONES.length] ?? "slate",
  };
  const at = path.startsWith("list.") && row.list ? { list: row.list.id } : kind;
  const own = (row.list && path.startsWith("list.") ? row.list : { fields: crm().config.all.fields[kind] })
    .fields.find((entry) => entry.id === id);
  if (own) setOwnField(at, { ...own, options: [...(own.options ?? []), option] });
  return option.id;
}

export function saveValue(row: Row, path: string, value: Value): void {
  const data = crm();
  const { rec, list } = row;
  if (path.startsWith("list.")) {
    if (list) setListValue(list.id, [rec.ref], path.slice(5), value);
    return;
  }
  const dot = path.indexOf(".");
  if (dot !== -1) {
    const via = recordIn(data, String(rec.values[path.slice(0, dot)] ?? ""));
    if (via) saveValue({ key: via.ref, rec: via }, path.slice(dot + 1), value);
    return;
  }
  if (path === "stage") moveDeals([rec.ref], String(value));
  else if (path === "name") {
    if (String(value ?? "").trim()) setField(rec.ref, "name", String(value).trim());
  } else setField(rec.ref, path, value);
}

/** Lost asks why first. Won and every other stage is done at once. */
export function moveDeals(refs: Ref[], stage: string): void {
  const data = crm();
  const moving = refs.filter((ref) => recordIn(data, ref)?.values.stage !== stage);
  if (moving.length === 0) return;
  const target = stageOf(data, stage);
  if (target?.end === "lost" && moving.length === 1) return openWindow("lost", { refs: moving });
  const first = recordIn(data, moving[0]);
  const company = recordIn(data, String(first?.values.company ?? ""));
  const becomes = target?.end === "won" && company && statusOf(data, company) !== "customer";
  const commit = moveStage(moving, stage);
  const what = moving.length === 1 ? (first?.name ?? "The deal") : `${String(moving.length)} deals`;
  told(
    `${what} moved to ${target?.name ?? stage}`,
    commit,
    becomes ? `${company.name} is a customer now` : undefined,
  );
}

export function deleteAll(refs: Ref[]): void {
  const name = recordIn(crm(), refs[0])?.name ?? "";
  told(
    refs.length === 1
      ? `${name} is in the trash`
      : `${String(refs.length)} records are in the trash`,
    deleteRecords(refs),
  );
}

// ---------------------------------------------------------------- tasks

/** "Send proposal, Friday" for a deal, a company or a contact. */
export function addLine(line: string, about: Ref[], owner?: string): string | undefined {
  const { title, due } = readLine(line);
  return title ? addTask({ title, due, about, ...(owner ? { owner } : {}) }) : undefined;
}
/** The line somebody typed over a task that is there. */
export function setLine(id: string, line: string): void {
  const { title, due } = readLine(line);
  if (title) setTask(id, { title, due });
}
export function finish(id: string, done = true, from: Asking["from"] = "record"): void {
  const task = crm().tasks[id];
  if (!task) return;
  const commit = finishTask(id, done);
  if (!done) return askNext(null);
  told(`Done: ${task.title}`, commit);
  const deal = task.about.find((ref) => {
    const rec = recordIn(crm(), ref);
    return rec?.kind === "deal" && isOpen(crm(), rec) && !nextStep(crm(), ref);
  });
  askNext(deal ? { ref: deal, from } : null);
}

/** The deal whose last step was just finished, and where. There the next one is asked for. */
export type Asking = { ref: Ref; from: "card" | "record" };
let asking: Asking | null = null;
const listeners = new Set<() => void>();
export function askNext(next: Asking | null): void {
  asking = next;
  for (const listener of listeners) listener();
}
export const useAsking = (ref: Ref | undefined, from: Asking["from"]): boolean =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => asking !== null && asking.ref === ref && asking.from === from,
  );
export { lineOf } from "./when";

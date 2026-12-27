// PROTOTYPE ONLY. What the pages do with the store, with the words that follow: one place that
// knows where a value is kept and which changes are told in a toast with Undo.
import { toast } from "sonner";

import { openOverlay } from "../../nav";
import type { Row } from "./derive";
import { statusOf } from "./derive";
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
  setTask,
  stageOf,
  undo,
  type Field,
  type Kind,
  type Rec,
  type Ref,
  type Value,
} from "./model";
import { readTask, dayLabel } from "./dates";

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
  const { title, due } = readTask(line);
  return title ? addTask({ title, due, about, ...(owner ? { owner } : {}) }) : undefined;
}
/** The line somebody typed over a task that is there. */
export function setLine(id: string, line: string): void {
  const { title, due } = readTask(line);
  if (title) setTask(id, { title, ...(due ? { due } : {}) });
}
export function finish(id: string, done = true): void {
  const task = crm().tasks[id];
  if (!task) return;
  const commit = finishTask(id, done);
  if (done) told(`Done: ${task.title}`, commit);
}
export const lineOf = (title: string, due?: string): string =>
  due ? `${title}, ${dayLabel(due)}` : title;

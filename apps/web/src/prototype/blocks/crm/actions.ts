// PROTOTYPE ONLY. What the pages do with the store, with the words that follow: one place that
// knows where a value is kept and which changes are told in a toast with Undo.
import { useSyncExternalStore } from "react";
import { toast } from "sonner";

import { looksOnly, openOverlay } from "../../nav";
import type { Person } from "./connect/leads";
import type { Row } from "./derive";
import { nextStep } from "./derive";
import {
  addTask,
  crm,
  deleteRecords,
  finishTask,
  isOpen,
  KIND_NAME,
  lastCommit,
  moveStage,
  placeDeals,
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
import { winDeals } from "./won";

const refuse = () =>
  void toast("You can look at everything here", {
    id: "refused",
    description: "To change something, ask an Admin for the role of an Editor.",
  });

/** What goes back together with a change although it is kept outside the CRM, by the change. */
const outside = new Map<string, () => void>();
function takeBack(commit: string): string | undefined {
  const label = undo(commit);
  if (label) outside.get(commit)?.();
  return label;
}

/** Say what happened, with Undo beside it. `undone` is for what is kept outside the CRM. */
export function told(
  text: string,
  commit: string,
  description?: string,
  undone?: () => void,
): void {
  if (!commit) return refuse();
  if (undone) outside.set(commit, undone);
  toast(text, {
    id: commit,
    ...(description ? { description } : {}),
    action: {
      label: "Undo",
      onClick: () => void takeBack(commit),
    },
  });
}

/** ⌘Z. */
export function undoLast(): void {
  const last = lastCommit();
  const label = last && takeBack(last);
  if (last) toast.dismiss(last);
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
  /** A next step that is typed already. */
  line?: string;
  list?: string;
  /** A saved view, and the page a new one is for. */
  view?: string;
  page?: string;
  /** Lines or a file that were chosen before the window opened. */
  text?: string;
  /** Several leads that become contacts together. */
  leads?: Person[];
};
let asked: Ask = {};
/** Open one of the CRM's windows, see windows.tsx. `ask` is what it starts from. */
export function openWindow(name: string, ask: Ask = {}): void {
  if (looksOnly() && !["connect", "run", "view"].includes(name)) return refuse();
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
  if (looksOnly()) return false;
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
  const own = (
    row.list && path.startsWith("list.") ? row.list : { fields: crm().config.all.fields[kind] }
  ).fields.find((entry) => entry.id === id);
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

/**
 * Move deals to a stage. Lost asks why first, and Won has its own moment. `order` is the column after
 * it, by ref, for a board that keeps cards where they were put.
 */
export function moveDeals(refs: Ref[], stage: string, order?: Ref[]): void {
  if (looksOnly()) return refuse();
  const data = crm();
  const moving = refs.filter((ref) => recordIn(data, ref)?.values.stage !== stage);
  const target = stageOf(data, stage);
  if (moving.length === 0) {
    if (order) placeDeals(refs, stage, order);
    return;
  }
  if (target?.end === "lost") return openWindow("lost", { refs: moving });
  if (target?.end === "won") return winDeals(moving, stage);
  const [first] = moving;
  const before = recordIn(data, first);
  const commit = order ? placeDeals(refs, stage, order) : moveStage(moving, stage);
  const again = before && stageOf(data, before.values.stage)?.end;
  const what =
    moving.length === 1 ? (before?.name ?? "The deal") : `${String(moving.length)} deals`;
  told(again ? `${what} is open again` : `${what} moved to ${target?.name ?? stage}`, commit);
}

export function deleteAll(refs: Ref[]): void {
  const first = recordIn(crm(), refs[0]);
  told(
    refs.length === 1
      ? `${first?.name ?? ""} is in the trash`
      : `${String(refs.length)} ${KIND_NAME[first?.kind ?? "company"].many} are in the trash`,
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

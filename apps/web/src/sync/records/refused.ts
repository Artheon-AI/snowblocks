import { without } from "./named";
import { settle } from "./sending";
import type { Store } from "./store";
import type { FieldProblem } from "./types";
import type { Adds, Sending, Writing } from "./written";

/** What becomes of a save that the server refused. No word is lost by it. */
export function createRefuse({
  store,
  changed,
  ended,
  spokeSince,
  check,
  fold,
  onward,
}: {
  store: Store;
  changed: (one: Writing) => void;
  ended: (operation: string) => void;
  /** They said something else beside the texts while the first save was on its way. */
  spokeSince: (of: { kind: string; id: string }, adds: Adds) => void;
  /** See who in a new one is still there. */
  check: (one: Writing) => void;
  fold: (one: Writing) => void;
  onward: (one: Writing) => void;
}) {
  return function refuse(
    one: Writing,
    { operation, fields, adds, version }: Sending,
    problems: FieldProblem[],
  ) {
    one.sent = one.last = undefined;
    ended(operation);
    // The words count more than whom they are about, who can be gone by now.
    const beside = problems.filter(({ field }) => field && adds && field in adds);
    if (one.adds && beside.length) {
      // Whoever was erased may not come back with the words, so somebody looks first. If all of them
      // are there, it is refused for something else.
      if (!one.isChecked) {
        one.isChecked = true;
        return check(one);
      }
      one.adds = without(one.adds, (field) => beside.some((problem) => problem.field === field));
      changed(one);
      return onward(one);
    }
    if (problems.some(({ problem }) => problem === "operation_reused")) {
      // It arrived, and somebody was erased since. That took along what became of it, so what the
      // server has now has to tell, or that the record is gone as well.
      const said = one.adds;
      settle(one);
      [one.sent, one.isLook] = [{ operation, fields }, true];
      one.answer = { version: one.version };
      store.reread(one.id);
      changed(one);
      if (said && JSON.stringify(said) !== JSON.stringify(adds))
        spokeSince({ kind: one.kind, id: one.id }, said);
      return;
    }
    const inFields = problems.filter(({ field }) => field && field in fields);
    for (const { field, problem } of inFields)
      if (problem === "changed") one.least = one.version + 1;
      else if (problem === "erased")
        // This page can have read it without them before it sent what was older.
        [one.isLook, one.least] = [true, (version ?? one.version) + 1];
      else one.refused = { ...one.refused, [field!]: { want: fields[field!]!.want, problem } };
    if (!inFields.length) one.stopped = problems[0]!.problem;
    changed(one);
    if (!one.adds) store.reread(one.id);
    fold(one);
    if (inFields.length) onward(one);
  };
}

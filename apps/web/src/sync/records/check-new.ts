import { idsIn, withoutGone } from "./named";
import type { Store } from "./store";
import type { Together } from "./together";
import type { Writing } from "./written";

/**
 * A new one may name somebody who was erased since. The server cannot tell, and what this page read
 * before can be older, so each of them is read again.
 */
export function createCheck({
  store,
  rules,
  changed,
  show,
  ended,
  ask,
  onward,
}: {
  store: Store;
  rules: (kind: string) => Record<string, Together>;
  changed: (one: Writing) => void;
  /** Have those read that it waits for. */
  show: () => void;
  ended: (operation: string) => void;
  /** Ask for its save once more. */
  ask: (one: Writing) => Promise<void>;
  /** Send what is left of it, without another check. */
  onward: (one: Writing) => void;
}) {
  /** See who in it is still there. */
  function check(one: Writing) {
    if (one.checks) return;
    // It can be there itself, if only the answer was lost.
    one.checks = [...(one.sent ? [one.id] : []), ...idsIn(one, rules(one.kind))];
    show();
    for (const id of one.checks) store.reread(id);
    changed(one);
    checked(one);
  }
  /** Go on once all of them were read. */
  function checked(one: Writing) {
    const { checks, sent } = one;
    if (!checks?.every((id) => store.isCurrent(id))) return;
    [one.checks, one.isBack, one.isStale] = [undefined, false, false];
    const isGone = (id: string) => store.isGone(id);
    // Without its answer nobody here knew that it had arrived.
    if (sent && store.get(one.id)) return void ask(one);
    const isErased = idsIn(one, rules(one.kind)).some(isGone);
    // Nothing new is about what is in the trash, and that needs no second look.
    const adds = withoutGone(one.adds!, (id) => isGone(id) || !!store.get(id)?.trashed_at);
    if (isErased || JSON.stringify(adds) !== JSON.stringify(one.adds)) {
      if (sent) ended(sent.operation);
      one.sent = one.last = undefined;
      [one.adds, one.isLook, one.isChecked] = [adds, isErased, false];
      changed(one);
      return isErased ? undefined : onward(one);
    }
    changed(one);
    if (sent) void ask(one);
    else onward(one);
  }
  return { check, checked };
}

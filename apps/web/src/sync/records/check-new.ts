import { idsIn, withoutGone } from "./named";
import type { Store } from "./store";
import type { Together } from "./together";
import type { Writing } from "./written";

/** A new one that waited may name somebody who was erased since. The server cannot tell. */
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
  onward: (one: Writing) => void;
}) {
  /** See who in it is still there. */
  function check(one: Writing) {
    if (one.checks) return;
    // It can be there itself, if only the answer was lost.
    one.checks = [...(one.sent ? [one.id] : []), ...idsIn(one, rules(one.kind))];
    changed(one);
    show();
    store.load();
    checked(one);
  }
  /** Go on once all of them were read. */
  function checked(one: Writing) {
    const { checks, sent } = one;
    if (!checks?.every((id) => store.isGone(id) || store.get(id))) return;
    [one.checks, one.isBack, one.isChecked] = [undefined, false, true];
    const isGone = (id: string) => store.isGone(id);
    // Without its answer nobody here knew that it had arrived.
    if (sent && store.get(one.id)) return void ask(one);
    if (idsIn(one, rules(one.kind)).some(isGone)) {
      if (sent) ended(sent.operation);
      one.sent = one.last = undefined;
      one.adds = withoutGone(one.adds!, isGone);
      one.isLook = true;
      return changed(one);
    }
    changed(one);
    if (sent) void ask(one);
    else onward(one);
  }
  return { check, checked };
}

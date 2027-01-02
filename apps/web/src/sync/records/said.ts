import type { Together } from "./together";
import { nothing } from "./written";
import type { Writing, Written } from "./written";

/** What a page says of each record that somebody writes, as far as the server does not have it. */
export function createSaid(
  all: Map<string, Writing>,
  rules: (kind: string) => Record<string, Together>,
) {
  const states = new Map<string, Written>();
  const fieldsOf = (one: Writing) => Object.entries(rules(one.kind));
  const isDirty = (one: Writing) =>
    !!one.sent ||
    fieldsOf(one).some(([field, rule]) => one.own[field] && !rule.isSaved(one.own[field]));
  function look(id: string): Written {
    const one = all.get(id);
    if (!one) return nothing;
    const questions = fieldsOf(one).flatMap(([field, rule]) => {
      const own = one.own[field];
      const asked = own && !one.isRestored && !one.isGone ? rule.questions(own) : [];
      return asked.length ? [[field, asked] as const] : [];
    });
    // One that says something else by now waits only for its turn.
    const refused = Object.entries(one.refused ?? {}).filter(([field, { want }]) => {
      const own = one.own[field];
      return own && rules(one.kind)[field]!.sending(own)?.want === want;
    });
    return {
      isUnborn: !!one.adds,
      isRead: !!one.version || !!one.isGone || !!one.isOwn,
      isUnsaved: isDirty(one) && (one.failures > 0 || !!one.isSlow || !!one.stopped),
      problem: isDirty(one) ? one.stopped : undefined,
      refused: Object.fromEntries(refused.map(([field, { problem }]) => [field, problem])),
      questions: Object.fromEntries(questions),
      ...{ isRestored: !!one.isRestored, isGone: !!one.isGone, isLook: !!one.isLook },
      isOnlyHere: !!one.isOnlyHere && isDirty(one),
    };
  }
  /** The same as before while it says the same. */
  function state(id: string): Written {
    const [now, last] = [look(id), states.get(id)];
    if (last && JSON.stringify(last) === JSON.stringify(now)) return last;
    if (all.has(id)) states.set(id, now);
    return now;
  }
  /** Whether it waits for its person, and not only for a connection. */
  function isNeeding(one: Writing) {
    const { problem, refused, questions, isRestored, isGone, isLook } = state(one.id);
    const isAsked = Object.keys(refused).length + Object.keys(questions).length > 0;
    return isDirty(one) && (!!problem || isRestored || isGone || isLook || isAsked);
  }
  return { fieldsOf, isDirty, state, isNeeding, forget: (id: string) => void states.delete(id) };
}

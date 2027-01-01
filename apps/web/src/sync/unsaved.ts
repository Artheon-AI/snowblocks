import { notifyManager, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useSyncExternalStore } from "react";

import { subscribe } from "@/lib/browser-store";
import { countWritings } from "./records/writings";
import { worksIn, type Work } from "./work";

/** How many changes are not known to be saved, by membership. */
export type Unfinished = Record<string, number>;

const count = ({ edits, rail, unsaved }: Work) => edits.length + rail.acts.length + unsaved;
/** With the texts that wait on this device, which outlive the page. */
const countAll = (work: Work) => count(work) + work.waiting;
const unfinishedIn = (cache: QueryClient, of: (work: Work) => number): Unfinished =>
  Object.fromEntries(
    worksIn(cache).flatMap(([{ membership_id }, work]) =>
      work && of(work) ? [[membership_id, of(work)]] : [],
    ),
  );
/** The same for every instance that has one of these caches. */
export function useUnfinished(caches: QueryClient[], of = countAll) {
  const text = useSyncExternalStore(
    (changed: () => void) => {
      // A picture is added to the cache while it is drawn, and nothing else may be drawn just then.
      const later = notifyManager.batchCalls(changed);
      const ends = caches.map((cache) => cache.getQueryCache().subscribe(later));
      return () => ends.forEach((end) => end());
    },
    () => JSON.stringify(caches.map((cache) => unfinishedIn(cache, of))),
  );
  return JSON.parse(text) as Unfinished[];
}

/**
 * Some of them were refused, some are on their way, and others are saved and only the
 * answer is missing. So these words are true of each.
 */
const changes = (n: number) => `${String(n)} ${n === 1 ? "change" : "changes"}`;
const unsure = (n: number) => `${changes(n)} may not be saved`;
/** Those in one workspace, in words. */
export const unsavedIn = (unfinished: Unfinished, membership_id: string) =>
  unfinished[membership_id] ? unsure(unfinished[membership_id]) : undefined;
/** All of an instance, in words. */
export function unsaved(unfinished: Unfinished) {
  const all = Object.values(unfinished).reduce((sum, n) => sum + n, 0);
  return all ? unsure(all) : undefined;
}
const notes = (n: number) => `${String(n)} ${n === 1 ? "note" : "notes"}`;
const none = () => 0;
/**
 * What someone gives up by going on, if there is anything, in one instance or in several. The notes
 * of `actor` only go where that person signs out. Everywhere else they stay on this device.
 */
export function useLosing(
  caches: QueryClient | QueryClient[],
  actor?: Parameters<typeof countWritings>[0],
) {
  const unfinished = Object.assign({}, ...useUnfinished([caches].flat(), count)) as Unfinished;
  const changed = Object.values(unfinished).reduce((sum, n) => sum + n, 0);
  const written = useSyncExternalStore(subscribe, actor ? () => countWritings(actor) : none);
  const all = [changed && changes(changed), written && notes(written)].filter(Boolean);
  if (!all.length) return undefined;
  const isOne = changed + written === 1;
  return `${all.join(" and ")} may not be saved. This device forgets ${isOne ? "it" : "them"} if you go on.`;
}

/** Whether something in one of these would be lost if the page went now. */
function isLosing(cache: QueryClient) {
  const isGoing = worksIn(cache).some(([, work]) => {
    const { writing, draft } = work?.records ?? {};
    draft?.flush();
    return !!writing?.isAtRisk() || !!draft?.isOnlyHere();
  });
  return isGoing || !!unsaved(unfinishedIn(cache, count)) || formsOf(cache).typed > 0;
}
/**
 * Ask before a reload or a closed tab takes changes that may not be saved, in the browser's own
 * words. `caches` are those of all instances that this page has something of.
 */
export function useAskBeforeLeaving(caches: () => QueryClient[]) {
  const latest = useEffectEvent(caches);
  useEffect(() => {
    // It looks when they leave. Nothing on the page has to be drawn again for it before that.
    const ask = (event: BeforeUnloadEvent) => {
      // Each of them writes down what it still has.
      if (latest().map(isLosing).some(Boolean)) event.preventDefault();
    };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, []);
}

type Forms = { open: number; typed: number; later?: (() => void) | undefined };
/** By the cache of the page that they are on. */
const forms = new WeakMap<QueryClient, Forms>();
const formsOf = (cache: QueryClient) => {
  const known = forms.get(cache) ?? { open: 0, typed: 0 };
  forms.set(cache, known);
  return known;
};
/** Do something that takes the page away, but not before the forms on it are closed. */
export function afterForms(cache: QueryClient, act: () => void) {
  const known = formsOf(cache);
  if (known.open) known.later = act;
  else act();
}
/** Note that somebody typed something in a form that a reload would take. */
export function useTypedForm(isTyped: boolean) {
  const cache = useQueryClient();
  useEffect(() => {
    if (!isTyped) return;
    const known = formsOf(cache);
    known.typed++;
    return () => {
      known.typed--;
    };
  }, [cache, isTyped]);
}
/** Note that a form is on screen, and that someone may be typing in it. */
export function useOpenForm(open: boolean) {
  const cache = useQueryClient();
  useEffect(() => {
    if (!open) return;
    const known = formsOf(cache);
    known.open++;
    return () => {
      known.open--;
      // One form can open another. This page is done with its own changes by then.
      queueMicrotask(() => {
        if (known.open || !known.later) return;
        const { later } = known;
        known.later = undefined;
        later();
      });
    };
  }, [cache, open]);
}
/**
 * Whether anybody would lose something if this page went now: a window that is open, a change that
 * may not be saved, or a text in any field.
 */
export function isInUse(cache: QueryClient) {
  const fields = document.querySelectorAll<HTMLInputElement>("input, textarea");
  return (
    formsOf(cache).open > 0 ||
    formsOf(cache).typed > 0 ||
    worksIn(cache).some(([, work]) => work && countAll(work) > 0) ||
    [...fields].some(({ type, value }) => !["checkbox", "radio"].includes(type) && value !== "")
  );
}

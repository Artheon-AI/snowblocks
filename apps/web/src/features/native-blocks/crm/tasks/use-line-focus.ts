import { useLayoutEffect, useRef, useState, type FocusEvent, type RefObject } from "react";
import { flushSync } from "react-dom";

const lineOf = (box: HTMLElement | null, id: string | undefined) =>
  id === undefined
    ? undefined
    : (box?.querySelector<HTMLElement>(`[data-task="${CSS.escape(id)}"]`) ?? undefined);

/** The line of the page `within` that had the keyboard last, if that page has tasks. */
export function lastLine(within: HTMLElement | null) {
  const box = within?.querySelector<HTMLElement>('[data-keeps="tasks"]') ?? null;
  return lineOf(box, box?.dataset["last"]);
}

/**
 * The line that has the keyboard, itself or with something in it. When that one goes, because it is
 * finished, deleted or somebody else's now, the keyboard goes on to the one that takes its place.
 */
export function useLineFocus(
  box: RefObject<HTMLElement | null>,
  /** The lines that are shown, in their order. */
  ids: string[],
) {
  const [kept, setKept] = useState<string>();
  const had = useRef<{ part: Element; id: string } | undefined>(undefined);
  const before = useRef(ids);
  /** A finger has no line under it afterwards, so none shows what it can do. */
  const isTouch = useRef(false);
  useLayoutEffect(() => {
    const noted = (event: Event) =>
      void (isTouch.current = event instanceof PointerEvent && event.pointerType === "touch");
    window.addEventListener("pointerdown", noted, true);
    window.addEventListener("keydown", noted, true);
    return () => {
      window.removeEventListener("pointerdown", noted, true);
      window.removeEventListener("keydown", noted, true);
    };
  }, []);
  useLayoutEffect(() => {
    const last = before.current;
    before.current = ids;
    const { part, id } = had.current ?? {};
    if (!part || part.isConnected || document.activeElement !== document.body) return;
    const there = new Set(ids);
    const at = last.indexOf(id!);
    const next = there.has(id!)
      ? id
      : (last.slice(at + 1).find((one) => there.has(one)) ??
        last.slice(0, Math.max(0, at)).findLast((one) => there.has(one)));
    const line = isTouch.current ? undefined : lineOf(box.current, next);
    had.current = undefined;
    (line ?? box.current?.closest<HTMLElement>("[data-holds], [data-peek]"))?.focus({
      preventScroll: !line,
    });
  });
  return {
    kept,
    onFocus({ target }: FocusEvent) {
      const id = target.closest<HTMLElement>("[data-task]")?.dataset["task"];
      had.current = id === undefined ? undefined : { part: target, id };
      setKept(id);
    },
    /** Give this line the keyboard, and draw it for that. */
    go(id: string) {
      flushSync(() => setKept(id));
      lineOf(box.current, id)?.focus();
    },
  };
}

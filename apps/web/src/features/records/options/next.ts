import { useLayoutEffect, useRef, type FocusEvent, type RefObject } from "react";

/** When the line that had the keyboard is removed, the next one gets it, or what adds another. */
export function useNext(box: RefObject<HTMLElement | null>) {
  const last = useRef<{ part: Element; at: number }>(undefined);
  const nextTo = (at: number) => {
    const all = box.current?.querySelectorAll<HTMLElement>("[data-remove]") ?? [];
    const one = all[Math.min(at, all.length - 1)];
    return one && !one.matches(":disabled")
      ? one
      : (box.current?.querySelector<HTMLElement>("[data-add]") ?? null);
  };
  useLayoutEffect(() => {
    if (last.current?.part.isConnected !== false || document.activeElement !== document.body)
      return;
    const { at } = last.current;
    last.current = undefined;
    nextTo(at)?.focus();
  });
  const onFocus = ({ target }: FocusEvent) => {
    const line = target.closest("li");
    const at = line ? [...line.parentElement!.children].indexOf(line) : 0;
    last.current = { part: target, at };
  };
  return { nextTo, onFocus };
}

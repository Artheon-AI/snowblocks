import { useEffect, useEffectEvent } from "react";

/** Letters that do something on a page of the CRM, while nobody types and no window is open. */
export function useKeys(acts: Record<string, (() => void) | undefined>) {
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const act = acts[event.key.toLowerCase()];
    const isTaken =
      event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing;
    if (!act || isTaken || document.querySelector('[inert], [role="menu"], [role="dialog"]'))
      return;
    const { target } = event;
    if (target instanceof HTMLElement && target.closest("input, textarea, [role=listbox]")) return;
    event.preventDefault();
    act();
  });
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

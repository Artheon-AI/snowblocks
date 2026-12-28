import { useEffect, useEffectEvent } from "react";

/** What takes the keyboard for itself. A message does not, and neither does a tab that just opens. */
const windows =
  '[inert]:not([role="tabpanel"]), [role="menu"], [role="dialog"]:not([aria-modal="false"])';

/** Letters that do something on a page of the CRM, while nobody types and no window is open. */
export function useKeys(acts: Record<string, (() => void) | undefined>) {
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const act = acts[event.key.toLowerCase()];
    const isTaken =
      event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing;
    if (!act || isTaken || document.querySelector(windows)) return;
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

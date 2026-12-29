// PROTOTYPE ONLY. The keys of the CRM: ⌘F searches the page and / filters it, N adds what the page
// holds, T a task, C a note, E an email, and ⌘Z takes the last change back. A field that is being
// typed in keeps its keys.
import { useEffect } from "react";

import { store } from "../../state";
import { openWindow, undoLast } from "./actions";
import { crm, kindOnPage, KIND_NAME } from "./model";
import { stepRecord } from "./header";
import { looksOnly, parseAt } from "../../nav";

export const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    // In a cell of a table that can be changed, letters are the new value.
    target.closest("[data-typing]") !== null ||
    // An open menu finds its items by their first letters.
    target.closest("[role=menu], [role=listbox], [data-slot=popover-content]") !== null ||
    target.closest("input:not([type=checkbox]), textarea, [cmdk-input]") !== null);

/** The record in front: in the panel, or the page itself. */
const inFront = (): string | undefined => {
  const { at, peek } = store.get();
  const place = parseAt(at);
  const ref =
    peek ??
    (place.kind === "block" ? place.record : undefined) ??
    // Going through the day's tasks has a record beside them.
    document.querySelector<HTMLElement>("[data-front]")?.dataset.front;
  return ref && /^(company|person|deal):/.test(ref) ? ref : undefined;
};

/** Said to the open record, which turns to that tab and puts the focus in it. */
const tell = (what: string) => window.dispatchEvent(new CustomEvent("crm-do", { detail: what }));

export function useCrmKeys(section: string): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // A record over a page listens too, and one of them is enough.
      if (event.defaultPrevented) return;
      const { overlay, settings } = store.get();
      if (overlay !== null || settings !== null) return;
      const command = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      const done = () => {
        event.preventDefault();
        event.stopPropagation();
      };
      const inCell = event.target instanceof HTMLElement && event.target.matches("[data-crm-grid]");
      if (command && key === "z" && !event.shiftKey && (inCell || !typing(event.target))) {
        done();
        undoLast();
        return;
      }
      const ref = inFront();
      const page = parseAt(store.get().at);
      const onRecord = page.kind === "block" && page.record !== undefined;
      const searches = !onRecord && !["tasks", "notes", "results"].includes(section);
      if (command && key === "f" && searches) {
        done();
        window.dispatchEvent(new Event("crm-search"));
        return;
      }
      if (command || event.altKey || typing(event.target)) return;
      if (["n", "t", "c", "e"].includes(key) && looksOnly()) return;
      if (event.key === "/" && searches) {
        done();
        window.dispatchEvent(new Event("crm-filter"));
      } else if (key === "n") {
        done();
        // These two have their own place for a new one, right on the page.
        if ((section === "tasks" || section === "notes") && !ref)
          window.dispatchEvent(new Event("crm-new"));
        else if (section === "tasks" || section === "notes")
          openWindow(section === "tasks" ? "new-task" : "new-note");
        else openWindow(`new-${KIND_NAME[kindOnPage(section, crm())].one}`);
      } else if (key === "t") {
        done();
        if (ref) tell("task");
        else openWindow("new-task");
      } else if (key === "c") {
        done();
        if (ref) tell("note");
        else openWindow("new-note", section.startsWith("list-") ? { list: section.slice(5) } : {});
      } else if (key === "e" && ref) {
        done();
        tell("email");
      } else if (key === "j" || key === "k" || event.key.startsWith("Arrow")) {
        const { activeElement: now } = document;
        const letter = !event.key.startsWith("Arrow");
        // What has the focus on a page has these keys for itself.
        if (now !== document.body && (!letter || (!onRecord && now?.closest("main")))) return;
        const { peek } = store.get();
        const by =
          key === "j" || key === "arrowdown" ? 1 : key === "k" || key === "arrowup" ? -1 : 0;
        if (onRecord) {
          // On a page the arrows scroll. With another record beside it, neither is the next one.
          if (!letter || peek || !by || !stepRecord(by)) return;
          done();
          return;
        }
        // Nothing on the page has the focus yet, so what is shown beside it or the first row or
        // card gets it, and the side view goes on to the next.
        const target =
          (peek && document.querySelector<HTMLElement>("main [data-card][data-on]")) ||
          document.querySelector<HTMLElement>(
            "main [role=grid], main [data-card], main [data-task-row]",
          );
        if (!target) return;
        done();
        target.focus({ preventScroll: peek !== null });
        if (peek && by) stepRecord(by);
      }
    };
    // Before the shell's own keys, so that / searches the page here and everything elsewhere.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [section]);
}

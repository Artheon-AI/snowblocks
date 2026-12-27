// PROTOTYPE ONLY. The keys of the CRM: / and ⌘F search the page, N adds what the page holds, T a
// task, C a note, E an email, and ⌘Z takes the last change back. A field that is being typed in
// keeps its keys.
import { useEffect } from "react";

import { store } from "../../state";
import { openWindow, undoLast } from "./actions";
import { crm, kindOnPage, KIND_NAME } from "./model";
import { getTrail } from "./trail";
import { openRecord, parseAt } from "../../nav";

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    target.closest("input:not([type=checkbox]), textarea, [cmdk-input]") !== null);

/** The record in front: in the panel, or the page itself. */
const inFront = (): string | undefined => {
  const { at, peek } = store.get();
  const place = parseAt(at);
  const ref = peek ?? (place.kind === "block" ? place.record : undefined);
  return ref && /^(company|person|deal):/.test(ref) ? ref : undefined;
};

/** Said to the open record, which turns to that tab and puts the focus in it. */
const tell = (what: string) => window.dispatchEvent(new CustomEvent("crm-do", { detail: what }));

export function useCrmKeys(section: string): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { overlay, settings } = store.get();
      if (overlay !== null || settings !== null) return;
      const command = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      const done = () => {
        event.preventDefault();
        event.stopPropagation();
      };
      if (command && key === "z" && !event.shiftKey && !typing(event.target)) {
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
      if (event.key === "/" && searches) {
        done();
        window.dispatchEvent(new Event("crm-search"));
      } else if (key === "n") {
        done();
        openWindow(
          section === "tasks"
            ? "new-task"
            : section === "notes"
              ? "new-note"
              : `new-${KIND_NAME[kindOnPage(section, crm())].one}`,
        );
      } else if (key === "t") {
        done();
        if (ref) tell("task");
        else openWindow("new-task");
      } else if (key === "c") {
        done();
        if (ref) tell("note");
        else openWindow("new-note");
      } else if (key === "e" && ref) {
        done();
        tell("email");
      } else if (
        (key === "j" || key === "k" || event.key.startsWith("Arrow")) &&
        !onRecord &&
        document.activeElement === document.body
      ) {
        // Nothing has the focus yet, so the first row or card gets it.
        const first = document.querySelector<HTMLElement>("main [role=grid], main [data-card]");
        if (!first) return;
        done();
        first.focus();
      } else if ((key === "j" || key === "k") && onRecord && !store.get().peek) {
        const trail = getTrail();
        const at = trail && ref ? trail.refs.indexOf(ref) : -1;
        const next = trail?.refs[at + (key === "j" ? 1 : -1)];
        if (at !== -1 && next) {
          done();
          openRecord(next, { force: "page" });
        }
      }
    };
    // Before the shell's own keys, so that / searches the page here and everything elsewhere.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [section]);
}

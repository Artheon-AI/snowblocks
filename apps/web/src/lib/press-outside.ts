/** The lists that are open or just closed. One of a cell in a table has `data-in-cell`. */
const lists = new Set<HTMLElement>();
/**
 * What the press that goes on now does. "closes" is nothing but closing a list. "lands" also gives
 * the keyboard to the table whose cell had the list, on the cell that was pressed.
 */
let press: "free" | "closes" | "lands" = "free";

const field = "input:not([type=checkbox], [type=radio]), textarea, [contenteditable=true]";
function kindOf(target: Element): typeof press {
  const open = [...lists].filter((list) => list.hasAttribute("data-open"));
  const isFree =
    !open.length ||
    open.some((list) => list.contains(target)) ||
    // What opened the list closes it, and parts of one thing go from one list to the next.
    target.closest("[aria-haspopup][aria-expanded=true], [role=menu]") ||
    target.closest("[data-together]")?.querySelector("[aria-expanded=true]") ||
    target.closest(field);
  if (isFree) return "free";
  const isCell = target.closest("[role=gridcell], [role=rowheader]");
  return isCell && open.some((list) => list.matches("[data-in-cell]")) ? "lands" : "closes";
}

/**
 * A press outside of an open list only closes the list. Whatever lies below, such as the name of a
 * record or a button, needs a press of its own. A field to type in gets the keyboard at once.
 */
function hear(event: Event) {
  const { target, type } = event;
  if (!(target instanceof Element)) return;
  if (type === "pointerdown") press = kindOf(target);
  // Enter presses a button as well, without a pointer.
  if (press === "free" || (type === "click" && !(event as MouseEvent).detail)) return;
  // The list hears of it at the target, and the page only further up.
  if (press === "closes" || type === "click") target.addEventListener(type, stop, { once: true });
  if (type === "click") press = "free";
}
function stop(event: Event) {
  event.stopPropagation();
  // The keyboard goes back to what opened the list, and no link is followed.
  if (event.type !== "pointerdown") event.preventDefault();
}
for (const type of ["pointerdown", "mousedown", "click"])
  window.addEventListener(type, hear, { capture: true });

/** For the `ref` of a list that opens over the page. */
export function asList(list: HTMLElement | null) {
  if (!list) return;
  lists.add(list);
  return () => void lists.delete(list);
}
/** Whether the press that closes a list does nothing else. */
export const onlyCloses = () => press === "closes";

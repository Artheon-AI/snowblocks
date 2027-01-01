import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  type FocusEvent,
  type RefObject,
} from "react";

/** Escape, and Back of the browser, do not count for `userActivation`. */
let isUsed = false;
for (const name of ["keydown", "pointerdown", "popstate"])
  window.addEventListener(name, () => (isUsed = true), {
    capture: true,
    once: true,
  });
/** A page that nobody has used yet keeps the browser's own start. */
const mayMove = () => isUsed || navigator.userActivation?.hasBeenActive !== false;

/** What had the keyboard is gone, so it continues from here. */
export function continueHere(element: HTMLElement | null) {
  if (document.activeElement === document.body && mayMove()) element?.focus();
}

/**
 * Nothing has the keyboard that somebody chose. What only holds it, until there is something to
 * go on with, has `data-holds`, such as the title of a page.
 */
export const isFree = () =>
  document.activeElement === document.body || !!document.activeElement?.matches("[data-holds]");
/** Somebody goes on here, unless they chose something else meanwhile. */
export function goOnHere(element: HTMLElement | null) {
  if (element && isFree() && mayMove()) element.focus({ preventScroll: true });
}

const thePage = () =>
  [...document.querySelectorAll<HTMLElement>("main [data-holds]")].pop() ?? null;
/** What led on is gone and has nothing to go back to, so the page in front goes on. */
export const goOnWithPage = () => thePage()?.focus({ preventScroll: true });

/** Whoever is done with a field goes on with the page or the window around it. */
export function putDown(field: HTMLElement) {
  const around = field.parentElement?.closest<HTMLElement>(
    "[data-holds], [data-peek], [role=dialog]",
  );
  if (around) around.focus({ preventScroll: true });
  else field.blur();
}

/**
 * Safari leaves a clicked button without focus, so nothing could return to it. A button with
 * `data-no-focus` leaves the keyboard where it is.
 */
export function focusClicked({ target, detail }: { target: EventTarget; detail: number }) {
  // Enter in a field also clicks the submit button, with no pointer to count.
  if (!detail || !(target instanceof Element)) return;
  const button = target.closest<HTMLElement>(
    "button:not([role=option], [aria-haspopup], [data-no-focus])",
  );
  if (button !== document.activeElement) button?.focus();
}

/**
 * A press on a button that leads back or forward leaves the keyboard to the page that comes. With
 * Enter it stays on the button.
 */
export function letGo({ currentTarget, detail }: { currentTarget: HTMLElement; detail: number }) {
  if (detail) currentTarget.blur();
}

const heirs = new Set<() => void>();
/**
 * What had the keyboard can be gone once a window closes that lay over it. Whoever showed it gives
 * the keyboard then to what comes after it.
 */
export function useHeir(goOn: () => void) {
  const latest = useEffectEvent(goOn);
  useEffect(() => {
    const own = () => latest();
    heirs.add(own);
    return () => void heirs.delete(own);
  }, []);
}
/** The window is closed, and what had the keyboard before it is gone. */
export const handOn = () => void setTimeout(() => heirs.forEach((goOn) => goOn()));

/** Hand on the keyboard before the part of the page that has it goes away. */
export function useHandOn(part: RefObject<HTMLElement | null>, leave: () => void) {
  const latest = useRef(leave);
  useEffect(() => {
    latest.current = leave;
  });
  useLayoutEffect(() => {
    const element = part.current;
    return () => {
      if (element?.contains(document.activeElement)) latest.current();
    };
  }, [part]);
}

/**
 * For a part that stands beside the page, such as the messages: once what had the keyboard in it is
 * gone, somebody goes on where they were before they came to it.
 */
export function useWayBack() {
  const last = useRef<Element>(null);
  const before = useRef<HTMLElement>(null);
  useEffect(() => {
    if (last.current?.isConnected !== false) return;
    last.current = null;
    // What led to another page has nothing to go back to, and that page goes on.
    continueHere(before.current?.isConnected ? before.current : thePage());
  });
  return ({ currentTarget, target, relatedTarget }: FocusEvent) => {
    if (!currentTarget.contains(relatedTarget))
      before.current = relatedTarget as HTMLElement | null;
    last.current = target;
  };
}

/** Give the keyboard to `container` when the control that had it goes away. */
export function useHeldFocus(container: RefObject<HTMLElement | null>) {
  const last = useRef<Element>(null);
  useLayoutEffect(() => {
    if (last.current?.isConnected === false && document.activeElement === document.body)
      container.current?.focus();
  });
  return (event: FocusEvent) => {
    // Open menus are inside only for React. They return the keyboard themselves.
    if (event.currentTarget.contains(event.target)) last.current = event.target;
  };
}

import { useLayoutEffect, type RefObject } from "react";

import { goOnHere } from "@/lib/focus";
import type { Place } from "@/lib/place";
import type { Scene, WayBack } from "./way-back";

/** So long the lists of a page have to be there again. */
const PATIENCE = 3000;
/**
 * What can have the keyboard again: a link to a record, or anything with an ID in `data-spot`. An
 * address outside says too much to stay on a device.
 */
const spots = '[data-spot], a[href^="?page="]';
const nameOf = (spot: Element | null) =>
  spot?.getAttribute("data-spot") ?? spot?.getAttribute("href");

/**
 * Whoever comes back to a page finds it as they left it: as far scrolled, and with the keyboard on
 * the same thing, also after a reload. A box that scrolls says what it is with `data-keeps`. The
 * page can be of any kind, so one with cards needs nothing else.
 */
export function useScene(
  page: RefObject<HTMLElement | null>,
  way: WayBack,
  /** `part` is what they chose there. */
  { step, place, part }: { step: string; place: Place; part: string | undefined },
) {
  useLayoutEffect(() => {
    const at = page.current!;
    const { before, now } = way.scene(step, place);
    const stop = before && restore(at, before);
    function scrolled({ target }: Event) {
      if (!(target instanceof HTMLElement) || !target.dataset["keeps"]) return;
      now.tops[target.dataset["keeps"]] = target.scrollTop;
    }
    const chosen = ({ target }: Event) =>
      void (now.focus = nameOf((target as Element).closest(spots)) ?? undefined);
    const keep = () => way.save(step);
    at.addEventListener("scroll", scrolled, true);
    at.addEventListener("focusin", chosen);
    // Safari gives a link that somebody presses no focus.
    at.addEventListener("click", chosen, true);
    window.addEventListener("pagehide", keep);
    return () => {
      stop?.();
      at.removeEventListener("scroll", scrolled, true);
      at.removeEventListener("focusin", chosen);
      at.removeEventListener("click", chosen, true);
      window.removeEventListener("pagehide", keep);
      keep();
    };
  }, [page, way, step, place]);
  useLayoutEffect(() => way.choose(step, part));
}

/** Its lists come one after the other, so it tries again until somebody does something. */
function restore(page: HTMLElement, { tops, focus }: Scene) {
  const left = new Map(Object.entries(tops).filter(([, top]) => top > 0));
  let isFocused = !focus;
  const ends = performance.now() + PATIENCE;
  let frame = 0;
  function go() {
    for (const [name, top] of left) {
      const box = page.querySelector(`[data-keeps="${name}"]`);
      if (box) box.scrollTop = top;
      if (box && Math.abs(box.scrollTop - top) < 1) left.delete(name);
    }
    const found =
      !isFocused &&
      [...page.querySelectorAll<HTMLElement>(spots)].find((it) => nameOf(it) === focus);
    if (found) {
      goOnHere(found);
      isFocused = true;
    }
    if ((left.size || !isFocused) && performance.now() < ends) frame = requestAnimationFrame(go);
  }
  const stop = () => {
    cancelAnimationFrame(frame);
    for (const name of acts) window.removeEventListener(name, stop, true);
  };
  const acts = ["keydown", "pointerdown", "wheel"];
  for (const name of acts) window.addEventListener(name, stop, true);
  go();
  return stop;
}

import { useEffect, type RefObject } from "react";

/**
 * Says in `--keyboard` how much of the page the keyboard of a phone lies over, for the window around
 * this element. The height of the page does not change with it.
 */
export function useKeyboardRoom(inside: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const window = inside.current?.closest<HTMLElement>('[role="dialog"]');
    const { visualViewport: seen } = globalThis;
    if (!window || !seen) return;
    const fit = () => {
      // Whoever looks closer sees less as well, and no keyboard is there.
      const covered = seen.scale === 1 ? innerHeight - seen.height - seen.offsetTop : 0;
      window.style.setProperty("--keyboard", `${String(Math.max(0, Math.round(covered)))}px`);
    };
    fit();
    seen.addEventListener("resize", fit);
    seen.addEventListener("scroll", fit);
    return () => {
      seen.removeEventListener("resize", fit);
      seen.removeEventListener("scroll", fit);
    };
  }, [inside]);
}

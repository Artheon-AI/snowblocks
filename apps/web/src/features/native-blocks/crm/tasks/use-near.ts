import { useEffect, useState, type RefObject } from "react";

/** So long a pointer that rests on a line can still be about to press. */
const RESTS = 3000;
/** The press of a finger ends in a click a moment later. */
const LIFTS = 500;

/**
 * Whether a pointer is on a line in `box` and may be about to press it. Meanwhile no line moves
 * under it. One that only lies there holds nothing, so what others change shows within seconds.
 */
export function useNear(box: RefObject<HTMLElement | null>) {
  const [isNear, setNear] = useState(false);
  useEffect(() => {
    const at = box.current!;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const end = () => {
      clearTimeout(timer);
      setNear(false);
    };
    const hold = (time: number) => {
      clearTimeout(timer);
      timer = setTimeout(end, time);
      setNear(true);
    };
    const isOnLine = ({ target }: Event) =>
      target instanceof Element && !!target.closest("[data-task]");
    const moved = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      if (isOnLine(event)) hold(RESTS);
      else end();
    };
    const pressed = (event: PointerEvent) => isOnLine(event) && hold(RESTS);
    const lifted = (event: PointerEvent) => event.pointerType === "touch" && hold(LIFTS);
    // A finger that is lifted leaves as well, before its click.
    const left = (event: PointerEvent) => event.pointerType !== "touch" && end();
    at.addEventListener("pointermove", moved);
    at.addEventListener("pointerdown", pressed);
    at.addEventListener("pointerup", lifted);
    at.addEventListener("pointercancel", end);
    at.addEventListener("pointerleave", left);
    return () => {
      clearTimeout(timer);
      at.removeEventListener("pointermove", moved);
      at.removeEventListener("pointerdown", pressed);
      at.removeEventListener("pointerup", lifted);
      at.removeEventListener("pointercancel", end);
      at.removeEventListener("pointerleave", left);
    };
  }, [box]);
  return isNear;
}

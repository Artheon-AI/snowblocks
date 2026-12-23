import { act } from "@testing-library/react";
import type { DetachedWindowAPI } from "happy-dom";

/** Make the window this wide. A phone is about 390. */
export function wide(width: number) {
  const { happyDOM } = window as unknown as { happyDOM: DetachedWindowAPI };
  act(() => {
    // It notes what a media query matches only once something was resized.
    window.dispatchEvent(new Event("resize"));
    happyDOM.setViewport({ width });
  });
}

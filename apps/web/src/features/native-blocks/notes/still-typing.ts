import { useRef, type FocusEvent, type KeyboardEvent } from "react";

import { continueHere } from "@/lib/focus";
import { isTyping } from "@/lib/keys";

/** Follows whether somebody is writing in a note that a colleague can take away meanwhile. */
export function useWriting() {
  const isWriting = useRef(false);
  return {
    follow: {
      onFocus: ({ nativeEvent }: FocusEvent) => void (isWriting.current = isTyping(nativeEvent)),
      onBlur: () => void (isWriting.current = false),
    },
    /** Whether they were, once for each time. */
    wasWriting: () => {
      const was = isWriting.current;
      isWriting.current = false;
      return was;
    },
  };
}

/**
 * Where the note was. Whoever wrote in it may still be typing, so the keyboard stays here, and
 * their letters are no keys of the page.
 */
export function useStillTyping<E extends HTMLElement>() {
  const box = useRef<E>(null);
  const isHeld = useRef(false);
  return {
    box,
    hold: () => {
      continueHere(box.current);
      isHeld.current = document.activeElement === box.current;
    },
    letters: {
      onBlur: ({ target, currentTarget }: FocusEvent) => {
        if (target === currentTarget) isHeld.current = false;
      },
      onKeyDown: (event: KeyboardEvent) => {
        const isLetter = event.key.length === 1 && !event.metaKey && !event.ctrlKey;
        if (isHeld.current && isLetter && event.target === event.currentTarget)
          event.stopPropagation();
      },
    },
  };
}

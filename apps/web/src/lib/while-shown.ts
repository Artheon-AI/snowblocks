import { useCallback, useEffect, useRef } from "react";

/**
 * Runs what an answer asks for only while the component that asked is on screen.
 * An answer can arrive later, when another account or membership took its place.
 */
export function useWhileShown() {
  const shown = useRef(false);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);
  return useCallback((act: () => void) => {
    if (shown.current) act();
  }, []);
}

import { useSyncExternalStore } from "react";

/** The same width as `sm:` in the styles. */
const wide = matchMedia("(min-width: 40rem)");
function subscribe(changed: () => void) {
  wide.addEventListener("change", changed);
  return () => wide.removeEventListener("change", changed);
}
/** Whether this is a phone, or a window as narrow as one. */
export const useNarrow = () => useSyncExternalStore(subscribe, () => !wide.matches);

// PROTOTYPE ONLY. shadcn's sidebar asks this to decide whether to become a drawer. Here the answer
// comes from the prototype's device, not the window, so a phone-sized box in a wide window counts.
import { useDevice } from "../nav";

export function useIsMobile() {
  return useDevice() === "phone";
}

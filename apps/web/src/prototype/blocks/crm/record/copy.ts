// PROTOTYPE ONLY. Something goes to the clipboard, and says so.
import { toast } from "sonner";

export function copyText(text: string, said: string): void {
  // The prototype runs in a frame, where the clipboard may be refused.
  void navigator.clipboard?.writeText(text).catch(() => undefined);
  toast(said, { id: "copied" });
}

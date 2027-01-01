import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useState } from "react";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

/** Whether something on this page would ask before a reload takes it. */
const isHeld = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

/** The window of the app closes without a word to the page, so it asks here what a browser asks. */
export function AskBeforeClosing() {
  const [isAsking, ask] = useState(false);
  useEffect(() => {
    let isOver = false;
    let stop: (() => void) | undefined;
    const beforeClosing = (event: { preventDefault(): void }) => {
      if (!isHeld()) return;
      event.preventDefault();
      ask(true);
    };
    window.addEventListener("snowblocks-quit", beforeClosing);
    const listen = async () => {
      // Without a reason to ask it closes as soon as this has answered.
      stop = await getCurrentWindow().onCloseRequested(beforeClosing);
      if (isOver) stop();
    };
    // Where nobody can ask, the window closes as it always did.
    listen().catch(() => undefined);
    return () => {
      isOver = true;
      window.removeEventListener("snowblocks-quit", beforeClosing);
      stop?.();
    };
  }, []);
  return (
    <AlertDialog open={isAsking} onOpenChange={ask}>
      <AlertDialogContent>
        <AlertDialogTitle>Close Snowblocks?</AlertDialogTitle>
        <AlertDialogDescription>
          Something is not saved yet. It is lost if you close Snowblocks now.
        </AlertDialogDescription>
        <div className="mt-2 flex justify-end gap-2">
          <AlertDialogCancel
            render={<Button variant="outline" className="max-sm:h-11 max-sm:flex-1" />}
          >
            Keep it open
          </AlertDialogCancel>
          <Button
            variant="destructive"
            className="max-sm:h-11 max-sm:flex-1"
            onClick={() => void getCurrentWindow().destroy()}
          >
            Close
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

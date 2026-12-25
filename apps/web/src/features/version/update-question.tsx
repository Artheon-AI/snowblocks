import { useState } from "react";

import { heldUp } from "@/components/field";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { Problem } from "@/lib/api";

/** Asked once, because nobody can use Snowblocks for a while. */
export function UpdateQuestion({
  open,
  close,
  version,
  update,
}: {
  open: boolean;
  close: () => void;
  version: string;
  /** Says why nobody was asked for the update, if so. */
  update: () => Promise<Problem | undefined>;
}) {
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  async function confirm() {
    if (pending) return;
    setPending(true);
    setFailure("");
    const why = await update();
    setPending(false);
    if (!why) return close();
    setFailure(
      heldUp[why] ??
        (why === "forbidden"
          ? "Only an administrator can update Snowblocks."
          : why === "no_updater"
            ? "Nothing on the server can update Snowblocks. Ask the person who runs it."
            : "Could not confirm that the update began. Try again."),
    );
  }
  return (
    <AlertDialog
      open={open}
      onOpenChange={(value) => {
        if (value || pending) return;
        setFailure("");
        close();
      }}
    >
      <AlertDialogContent>
        <AlertDialogTitle>Update to {version}?</AlertDialogTitle>
        <AlertDialogDescription>
          Nobody can use Snowblocks for about a minute. If the update doesn’t work, this version
          comes back with your data.
        </AlertDialogDescription>
        {failure && (
          <p role="alert" className="text-pretty text-destructive">
            {failure}
          </p>
        )}
        <div className="mt-2 flex justify-end gap-2">
          <AlertDialogCancel
            disabled={pending}
            render={<Button variant="outline" className="max-sm:h-11 max-sm:flex-1" />}
          >
            Cancel
          </AlertDialogCancel>
          <Button
            className="max-sm:h-11 max-sm:flex-1"
            disabled={pending}
            focusableWhenDisabled
            onClick={() => void confirm()}
          >
            {pending ? "Updating…" : "Update"}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

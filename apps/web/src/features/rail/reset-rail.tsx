import {
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

/** Asks before all that a person did to their rail goes. */
export function ResetRail({
  reset,
  finalFocus,
}: {
  reset: () => void;
  finalFocus: () => HTMLElement | false | null;
}) {
  return (
    <AlertDialogContent finalFocus={finalFocus}>
      <AlertDialogTitle>Reset your rail?</AlertDialogTitle>
      <AlertDialogDescription>
        Blocks you took off come back, your folders go, and all blocks return to the order they were
        added in, with your personal ones at the end. This only changes your own rail, on all your
        devices.
      </AlertDialogDescription>
      <div className="mt-2 flex justify-end gap-2">
        <AlertDialogCancel
          render={<Button variant="outline" className="max-sm:h-11 max-sm:flex-1" />}
        >
          Cancel
        </AlertDialogCancel>
        <Button variant="destructive" className="max-sm:h-11 max-sm:flex-1" onClick={reset}>
          Reset
        </Button>
      </div>
    </AlertDialogContent>
  );
}

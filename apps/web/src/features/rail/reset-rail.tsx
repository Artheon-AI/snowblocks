import {
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

/** Asks before all of a person's folders and their order go. */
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
        Your folders go, and the blocks return to the order they were added in. This is so on all
        your devices. Nobody else’s rail changes.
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

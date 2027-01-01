import type { components } from "@snowblocks/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Losing } from "@/sync/losing";
import { countWritings } from "@/sync/records/writings";

/**
 * Signing out takes along the notes of this person that wait on this device, so it asks first if
 * there are any. What others wrote here is not theirs to hear of.
 */
export function useSigningOut(actor: components["schemas"]["AccountContext"], signOut: () => void) {
  const cache = useQueryClient();
  const [isAsking, setAsking] = useState(false);
  return {
    ask: () => (countWritings(actor) ? setAsking(true) : signOut()),
    question: (
      <AlertDialog open={isAsking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogTitle>Log out?</AlertDialogTitle>
          <Losing {...{ cache, actor }} />
          <div className="mt-2 flex justify-end gap-2">
            <AlertDialogCancel
              render={<Button variant="outline" className="max-sm:h-11 max-sm:flex-1" />}
            >
              Cancel
            </AlertDialogCancel>
            <Button
              variant="destructive"
              className="max-sm:h-11 max-sm:flex-1"
              onClick={() => {
                setAsking(false);
                signOut();
              }}
            >
              Log out
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    ),
  };
}

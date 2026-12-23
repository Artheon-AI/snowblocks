import type { components } from "@snowblocks/api-client";
import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import type { Navigation } from "@/features/tabs/use-navigation";

/**
 * Tells someone that a workspace was handed to them. Nobody else says so: their page only
 * gets more buttons. It follows from the role this device saw last, so it also waits for
 * someone who was away, and goes when the ownership does.
 */
export function OwnerNotice({
  workspace: { name, role },
  nav: { role: known, note },
  leave,
}: {
  workspace: components["schemas"]["Workspace"];
  nav: Pick<Navigation, "role" | "note">;
  /** Take the keyboard before the button goes. */
  leave: () => void;
}) {
  const told = role !== "owner" || !known || known === "owner";
  useEffect(() => {
    if (told && known !== role) note({ role });
  });
  return (
    <div role="status">
      {!told && (
        <div className="flex items-center justify-between gap-3 border-b border-hair bg-(--wash) py-(--space-1-5) pr-(--space-2) pl-(--space-4)">
          <p className="min-w-0 text-pretty wrap-anywhere">
            You are now the Owner of {name}. Only you can appoint Admins, hand it over or delete it.
          </p>
          <Button
            variant="outline"
            className="shrink-0 max-sm:h-11"
            onClick={() => {
              leave();
              note({ role });
            }}
          >
            OK
          </Button>
        </div>
      )}
    </div>
  );
}

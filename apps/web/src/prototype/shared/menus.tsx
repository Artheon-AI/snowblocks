// PROTOTYPE ONLY. The notices that stand above a page: no connection, and a workspace that was
// handed to you.
import { useState } from "react";

import { useOnline, useWorkspace } from "../nav";
import { setTweak, useTweak } from "../tweaks";
import { Button } from "../ui/button";

const NOTICE =
  "flex shrink-0 items-center justify-between gap-3 border-b border-hair bg-(--wash) py-(--space-1-5) pr-(--space-2) pl-(--space-4)";

/**
 * Stands above the page when the instance cannot be reached. What is on screen stays readable,
 * and the person decides whether that is good enough.
 */
export function StaleNotice() {
  const online = useOnline();
  const [checking, setChecking] = useState(false);
  if (online) return null;
  return (
    <div className={NOTICE}>
      <p role="alert" className="flex min-w-0 items-center gap-2.5 text-pretty">
        <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-mark-amber" />
        Could not check for changes. What you see may be out of date.
      </p>
      <Button
        variant="outline"
        disabled={checking}
        onClick={() => {
          setChecking(true);
          window.setTimeout(() => {
            setChecking(false);
            setTweak("conn", "online");
          }, 900);
        }}
      >
        Retry
      </Button>
    </div>
  );
}

/** Tells someone that a workspace was handed to them. Nobody else says so. */
export function OwnerNotice() {
  const handed = useTweak("role") === "handed";
  const { workspace } = useWorkspace();
  if (!handed) return null;
  return (
    <div role="status" className={NOTICE}>
      <p className="min-w-0 text-pretty wrap-anywhere">
        You are now the Owner of {workspace.name}. Only you can appoint Admins, hand it over or
        delete it.
      </p>
      <Button variant="outline" onClick={() => setTweak("role", "owner")}>
        OK
      </Button>
    </div>
  );
}

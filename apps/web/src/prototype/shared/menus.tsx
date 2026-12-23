// PROTOTYPE ONLY. The connection notice.
import { RefreshCw, WifiOff } from "lucide-react";
import { useState } from "react";

import { useOnline, useWorkspace } from "../nav";
import { setTweak } from "../tweaks";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";

/**
 * Shown across the top when the instance cannot be reached. The shell owns connection status:
 * what is on screen stays readable, changes wait, and other instances keep working.
 */
export function ConnectionBanner() {
  const online = useOnline();
  const { instance } = useWorkspace();
  const [retrying, setRetrying] = useState(false);
  if (online) return null;
  return (
    <div
      role="status"
      className="flex min-h-(--ctl-lg) shrink-0 items-center gap-2 border-b bg-warning/12 px-3 py-(--space-1-5) text-sm"
    >
      <WifiOff className="size-4 shrink-0 text-warning" />
      <span className="min-w-0">
        <span className="font-medium">Can't reach {instance.host}.</span>{" "}
        <span className="text-muted-foreground">
          You are looking at what loaded 2 minutes ago. Changes wait until it is back.
        </span>
      </span>
      <Button
        size="xs"
        variant="outline"
        className="ml-auto shrink-0"
        disabled={retrying}
        onClick={() => {
          setRetrying(true);
          window.setTimeout(() => {
            setRetrying(false);
            setTweak("conn", "online");
          }, 900);
        }}
      >
        {retrying ? <Spinner data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
        Try again
      </Button>
    </div>
  );
}

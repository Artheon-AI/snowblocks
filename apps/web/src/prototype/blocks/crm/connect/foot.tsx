// PROTOTYPE ONLY. The account the CRM reads, at the foot of its page list: whose it is, whether it
// works, and one click to change it. The tweak "Your account in the CRM" can take it away.
import { Plug, TriangleAlert } from "lucide-react";

import { cn } from "@/lib/utils";

import { openSettings } from "../../../nav";
import { useTweak } from "../../../tweaks";
import { ConnectionIcon, IN_CRM } from "./parts";
import { useConnections, useCrmAccount } from "./store";

export function CrmAccount() {
  const shown = useTweak("crmAccount") === "foot";
  const account = useCrmAccount();
  const { reading } = useConnections();
  if (!shown) return null;
  const lost = account?.state === "lost";
  const busy = reading && !reading.finished;
  return (
    <div className="border-t border-hair p-2">
      <button
        type="button"
        onClick={() => openSettings(IN_CRM)}
        title="Connections of the CRM"
        className={cn(
          "flex min-h-(--row-h) w-full min-w-0 items-center gap-2 rounded-lg px-2 text-left text-sm text-text-2 hover:bg-(--wash-hover) hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
        )}
      >
        {account ? (
          <ConnectionIcon app={account.app} size="xs" className="-ml-0.5" />
        ) : (
          <Plug aria-hidden className="size-4 shrink-0 text-icon" />
        )}
        <span className="min-w-0 flex-1 truncate">
          {account ? account.name : "No mail connected"}
        </span>
        {busy && <span className="shrink-0 text-xs tabular-nums">{reading.done} %</span>}
        {lost && (
          <TriangleAlert aria-label="Connect again" className="size-4 shrink-0 text-accent-ink" />
        )}
      </button>
    </div>
  );
}

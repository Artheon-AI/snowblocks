// PROTOTYPE ONLY. The page of an external block. An external block always opens outside
// Snowblocks, so its page is one button and a line on how it is connected.
import { cn } from "@/lib/utils";

import type { Block } from "../data";
import { handOff, openSettings, useDevice } from "../nav";
import { PageHeader } from "../shared/content";
import { BlockIcon, OpensOutside } from "../shared/identity";
import { Button } from "../ui/button";

const STATUS = {
  connected: { label: "Connected", dot: "bg-mark-green" },
  expired: { label: "Connection expired", dot: "bg-mark-amber" },
  "not-connected": { label: "Not connected", dot: "bg-muted-foreground/40" },
} as const;

export default function ExternalPage({ block }: { block: Block }) {
  const device = useDevice();
  const app = block.external;
  const where =
    device === "phone"
      ? app?.phoneApp
        ? `the ${block.name} app`
        : "your phone's browser"
      : "your browser";
  return (
    <>
      <PageHeader title={block.name} icon={<BlockIcon block={block} />} />
      <div className="flex min-h-0 flex-1 overflow-y-auto">
        <div className="m-auto flex w-full max-w-sm flex-col items-center gap-4 px-6 pt-10 pb-[14vh]">
          <div className="surface-card flex w-full flex-col gap-5 rounded-2xl p-5">
            <div className="flex items-center gap-3">
              <BlockIcon block={block} variant="tile" size="lg" />
              <div className="flex min-w-0 flex-col gap-0.5">
                <h2 className="type-title text-base">{block.name}</h2>
                <p className="text-sm text-pretty text-muted-foreground">
                  {block.about} It opens in {where}.
                </p>
              </div>
            </div>
            <Button size="lg" onClick={() => handOff(block)}>
              Open {block.name}
              <OpensOutside className="text-current" />
            </Button>
          </div>
          {app && (
            <p className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <span
                  aria-hidden
                  className={cn("size-1.5 shrink-0 rounded-full", STATUS[app.status].dot)}
                />
                {STATUS[app.status].label}
              </span>
              {app.status === "connected" ? (
                <span className="truncate">{app.account}</span>
              ) : (
                <button
                  type="button"
                  onClick={() => openSettings("workspace/connections")}
                  className="rounded-sm font-medium text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {app.status === "expired" ? "Reconnect" : "Connect"}
                </button>
              )}
            </p>
          )}
        </div>
      </div>
    </>
  );
}

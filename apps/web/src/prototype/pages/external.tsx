// PROTOTYPE ONLY. The page of an external block. An external block always opens outside
// Snowblocks, so its page is one card: what it is, a button that opens it, and for whoever manages
// the workspace the ways to change it. Under the card stands how it is connected, which is planned.
import { Pencil, Trash2 } from "lucide-react";
import { useId } from "react";

import { cn } from "@/lib/utils";

import type { Block } from "../data";
import { addressOf, handOff, openOverlay, openSettings, useDevice, useManages } from "../nav";
import { ShellHeader } from "../shared/content";
import { BlockIcon, OpensOutside } from "../shared/identity";
import { useTweak } from "../tweaks";
import { Button } from "../ui/button";

const STATUS = {
  connected: { label: "Connected", dot: "bg-mark-green" },
  expired: { label: "Connection expired", dot: "bg-mark-amber" },
  "not-connected": { label: "Not connected", dot: "bg-text-3" },
} as const;

export default function ExternalPage({ block }: { block: Block }) {
  const manages = useManages();
  const desktop = useTweak("host") === "app";
  // At the top of a phone it is the title already.
  const Name = useDevice() === "phone" ? "p" : "h2";
  const help = useId();
  const app = block.external;
  return (
    <>
      <ShellHeader title={block.name} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex min-h-full">
          <div className="m-auto flex w-full max-w-sm flex-col items-center gap-5 px-6 pt-10 pb-[14vh]">
            <div className="surface-card flex w-full flex-col gap-5 rounded-2xl p-5">
              <div className="flex items-center gap-3">
                <BlockIcon block={block} variant="tile" size="lg" />
                <div className="min-w-0 flex-1">
                  <Name className="type-title text-base wrap-anywhere">{block.name}</Name>
                  <p className="font-mono text-xs wrap-anywhere text-text-2">{addressOf(block)}</p>
                </div>
              </div>
              <div className="flex gap-2">
                <Button
                  size="lg"
                  aria-describedby={help}
                  className="w-0 flex-1"
                  onClick={() => handOff(block)}
                >
                  <span className="truncate">Open {block.name}</span>
                  <OpensOutside className="text-current" />
                </Button>
                {manages && (
                  <>
                    <Button
                      variant="outline"
                      size="icon-lg"
                      aria-label="Edit"
                      title="Edit"
                      className="text-icon hover:text-foreground"
                      onClick={() => openOverlay(`edit-block:${block.id}`)}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      variant="outline"
                      size="icon-lg"
                      aria-label="Remove"
                      title="Remove"
                      className="text-icon hover:text-foreground"
                      onClick={() => openOverlay(`remove-block:${block.id}`)}
                    >
                      <Trash2 />
                    </Button>
                  </>
                )}
              </div>
              <p id={help} className="sr-only">
                Opens {desktop ? "in your browser" : "in a new tab"}.
              </p>
            </div>
            {app && (
              <p className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-text-2">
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
                  manages && (
                    <button
                      type="button"
                      onClick={() => openSettings("workspace/connections")}
                      className="font-medium text-foreground underline-offset-4 hover:underline"
                    >
                      {app.status === "expired" ? "Reconnect" : "Connect"}
                    </button>
                  )
                )}
              </p>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

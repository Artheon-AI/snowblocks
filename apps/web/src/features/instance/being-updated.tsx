import type { SnowblocksApiClient } from "@snowblocks/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { useDesktop } from "@/lib/desktop";
import { useAfterUpdate, useUpdating } from "@/lib/updating";
import { isInUse } from "@/sync/unsaved";
import { askRestAgain } from "./queries";

/** How long it says that Snowblocks is back. */
const BACK = 4000;

/**
 * Says over every page and window that Snowblocks is away and comes back by itself, and leaves all
 * of it as it is. Then a page in a browser loads what the new version has, once nobody loses
 * anything by that. The app brings its own pages, so it only reads again what they show.
 */
export function BeingUpdated({ client }: { client: SnowblocksApiClient }) {
  const cache = useQueryClient();
  const inBrowser = !useDesktop();
  const updating = useUpdating(client);
  const [back, setBack] = useState(false);
  const [old, setOld] = useState(false);
  useAfterUpdate(client, () => {
    setBack(true);
    setOld(inBrowser);
    void askRestAgain(cache);
  });
  useEffect(() => {
    if (!back) return;
    const timer = setTimeout(() => setBack(false), BACK);
    return () => clearTimeout(timer);
  }, [back]);
  useEffect(() => {
    if (!old || updating) return;
    const timer = setInterval(() => {
      if (!isInUse(cache)) window.location.reload();
    }, 500);
    return () => clearInterval(timer);
  }, [old, updating, cache]);
  return createPortal(
    <div
      role="status"
      // A window hides everything beside it from a screen reader, except what has this.
      aria-live="polite"
      className="pointer-events-none fixed inset-x-2 bottom-2 z-60 sm:right-auto sm:bottom-[calc(var(--inset)+1rem)] sm:left-[calc(var(--inset)+1rem)] sm:w-88"
    >
      {updating ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-hair-2 bg-popover p-3 shadow-(--sh-toast)">
          <LoaderCircle aria-hidden className="mt-0.5 size-4 shrink-0 animate-spin text-icon" />
          <div className="flex flex-col gap-0.5">
            <p className="font-medium">Snowblocks is being updated</p>
            <p className="text-pretty text-text-2">
              It is back in about a minute. Nothing here is lost.
            </p>
          </div>
        </div>
      ) : (
        back && (
          <p className="rounded-xl border border-hair-2 bg-popover p-3 font-medium shadow-(--sh-toast)">
            Snowblocks is back
          </p>
        )
      )}
    </div>,
    document.body,
  );
}

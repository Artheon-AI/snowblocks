import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { UpdateApp } from "@/components/update-app";
import { inText, type Desktop, type TooOldSide } from "@/lib/desktop";
import { Losing } from "@/sync/losing";

/** One side is too old for the other. Nothing about a person is sent until it is updated. */
export function TooOld({ desktop, side }: { desktop: Desktop; side: TooOldSide }) {
  const app = side === "client_too_old";
  return (
    <div className="flex flex-col gap-3">
      <h2 className="type-title text-lg">
        {app ? "This app is too old for this instance" : "This instance is too old for this app"}
      </h2>
      <p className="text-pretty text-text-2">
        {app
          ? "Until the app is updated, it doesn’t sign in or save anything here."
          : "Ask an administrator of the instance to update it, then select Retry. Until then the app doesn’t sign in or save anything here."}
      </p>
      {app && <Losing cache={desktop.connections.map((one) => desktop.sessionOf(one).cache)} />}
      {app && <UpdateApp />}
    </div>
  );
}

/**
 * One thing that someone asked for is unknown to an older server. Everything else works.
 * They may have asked in a window over the page, so this lies above those and leaves them open.
 */
export function NeedsNewerServer({ host, dismiss }: { host: string; dismiss: () => void }) {
  return createPortal(
    <div
      role="status"
      className="pointer-events-none fixed inset-x-2 bottom-2 z-60 sm:right-auto sm:bottom-[calc(var(--inset)+1rem)] sm:left-[calc(var(--inset)+1rem)] sm:w-88"
    >
      <section
        aria-label="Needs a newer server"
        className="pointer-events-auto flex flex-col gap-2 rounded-xl border border-hair-2 bg-popover p-3 shadow-(--sh-toast)"
      >
        <div className="flex flex-col gap-0.5">
          <p className="font-medium">This needs a newer server</p>
          <p className="text-pretty wrap-anywhere text-text-2">
            Nothing was changed. An administrator of {inText(host)} can update it. Everything else
            works.
          </p>
        </div>
        <div className="flex justify-end">
          <Button variant="ghost" className="max-sm:h-11" onClick={dismiss}>
            Dismiss
          </Button>
        </div>
      </section>
    </div>,
    document.body,
  );
}

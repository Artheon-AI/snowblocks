// PROTOTYPE ONLY. What needs the person after a save went wrong, wherever they are now. A save that
// goes well says nothing. In the States panel one of them can be shown.
import type { ReactNode } from "react";

import { openOverlay, openSettings, useAdministrator, useWorkspace } from "../nav";
import { setTweak, useTweak } from "../tweaks";
import { Button } from "../ui/button";

const dismiss = () => setTweak("notice", "none");

function Notice({
  title,
  text,
  action,
  run,
  close = "Dismiss",
}: {
  title: string;
  text: ReactNode;
  action?: string;
  run?: () => void;
  close?: string;
}) {
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-2 rounded-xl border border-hair-2 bg-popover p-3 shadow-(--sh-toast)"
    >
      <div className="flex flex-col gap-0.5">
        <p className="font-medium wrap-anywhere">{title}</p>
        <p className="text-pretty wrap-anywhere text-text-2">{text}</p>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={dismiss}>
          {close}
        </Button>
        {action && (
          <Button
            variant="outline"
            onClick={() => {
              dismiss();
              run?.();
            }}
          >
            {action}
          </Button>
        )}
      </div>
    </section>
  );
}

export function Notices() {
  const kind = useTweak("notice");
  const { workspace, instance } = useWorkspace();
  const administrator = useAdministrator();
  if (kind === "none") return null;
  return (
    <div
      role="status"
      className="absolute inset-x-2 bottom-2 z-30 text-sm sm:right-[calc(var(--inset)+1rem)] sm:bottom-[calc(var(--inset)+1rem)] sm:left-auto sm:w-88"
    >
      {/* Once for each version, and only for somebody who can do something about it. */}
      {kind === "update" && administrator && (
        <Notice
          title="Snowblocks 1.1.0 is available"
          text="Update when it suits you. It takes about a minute."
          close="Not now"
          action="Open settings"
          run={() => {
            setTweak("version", "new");
            openSettings("instance/version");
          }}
        />
      )}
      {kind === "refused" && (
        <Notice
          title="Your changes to Stripe were not saved"
          text="The block changed before this was saved."
          close="Discard"
          action="Review"
          run={() => openOverlay("edit-block:stripe")}
        />
      )}
      {kind === "unknown" && (
        <Notice
          title="Could not confirm your changes to Stripe"
          text="Try again. It won’t undo anything newer."
          action="Try again"
        />
      )}
      {kind === "rail" && (
        <Notice
          title="Your last change to your rail was not saved"
          text="You changed the same thing on another device, and that is what was kept."
        />
      )}
      {kind === "restored" && (
        <Notice
          title={`${workspace.name} was restored`}
          text="It is back at an earlier state, so some of the latest changes are gone."
        />
      )}
      {kind === "old" && (
        <Notice
          title="This needs a newer server"
          text={`Nothing was changed. An administrator of ${instance.host} can update it. Everything else works.`}
        />
      )}
    </div>
  );
}

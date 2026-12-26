import { LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";

import { CopyButton } from "@/components/copy";
import { OutsideLink } from "@/components/outside";
import { Button } from "@/components/ui/button";
import { host, type AppUpdate } from "@/lib/desktop";

/**
 * Gets the newest version of the desktop app where this one is too old to go on. It looks once,
 * and again whenever somebody tries again what did not work, which shows it anew. The app forgets
 * unfinished changes when it restarts, so `Losing` belongs beside this.
 */
export function UpdateApp() {
  const [update, setUpdate] = useState<AppUpdate>();
  const [restarting, setRestarting] = useState(false);
  useEffect(() => {
    let shown = true;
    host.getUpdate().then(
      (found) => shown && setUpdate(found),
      () => shown && setUpdate({ state: "failed", message: "The app could not look for one." }),
    );
    return () => {
      shown = false;
    };
  }, []);

  if (!update)
    return (
      <p role="status" className="flex items-center gap-2 text-text-2">
        <LoaderCircle aria-hidden className="size-4 shrink-0 animate-spin" />
        Getting the newest version of the app…
      </p>
    );
  switch (update.state) {
    case "ready":
      return (
        <div className="flex flex-col gap-3">
          <p role="status">Version {update.version} of the app is ready.</p>
          <Button
            className="max-sm:h-11"
            disabled={restarting}
            focusableWhenDisabled
            onClick={() => {
              setRestarting(true);
              host.restartToUpdate().catch(() => setRestarting(false));
            }}
          >
            {restarting ? "Restarting…" : "Restart the app"}
          </Button>
        </div>
      );
    case "current":
      return (
        <p role="status" className="text-pretty">
          There is no newer version of the app yet. Try again later.
        </p>
      );
    case "by_hand":
      return update.command ? (
        <div className="flex flex-col gap-2">
          <p className="text-pretty">
            Homebrew installed this app. Run this in a terminal, then open the app again.
          </p>
          <div className="flex items-center gap-2 rounded-lg bg-secondary py-1.5 pr-1.5 pl-2.5">
            <code className="min-w-0 flex-1 text-sm wrap-anywhere">{update.command}</code>
            <CopyButton text={update.command} what="the command" />
          </div>
        </div>
      ) : (
        <p className="text-pretty">
          <OutsideLink href={update.page} className="text-foreground underline">
            Download the app
          </OutsideLink>{" "}
          and put it in place of this one.
        </p>
      );
    case "failed":
      return (
        <p role="alert" className="text-pretty wrap-anywhere text-destructive">
          The newest version of the app didn’t arrive. {update.message}
        </p>
      );
  }
}

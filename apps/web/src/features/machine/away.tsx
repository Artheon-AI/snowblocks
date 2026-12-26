import { LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";

import { StatusPanel } from "@/components/status-panel";
import { Button } from "@/components/ui/button";
import { UpdateApp } from "@/components/update-app";
import { OtherConnections } from "@/features/connections/connections";
import type { Connection, Desktop } from "@/lib/desktop";
import { describeTrouble } from "@/lib/machine";
import { Losing } from "@/sync/losing";
import { RemoveQuestion } from "./questions";
import { Head } from "./set-up";

/** Longer than it takes, also on a machine that is busy. */
const PATIENCE = { starting: 30_000, updating: 10 * 60_000 };

/** In place of the instance on this machine while that does not run. */
export function Away({ desktop, connection }: { desktop: Desktop; connection: Connection }) {
  const { machine, failure, start, repair, remove } = desktop.own;
  const [pending, setPending] = useState(false);
  const [asking, setAsking] = useState(false);
  const [late, setLate] = useState(false);
  const starting = pending || machine.condition === "starting";
  const updating = !pending && machine.condition === "updating";
  const patience = starting ? PATIENCE.starting : updating ? PATIENCE.updating : undefined;
  useEffect(() => {
    if (!patience) return;
    const timer = setTimeout(() => setLate(true), patience);
    return () => {
      clearTimeout(timer);
      setLate(false);
    };
  }, [patience]);

  async function run(work: () => Promise<void>) {
    if (pending) return;
    setPending(true);
    // What went wrong comes back as `failure`.
    await work().catch(() => undefined);
    setPending(false);
  }
  const waits = pending || (!!patience && !late);
  const stopped = machine.condition === "stopped" && !failure;
  const unfinished = machine.condition === "unfinished" && !failure;
  const trouble = failure ?? (stopped || unfinished ? undefined : machine.trouble);
  const title = waits
    ? updating
      ? "Snowblocks is being updated"
      : "Starting Snowblocks"
    : stopped
      ? "Snowblocks is stopped"
      : unfinished
        ? "A part of Snowblocks is missing"
        : "Snowblocks doesn’t run";
  return (
    <StatusPanel
      header={
        <Head title={title}>
          {!waits &&
            (stopped
              ? "Your data is still on this machine."
              : unfinished
                ? "Your data is still on this machine. The missing part can be put back."
                : undefined)}
        </Head>
      }
    >
      {waits ? (
        <p role="status" className="flex items-center gap-2 text-text-2">
          <LoaderCircle aria-hidden className="size-4 animate-spin" />
          {updating ? "It is back in about a minute." : "This takes a moment."}
        </p>
      ) : (
        <>
          {trouble && (
            <p role="alert" className="text-pretty wrap-anywhere text-destructive">
              {describeTrouble(trouble)}
            </p>
          )}
          {trouble?.error === "newer_version" && (
            <>
              <Losing cache={desktop.connections.map((one) => desktop.sessionOf(one).cache)} />
              <UpdateApp />
            </>
          )}
          <Button
            variant={trouble?.error === "newer_version" ? "outline" : "default"}
            className="max-sm:h-11"
            // Only what is stopped starts as it is. For everything else setup puts it right.
            onClick={() => void run(stopped ? start : repair)}
          >
            {stopped ? "Start" : unfinished ? "Put it back" : "Try again"}
          </Button>
          {!stopped && (
            <Button variant="ghost" className="max-sm:h-11" onClick={() => setAsking(true)}>
              Remove from this machine
            </Button>
          )}
        </>
      )}
      <OtherConnections />
      <RemoveQuestion
        open={asking}
        close={() => setAsking(false)}
        cache={desktop.sessionOf(connection).cache}
        remove={remove}
      />
    </StatusPanel>
  );
}

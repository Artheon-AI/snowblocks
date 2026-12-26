import type { QueryClient } from "@tanstack/react-query";
import { Check, LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { StatusPanel } from "@/components/status-panel";
import { Button } from "@/components/ui/button";
import { UpdateApp } from "@/components/update-app";
import { continueHere } from "@/lib/focus";
import {
  describeTrouble,
  machineHost,
  troubleIn,
  type Machine,
  type Ready,
  type Trouble,
} from "@/lib/machine";
import { cn } from "@/lib/utils";
import { Losing } from "@/sync/losing";

const steps = ["Download the server", "Prepare the database", "Start Snowblocks"];
const pause = (time: number) => new Promise((resolve) => setTimeout(resolve, time));

/**
 * Sets up Snowblocks on this machine, or goes on with a setup that was interrupted. The app does
 * it whether or not this page is there, so whoever comes back sees how far it is.
 */
export function SetUp({
  interrupted,
  look,
  ready,
  back,
  caches,
}: {
  /** Nobody asked for it now. It was begun before, and waits for them to go on. */
  interrupted: boolean;
  look: () => Promise<Machine>;
  /** Fails like `host.connect`. */
  ready: (ready: Ready) => Promise<void>;
  back: (() => void) | undefined;
  /** What this run of the app has of each instance, which a restart of the app forgets. */
  caches: QueryClient[];
}) {
  const [working, setWorking] = useState(!interrupted);
  const [trouble, setTrouble] = useState<Trouble>();
  const [done, setDone] = useState(0);
  const latest = useRef({ look, ready });
  useEffect(() => {
    latest.current = { look, ready };
  });

  useEffect(() => {
    if (!working) return;
    let shown = true;
    const isWorking = async () => {
      const { condition, done } = await latest.current.look();
      if (condition !== "setting_up") return false;
      if (shown) setDone(done);
      return true;
    };
    async function work() {
      try {
        const result = await machineHost.setUp();
        if (!shown) return;
        setDone(steps.length);
        await latest.current.ready(result);
      } catch (error) {
        const why = troubleIn(error);
        if (!shown) return;
        if (why.error === "setup_runs" && (await isWorking())) {
          // This app does it already, since before this page was opened.
          await pause(400);
          if (shown) await work();
          return;
        }
        setTrouble(why);
        setWorking(false);
      }
    }
    void work();
    const timer = setInterval(() => void isWorking(), 400);
    return () => {
      shown = false;
      clearInterval(timer);
    };
  }, [working]);

  if (!working)
    return (
      <StatusPanel
        header={
          <Head
            key="waiting"
            title={trouble ? "Setting up this machine didn’t work" : "Setup isn’t finished"}
          >
            {!trouble && "It goes on where it stopped."}
          </Head>
        }
      >
        {trouble && (
          <p role="alert" className="text-pretty wrap-anywhere text-destructive">
            {describeTrouble(trouble)}
          </p>
        )}
        {trouble?.error === "newer_version" && (
          <>
            <Losing cache={caches} />
            <UpdateApp />
          </>
        )}
        <div className="flex gap-2">
          {back && (
            <Button variant="ghost" className="max-sm:h-11" onClick={back}>
              Back
            </Button>
          )}
          <Button
            variant={trouble?.error === "newer_version" ? "outline" : "default"}
            className="flex-1 max-sm:h-11"
            onClick={() => {
              setTrouble(undefined);
              setDone(0);
              setWorking(true);
            }}
          >
            {trouble ? "Try again" : "Continue"}
          </Button>
        </div>
      </StatusPanel>
    );
  return (
    <StatusPanel
      header={
        <Head key="working" title="Setting up this machine">
          It keeps running in the background and starts when you log in. You can change that in
          Settings.
        </Head>
      }
    >
      <ol className="surface-card flex flex-col gap-3 rounded-xl p-4" aria-live="polite">
        {steps.map((step, index) => (
          <li
            key={step}
            aria-current={index === done ? "step" : undefined}
            className={cn("flex items-center gap-2.5", index > done && "text-text-2")}
          >
            <span className="grid size-4 shrink-0 place-items-center">
              {index < done ? (
                <Check aria-label="Done:" className="size-4 text-success" />
              ) : index === done ? (
                <LoaderCircle aria-hidden className="size-4 animate-spin text-icon" />
              ) : (
                <span aria-hidden className="size-1.5 rounded-full bg-hair-3" />
              )}
            </span>
            {step}
          </li>
        ))}
      </ol>
      {back && (
        <Button variant="ghost" className="self-start max-sm:h-11" onClick={back}>
          Back
        </Button>
      )}
    </StatusPanel>
  );
}

/** Takes the keyboard whenever the page becomes another one. */
export function Head({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="flex flex-col gap-1">
      <h1
        id="status-title"
        ref={continueHere}
        tabIndex={-1}
        className="type-title text-xl outline-none"
      >
        {title}
      </h1>
      {children && <p className="text-pretty text-text-2">{children}</p>}
    </header>
  );
}

import { ChevronRight } from "lucide-react";
import { useState } from "react";

import { StatusPanel } from "@/components/status-panel";
import { Button } from "@/components/ui/button";
import { continueHere } from "@/lib/focus";
import { Address, ways, type ConnectProps, type Way } from "./address";

const here = {
  choice: "On this machine",
  about: "Opens only here, while this machine is on.",
};

/** Asks first where Snowblocks is, then for the way there. */
export function Connect({
  back,
  notice,
  setUp,
  ...props
}: ConnectProps & {
  /** Missing where this machine cannot run it, or does so already. */
  setUp: (() => void) | undefined;
}) {
  const [way, setWay] = useState<Way>();
  const [last, setLast] = useState<Way>();
  const choices = [
    { name: "server" as const, ...ways.server, choose: () => setWay("server") },
    ...(setUp ? [{ name: undefined, ...here, choose: setUp }] : []),
    { name: "existing" as const, ...ways.existing, choose: () => setWay("existing") },
  ];
  if (way)
    return (
      <Address
        {...{ way, ...props }}
        back={() => {
          setLast(way);
          setWay(undefined);
        }}
      />
    );
  return (
    <StatusPanel
      header={
        <header className="flex flex-col gap-1">
          <h1
            id="status-title"
            ref={continueHere}
            tabIndex={-1}
            className="type-title text-xl outline-none"
          >
            {back ? "Connect another Snowblocks" : "Where should Snowblocks run?"}
          </h1>
          {back && <p className="text-pretty text-text-2">It stays separate from the others.</p>}
        </header>
      }
    >
      <p role="status" className="text-pretty wrap-anywhere empty:hidden">
        {notice}
      </p>
      <div className="surface-card flex flex-col divide-y divide-hair overflow-hidden rounded-xl">
        {choices.map(({ name, choice, about, choose }) => (
          <button
            key={choice}
            ref={name && name === last ? focusHere : undefined}
            type="button"
            className="flex min-h-14 items-center gap-3 px-4 py-3 text-left hover:bg-(--wash-hover) focus-visible:-outline-offset-2"
            onClick={choose}
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium">{choice}</span>
              <span className="text-text-2">{about}</span>
            </span>
            <ChevronRight aria-hidden className="size-4 shrink-0 text-icon" />
          </button>
        ))}
      </div>
      {back && (
        <Button variant="ghost" className="self-start max-sm:h-11" onClick={back}>
          Back
        </Button>
      )}
    </StatusPanel>
  );
}

function focusHere(element: HTMLElement | null) {
  element?.focus();
}

import { ChevronRight } from "lucide-react";
import { useState } from "react";

import { StatusPanel } from "@/components/status-panel";
import { Button } from "@/components/ui/button";
import { continueHere } from "@/lib/focus";
import { Address, ways, type ConnectProps, type Way } from "./address";

/** Says first what someone wants, then where. */
export function Connect({ back, notice, ...props }: ConnectProps) {
  const [way, setWay] = useState<Way>();
  const [last, setLast] = useState<Way>();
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
            {back ? "Connect another Snowblocks" : "Welcome to Snowblocks"}
          </h1>
          <p className="text-pretty text-text-2">
            {back
              ? "It gets its own place in this app. Neither one learns of the other."
              : "What do you want to do?"}
          </p>
        </header>
      }
    >
      <p role="status" className="text-pretty wrap-anywhere empty:hidden">
        {notice}
      </p>
      <div className="surface-card flex flex-col divide-y divide-hair overflow-hidden rounded-xl">
        {(Object.keys(ways) as Way[]).map((name) => (
          <button
            key={name}
            ref={name === last ? focusHere : undefined}
            type="button"
            className="flex min-h-14 items-center gap-3 px-4 py-3 text-left hover:bg-(--wash-hover) focus-visible:-outline-offset-2"
            onClick={() => setWay(name)}
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium">{ways[name].title}</span>
              <span className="text-text-2">{ways[name].text}</span>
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

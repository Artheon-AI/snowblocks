import { useState } from "react";

import { Button } from "@/components/ui/button";
import { describeConnection, hostOf, type Desktop } from "@/lib/desktop";
import { useUnsaved } from "@/lib/elsewhere";
import { useWhileShown } from "@/lib/while-shown";

/** Another installation answers where this connection's own was. It got nothing. */
export function Replaced({ desktop, instance }: { desktop: Desktop; instance: string }) {
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  const whileShown = useWhileShown();
  const lost = useUnsaved(desktop.sessionOf(desktop.connection!));
  const known = desktop.connections.find((c) => c.instance === instance);
  async function replace() {
    if (pending) return;
    setPending(true);
    setFailure("");
    try {
      await desktop.replace(desktop.connection!, instance);
    } catch (error) {
      whileShown(() => {
        setFailure(describeConnection(error));
        setPending(false);
      });
    }
  }
  return (
    <div className="flex flex-col gap-3">
      <h2 className="type-title text-lg">Another Snowblocks answers at this address</h2>
      <p className="text-pretty wrap-anywhere text-text-2">
        It isn’t the one you used here, so nothing was sent to it.{" "}
        {known
          ? `You know it at ${hostOf(known)}.`
          : "If yours moved, give it its new address under Connections. If it was set up again, ask whoever runs it whether this is the new one."}
      </p>
      {!known && (
        <>
          <p className="text-text-2">ID of the new one</p>
          <code className="-mt-3 text-sm break-all">{instance}</code>
          <p className="text-pretty text-text-2">
            The new one starts with nothing here, and the app forgets the one you used before.
            {lost && ` You will lose ${lost} not saved yet.`}
          </p>
        </>
      )}
      {failure && (
        <p role="alert" className="text-pretty text-destructive">
          {failure}
        </p>
      )}
      {known ? (
        <Button className="max-sm:h-11" onClick={() => desktop.open(known)}>
          <span className="truncate">Open {hostOf(known)}</span>
        </Button>
      ) : (
        <Button
          className="max-sm:h-11"
          disabled={pending}
          focusableWhenDisabled
          onClick={() => void replace()}
        >
          {pending ? "Connecting…" : "Use the new one"}
        </Button>
      )}
    </div>
  );
}

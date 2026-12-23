import { Input } from "@base-ui/react/input";
import type { SnowblocksApiClient } from "@snowblocks/api-client";
import { useEffect, useMemo, useRef, useState, type ReactNode, type SubmitEvent } from "react";

import { StatusPanel } from "@/components/status-panel";
import { Button } from "@/components/ui/button";
import { createDesktopClient, DesktopContext, host } from "@/lib/desktop";
import { OutsideLink } from "./outside";

const guide = "https://github.com/Artheon-AI/snowblocks#getting-started-macos-and-linux";

/** Chooses the instance before anything else runs, then hosts the shared client. */
export function DesktopApp({
  children,
}: {
  children: (address: string, client: SnowblocksApiClient) => ReactNode;
}) {
  // undefined until the host answers, null before the first choice.
  const [address, setAddress] = useState<string | null>();
  const [choosing, setChoosing] = useState(false);
  useEffect(() => {
    host.connection().then(
      (connection) => setAddress(connection.address),
      () => setAddress(null),
    );
  }, []);
  const desktop = useMemo(
    () =>
      address
        ? {
            address,
            client: createDesktopClient(address),
            change: () => setChoosing(true),
          }
        : null,
    [address],
  );
  if (address === undefined) return <StatusPanel>{null}</StatusPanel>;
  if (!desktop || choosing)
    return (
      <Connect
        current={address}
        back={() => setChoosing(false)}
        connected={(next) => {
          // A page of the previous instance means nothing at the next one.
          if (next !== address) window.history.replaceState(null, "", "/");
          setAddress(next);
          setChoosing(false);
        }}
      />
    );
  return (
    <DesktopContext key={desktop.address} value={desktop}>
      {children(desktop.address, desktop.client)}
    </DesktopContext>
  );
}

function describe(error: unknown) {
  switch (error) {
    case "invalid_address":
      return "Enter only the address, such as https://snowblocks.example.com or 127.0.0.1:3001.";
    case "insecure_address":
      return "Use an https:// address. Only an instance on this computer can use http://.";
    case "not_snowblocks":
      return "Something else answered at this address. Check the address and port.";
    default:
      return "Could not reach this address. Check that the instance is running, then try again.";
  }
}

function Connect({
  current,
  back,
  connected,
}: {
  current: string | null;
  back: () => void;
  connected: (address: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setFailure("");
    try {
      connected(await host.connect(input.current?.value ?? ""));
    } catch (error) {
      setFailure(describe(error));
      setPending(false);
      input.current?.focus();
    }
  }

  return (
    <StatusPanel
      header={
        <header className="flex flex-col gap-1">
          <h1 id="status-title" className="type-title text-xl">
            Connect to Snowblocks
          </h1>
          <p className="text-text-2">Enter the address of the instance you want to use.</p>
        </header>
      }
    >
      <form
        className="surface-card flex flex-col gap-4 rounded-xl p-4"
        onSubmit={(event) => void submit(event)}
      >
        <label className="flex flex-col gap-1.5 font-medium">
          Instance address
          <Input
            ref={input}
            name="address"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            defaultValue={current ?? "http://127.0.0.1:3001"}
            readOnly={pending}
            aria-invalid={!!failure}
            aria-describedby="address-hint"
            className="surface-field h-9 min-w-0 rounded-lg px-2.5 font-normal outline-offset-1 focus-visible:outline-2"
          />
        </label>
        <p id="address-hint" className="-mt-2 text-text-2">
          {failure ? (
            <span role="alert" className="text-destructive">
              {failure}
            </span>
          ) : (
            "An instance on this computer is available while the computer is on. One on a server is always available."
          )}
        </p>
        <div className="flex gap-2">
          {current && (
            <Button type="button" variant="ghost" disabled={pending} onClick={back}>
              Back
            </Button>
          )}
          <Button type="submit" className="flex-1" disabled={pending} focusableWhenDisabled>
            {pending ? "Connecting…" : "Connect"}
          </Button>
        </div>
      </form>
      <p className="text-text-2">
        No instance yet?{" "}
        <OutsideLink className="text-foreground underline" href={guide}>
          Read the setup guide
        </OutsideLink>
      </p>
    </StatusPanel>
  );
}

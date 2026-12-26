import { Input } from "@base-ui/react/input";
import { useRef, useState, type SubmitEvent } from "react";

import { OutsideLink } from "@/components/outside";
import { StatusPanel } from "@/components/status-panel";
import { Button } from "@/components/ui/button";
import { UpdateApp } from "@/components/update-app";
import {
  describeConnection,
  host,
  hostOf,
  inText,
  type Connection,
  type Desktop,
  type Destination,
} from "@/lib/desktop";
import { continueHere } from "@/lib/focus";
import { readPasted, readPlace, type SecretPage } from "@/lib/invitation";
import { useWhileShown } from "@/lib/while-shown";
import { Losing } from "@/sync/losing";

const guide = "https://github.com/Artheon-AI/snowblocks#getting-started-macos-and-linux";

/** Where Snowblocks is, before anyone knows what they have for it. */
export const ways = {
  server: {
    choice: "On a server",
    about: "Always on, and open from any device.",
    title: "Set it up on your server",
    text: "Once it runs, paste the setup link or type the address.",
    label: "Setup link or address",
    placeholder: "https://…/setup#…",
  },
  existing: {
    choice: "It already runs somewhere",
    about: "You have an address or an invitation.",
    title: "Connect to Snowblocks",
    text: "Paste the invitation you got, or type the address your team uses.",
    label: "Invitation or address",
    placeholder: "https://…",
  },
};
export type Way = keyof typeof ways;
const part: Record<SecretPage, string> = {
  "/join": "This isn’t a whole invitation link.",
  "/reset": "This isn’t a whole link for a new password.",
  "/setup": "This isn’t a whole setup link.",
};

type App = Pick<Desktop, "open" | "follow" | "sessionOf"> & {
  arrive: (connection: Connection, to?: Destination) => Promise<void>;
};
export type ConnectProps = {
  connections: Connection[];
  app: App;
  /** Missing for whoever has no connection to go back to. */
  back: (() => void) | undefined;
  /** What became of the last one, if that was the only one. */
  notice: string;
};

/**
 * One field for everything that leads into Snowblocks. The app finds out whether it is an address, a
 * link into a workspace, an invitation, a setup link or a link for a new password.
 */
export function Address({
  way,
  moved,
  connections,
  app,
  back,
}: Pick<ConnectProps, "connections" | "app"> & {
  way: Way;
  /** The connection that gets another address. */
  moved?: Connection;
  back: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  const [outdated, setOutdated] = useState(false);
  /** An installation that this device knows says that it is at this address now. */
  const [found, setFound] = useState<{ connection: Connection; address: string }>();
  const { title, text, label, placeholder } = ways[way];
  // Whoever went back does not want to be taken anywhere by a late answer.
  const whileShown = useWhileShown();

  /** Everything here can fail like `host.connect`. */
  async function run(work: () => Promise<(() => unknown) | void>, linked = false) {
    setPending(true);
    setFailure("");
    try {
      const next = await work();
      whileShown(() => void next?.());
    } catch (error) {
      setFailure(describeConnection(error, linked));
      setOutdated(error === "client_too_old");
      input.current?.focus();
    }
    setPending(false);
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setOutdated(false);
    const typed = input.current?.value ?? "";
    // Whoever moves a connection names its address, and a link may lead to another one.
    const pasted = readPasted(typed);
    if (pasted && !moved) {
      const { page, link } = pasted;
      if (page && link) return run(() => app.follow(page, link), true);
      setFailure(
        `${page ? part[page] : "This isn’t a whole link."} It starts with an address and ends with ${page ? `${page}# and ` : ""}a long code. Copy all of it.`,
      );
      input.current?.select();
      return;
    }
    const place = moved ? undefined : readPlace(typed);
    const known = place && connections.find((c) => c.instance === place.instance);
    if (known) return app.open(known, place);
    await run(async () => {
      const chosen = await host.connect(place?.address ?? typed, moved?.id);
      if (chosen.result === "known") return () => setFound(chosen);
      return () => app.arrive(chosen.connection, place);
    });
  }

  if (found) {
    const { connection, address } = found;
    const [before, now] = [inText(hostOf(connection)), inText(hostOf({ address }))];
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
              You already use this Snowblocks
            </h1>
            <p className="text-pretty wrap-anywhere text-text-2">
              {hostOf({ address })} says it’s the one you know at {before}. Both addresses can work.
              To use the new one, sign in again there. If you didn’t expect this, keep the one you
              have.
            </p>
          </header>
        }
      >
        <Losing cache={app.sessionOf(connection).cache} />
        {failure && (
          <p role="alert" className="text-pretty text-destructive">
            {failure}
          </p>
        )}
        <Button className="max-sm:h-11" onClick={() => app.open(connection)}>
          <span className="truncate">Keep {before}</span>
        </Button>
        <Button
          variant="outline"
          className="max-sm:h-11"
          disabled={pending}
          focusableWhenDisabled
          onClick={() =>
            void run(async () => {
              const chosen = await host.connect(address, connection.id);
              return () => app.arrive(chosen.connection);
            })
          }
        >
          <span className="truncate">{pending ? "Connecting…" : `Use ${now} from now on`}</span>
        </Button>
        <Button variant="ghost" className="max-sm:h-11" disabled={pending} onClick={back}>
          Back
        </Button>
      </StatusPanel>
    );
  }
  return (
    <StatusPanel
      header={
        <header className="flex flex-col gap-1">
          <h1 id="status-title" className="type-title text-xl wrap-anywhere">
            {moved ? `New address for ${hostOf(moved)}` : title}
          </h1>
          <p className="text-pretty text-text-2">
            {moved ? "Your tabs stay, but you sign in again." : text}
          </p>
          {moved && <Losing cache={app.sessionOf(moved).cache} />}
        </header>
      }
    >
      <form
        noValidate
        className="surface-card flex flex-col gap-4 rounded-xl p-4"
        onSubmit={(event) => void submit(event)}
      >
        <label className="flex flex-col gap-1.5 font-medium">
          {moved ? "Instance address" : label}
          <Input
            ref={input}
            name="address"
            autoFocus
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            defaultValue={moved?.address}
            placeholder={placeholder}
            readOnly={pending}
            aria-invalid={!!failure}
            aria-describedby={failure ? "address-help" : undefined}
            className="surface-field h-11 min-w-0 rounded-lg px-2.5 font-normal outline-offset-1 focus-visible:outline-2 sm:h-9"
          />
        </label>
        {failure && (
          <p id="address-help" role="alert" className="-mt-2 text-pretty text-destructive">
            {failure}
          </p>
        )}
        {outdated && <Losing cache={connections.map((one) => app.sessionOf(one).cache)} />}
        {outdated && <UpdateApp />}
        <div className="flex gap-2">
          <Button
            type="button"
            variant="ghost"
            className="max-sm:h-11"
            disabled={pending}
            onClick={back}
          >
            Back
          </Button>
          <Button
            type="submit"
            variant={outdated ? "outline" : "default"}
            className="flex-1 max-sm:h-11"
            disabled={pending}
            focusableWhenDisabled
          >
            {pending ? "Connecting…" : "Continue"}
          </Button>
        </div>
      </form>
      {way === "server" && !moved && (
        <p className="text-text-2">
          Not set up yet?{" "}
          <OutsideLink className="text-foreground underline" href={guide}>
            Read the setup guide
          </OutsideLink>
        </p>
      )}
    </StatusPanel>
  );
}

import { Input } from "@base-ui/react/input";
import { useRef, useState, type SubmitEvent } from "react";

import { OutsideLink } from "@/components/outside";
import { StatusPanel } from "@/components/status-panel";
import { Button } from "@/components/ui/button";
import {
  describeConnection,
  host,
  hostOf,
  type Connection,
  type Desktop,
  type Destination,
} from "@/lib/desktop";
import { continueHere } from "@/lib/focus";
import { readLink, readPlace } from "@/lib/invitation";
import { useWhileShown } from "@/lib/while-shown";
import { Losing } from "@/sync/losing";

const usual = "http://127.0.0.1:3001";
const guide = "https://github.com/Artheon-AI/snowblocks#getting-started-macos-and-linux";

/** What someone wants to do at an address, and where that is once they are connected. */
export const ways = {
  create: {
    title: "Create a workspace",
    text: "For your team, or only for you.",
    path: "/create",
  },
  join: {
    title: "Join a workspace",
    text: "You were sent an invitation link.",
    path: "/join",
  },
  open: {
    title: "Sign in",
    text: "You already have an account.",
    path: "/",
  },
};
export type Way = keyof typeof ways;

type App = Pick<Desktop, "open" | "join" | "sessionOf"> & {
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

/** Asks where Snowblocks runs, or for the invitation link that says so. */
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
  /** An installation that this device knows says that it is at this address now. */
  const [found, setFound] = useState<{ connection: Connection; address: string }>();
  const joining = way === "join";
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
      input.current?.focus();
    }
    setPending(false);
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const text = input.current?.value ?? "";
    // Someone may paste a whole invitation where only its address is asked for.
    const invitation = readLink(text);
    const address = invitation?.address;
    if (joining && !address) {
      setFailure(
        "This isn’t a whole invitation link. It starts with an address and ends with /join# and a long code.",
      );
      input.current?.select();
      return;
    }
    if (invitation && address) return run(() => app.join(invitation), true);
    const place = moved ? undefined : readPlace(text);
    const known = place && connections.find((c) => c.instance === place.instance);
    if (known) return app.open(known, place);
    await run(async () => {
      const chosen = await host.connect(place?.address ?? text, moved?.id);
      if (chosen.result === "known") return () => setFound(chosen);
      const to = place ?? { path: moved ? "/" : ways[way].path };
      return () => app.arrive(chosen.connection, to);
    });
  }

  if (found) {
    const { connection, address } = found;
    const [before, now] = [hostOf(connection), new URL(address).host];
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
              {now} says that it is the one you know at {before}. If it moved, use the new address
              and sign in there again. If you didn’t expect this, keep the one you have.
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
            {moved ? `New address for ${hostOf(moved)}` : ways[way].title}
          </h1>
          <p className="text-pretty text-text-2">
            {moved
              ? "Enter where this Snowblocks is now. You sign in there again, and your tabs stay."
              : joining
                ? "Paste the link you were sent. It says where your team’s Snowblocks is."
                : way === "create"
                  ? "Snowblocks runs on a computer you choose. Enter its address."
                  : "Enter the address of the instance you want to use."}
          </p>
          {moved && <Losing cache={app.sessionOf(moved).cache} />}
        </header>
      }
    >
      {way === "create" && (
        <dl className="flex flex-col gap-3">
          {[
            [
              "For a team",
              "Use a computer that is always on, such as a server. Everyone opens it at the same https:// address.",
            ],
            [
              "Only for you",
              "This computer is enough. It works while this computer is on, and nobody else can open it.",
            ],
          ].map(([term, text]) => (
            <div key={term}>
              <dt className="font-medium">{term}</dt>
              <dd className="text-pretty text-text-2">{text}</dd>
            </div>
          ))}
        </dl>
      )}
      <form
        noValidate
        className="surface-card flex flex-col gap-4 rounded-xl p-4"
        onSubmit={(event) => void submit(event)}
      >
        <label className="flex flex-col gap-1.5 font-medium">
          {joining ? "Invitation link" : "Instance address"}
          <Input
            ref={input}
            name="address"
            autoFocus
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            defaultValue={moved?.address ?? (joining || connections.length ? "" : usual)}
            placeholder={joining ? "https://…/join#…" : "https://…"}
            readOnly={pending}
            aria-invalid={!!failure}
            aria-describedby="address-hint"
            className="surface-field h-11 min-w-0 rounded-lg px-2.5 font-normal outline-offset-1 focus-visible:outline-2 sm:h-9"
          />
        </label>
        <p id="address-hint" className="-mt-2 text-pretty text-text-2">
          {failure ? (
            <span role="alert" className="text-destructive">
              {failure}
            </span>
          ) : joining ? (
            "No account yet? Open the link in your browser first, and create it there."
          ) : way === "create" ? (
            `On this computer it is usually ${usual}.`
          ) : (
            "An instance on this computer is available while the computer is on. One on a server is always available."
          )}
        </p>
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
            className="flex-1 max-sm:h-11"
            disabled={pending}
            focusableWhenDisabled
          >
            {pending ? "Connecting…" : "Connect"}
          </Button>
        </div>
      </form>
      {!joining && !moved && (
        <p className="text-text-2">
          No instance yet?{" "}
          <OutsideLink className="text-foreground underline" href={guide}>
            Read the setup guide
          </OutsideLink>
        </p>
      )}
    </StatusPanel>
  );
}

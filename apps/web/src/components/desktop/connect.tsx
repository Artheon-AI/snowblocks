import { Input } from "@base-ui/react/input";
import type { SnowblocksApiClient } from "@snowblocks/api-client";
import { ChevronRight } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode, type SubmitEvent } from "react";

import { StatusPanel } from "@/components/status-panel";
import { Button } from "@/components/ui/button";
import { createDesktopClient, describeConnection, DesktopContext, host } from "@/lib/desktop";
import { hold, readLink, type Invitation } from "@/lib/invitation";
import { OutsideLink } from "./outside";

const guide = "https://github.com/Artheon-AI/snowblocks#getting-started-macos-and-linux";

/** What someone wants to do at an address, and where that is once they are connected. */
const ways = {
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
type Way = keyof typeof ways;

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
  const desktop = useMemo(() => {
    /** Go on at an address, with the invitation that led there. */
    function connected(next: string, way: Way, invitation?: Invitation) {
      // A page or an invitation of the previous instance means nothing at the next one.
      if (next !== address || way !== "open") {
        window.history.replaceState(null, "", ways[way].path);
        hold(invitation);
      }
      setAddress(next);
      setChoosing(false);
    }
    return {
      connected,
      // Only the address goes to the host. The page there compares the instance first.
      join: async (invitation: Invitation & { address: string }) =>
        connected(await host.connect(invitation.address), "join", invitation),
    };
  }, [address]);
  const context = useMemo(
    () =>
      address
        ? {
            address,
            client: createDesktopClient(address),
            change: () => setChoosing(true),
            join: desktop.join,
          }
        : null,
    [address, desktop],
  );
  if (address === undefined) return <StatusPanel>{null}</StatusPanel>;
  if (!context || choosing)
    return <Connect current={address} back={() => setChoosing(false)} {...desktop} />;
  return (
    <DesktopContext key={context.address} value={context}>
      {children(context.address, context.client)}
    </DesktopContext>
  );
}

type ConnectProps = {
  current: string | null;
  back: () => void;
  connected: (address: string, way: Way) => void;
  join: (invitation: Invitation & { address: string }) => Promise<void>;
};

/** Whoever has an address already only changes it. Anyone else says first what they want. */
function Connect({ current, back, ...props }: ConnectProps) {
  const [way, setWay] = useState<Way | undefined>(current ? "open" : undefined);
  const [last, setLast] = useState<Way>();
  if (way)
    return (
      <Address
        {...{ way, current, ...props }}
        back={() => {
          setLast(way);
          if (current) back();
          else setWay(undefined);
        }}
      />
    );
  return (
    <StatusPanel
      header={
        <header className="flex flex-col gap-1">
          <h1 id="status-title" className="type-title text-xl">
            Welcome to Snowblocks
          </h1>
          <p className="text-text-2">What do you want to do?</p>
        </header>
      }
    >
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
    </StatusPanel>
  );
}

function focusHere(element: HTMLElement | null) {
  element?.focus();
}

/** Asks where Snowblocks runs, or for the invitation link that says so. */
function Address({ way, current, back, connected, join }: ConnectProps & { way: Way }) {
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  const joining = way === "join";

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
    setPending(true);
    setFailure("");
    try {
      if (invitation && address) await join({ ...invitation, address });
      else connected(await host.connect(text), way);
    } catch (error) {
      setFailure(describeConnection(error, !!address));
      setPending(false);
      input.current?.focus();
    }
  }

  return (
    <StatusPanel
      header={
        <header className="flex flex-col gap-1">
          <h1 id="status-title" className="type-title text-xl">
            {current ? "Connect to Snowblocks" : ways[way].title}
          </h1>
          <p className="text-pretty text-text-2">
            {joining
              ? "Paste the link you were sent. It says where your team’s Snowblocks is."
              : way === "create"
                ? "Snowblocks runs on a computer you choose. Enter its address."
                : "Enter the address of the instance you want to use."}
          </p>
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
            defaultValue={joining ? "" : (current ?? "http://127.0.0.1:3001")}
            placeholder={joining ? "https://…/join#…" : undefined}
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
            "This is the usual address on this computer."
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
      {!joining && (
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

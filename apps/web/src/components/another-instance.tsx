import { useState, type ReactNode } from "react";

import { describeConnection, hostOf, inText, useDesktop, useInstanceHost } from "@/lib/desktop";
import type { Invitation, SecretPage } from "@/lib/invitation";
import { useWhileShown } from "@/lib/while-shown";
import { Page } from "./landing";
import { Button } from "./ui/button";

/** A link that leads somewhere else. The page knows that by itself, and has sent nothing. */
export function AnotherInstance({
  page,
  link,
  title,
  footer,
  other,
}: {
  page: SecretPage;
  link: Invitation;
  title: string;
  footer?: ReactNode;
  /** What to do instead, and whether nothing else is left to do. */
  other: (state: { main: boolean; busy: boolean }) => ReactNode;
}) {
  const { address } = link;
  const instanceHost = inText(useInstanceHost());
  const desktop = useDesktop();
  const whileShown = useWhileShown();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  // The app may know that instance already, wherever the link says it is.
  const known = desktop?.connections.find((c) => c.instance === link.instance);
  const at = known?.address ?? address;
  const host = at && inText(hostOf({ address: at }));
  // Where the link leads is here, but the Snowblocks that made it is gone.
  const replaced = !known && host === instanceHost;
  async function connect() {
    if (pending || !desktop) return;
    setPending(true);
    setFailure("");
    try {
      whileShown(await desktop.follow(page, link));
    } catch (error) {
      setFailure(describeConnection(error, true));
      setPending(false);
    }
  }
  return (
    <Page
      alert
      title={title}
      text={
        replaced
          ? `The Snowblocks at ${instanceHost} was set up again since, so ask for a new link. Nothing was sent.`
          : host
            ? `It is for ${host}, and you are at ${instanceHost}. ${desktop ? "Use it there." : "Open the link itself in your browser to use it."} Nothing was sent.`
            : `It isn’t for ${instanceHost}. Paste the whole link, with the address at its start. Nothing was sent.`
      }
      footer={footer}
    >
      {failure && (
        <p role="alert" className="text-pretty text-destructive">
          {failure}
        </p>
      )}
      {desktop && host && !replaced && (
        <Button
          className="max-sm:h-11"
          disabled={pending}
          focusableWhenDisabled
          onClick={() => void connect()}
        >
          <span className="truncate">
            {pending ? "Connecting…" : known ? `Go to ${host}` : `Connect to ${host}`}
          </span>
        </Button>
      )}
      {other({ main: !desktop || !host || replaced, busy: pending })}
      {desktop && !(host && !replaced) && (
        <Button variant="outline" className="max-sm:h-11" onClick={desktop.manage}>
          Connections
        </Button>
      )}
    </Page>
  );
}

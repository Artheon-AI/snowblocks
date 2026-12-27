// PROTOTYPE ONLY. Whether your mail and calendar are connected, and the way to connect them. A
// first version: the settings behind it belong to connections.
import { Mail } from "lucide-react";
import { useState } from "react";

import { useAdministrator, openSettings } from "../../../nav";
import { setTweak, useTweak } from "../../../tweaks";
import { Button } from "../../../ui/button";

export type Mailbox = "connected" | "off" | "unset";
export const useMailbox = (): Mailbox => useTweak("crmMail") as Mailbox;

/** What stands in place of a mailbox: who has to do what, in one line and one button. */
export function useConnect(): { text: string; action: string; run: () => void } | null {
  const mailbox = useMailbox();
  const administrator = useAdministrator();
  if (mailbox === "connected") return null;
  if (mailbox === "unset")
    return administrator
      ? {
          text: "Add your Google app once, so that everyone can connect their mail.",
          action: "Set up Google",
          run: () => openSettings("blocks/crm"),
        }
      : {
          text: "An administrator has to add a Google app before anyone can connect their mail.",
          action: "",
          run: () => undefined,
        };
  return {
    text: "Connect your Google account to see mail and meetings here.",
    action: "Connect Google",
    run: () => setTweak("crmMail", "connected"),
  };
}

/** One line under the header, until somebody connects or closes it. */
export function MailboxLine() {
  const connect = useConnect();
  const [closed, setClosed] = useState(false);
  if (!connect || closed) return null;
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-hair bg-(--wash) py-(--space-1-5) pr-3 pl-(--space-4)">
      <Mail className="size-4 shrink-0 text-icon" aria-hidden />
      <p className="min-w-0 flex-1 text-pretty text-text-2">{connect.text}</p>
      {connect.action && (
        <Button variant="outline" size="sm" onClick={connect.run}>
          {connect.action}
        </Button>
      )}
      <Button variant="ghost" size="sm" className="font-normal" onClick={() => setClosed(true)}>
        Later
      </Button>
    </div>
  );
}

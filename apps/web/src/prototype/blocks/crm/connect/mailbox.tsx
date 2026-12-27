// PROTOTYPE ONLY. What the CRM says about your mailbox where its mail would be: that it is not
// connected, that it lost its permission, or how far the first reading is.
import { Mail, TriangleAlert } from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { openSettings, useAdministrator } from "../../../nav";
import { Button } from "../../../ui/button";
import { Progress } from "../../../ui/progress";
import { openWindow } from "../actions";
import { recordsOf, useCrm } from "../model";
import { placeOf } from "./parts";
import { endReading, useConnections, useMailbox } from "./store";

export { useMailbox, type Mailbox } from "./store";

/** What stands in place of a mailbox: who has to do what, in one line and one button. */
export function useConnect(): { text: string; action: string; run: () => void } | null {
  const mailbox = useMailbox();
  const administrator = useAdministrator();
  switch (mailbox) {
    case "connected":
    // What was read before it lost its permission is still there to see.
    case "lost":
      return null;
    case "unset":
      return administrator
        ? {
            text: "Add your company’s Google app once, so that everyone can connect their mail.",
            action: "Set up Google",
            run: () => openSettings(placeOf("app")),
          }
        : {
            text: "An administrator has to add your company’s Google app before you can connect your mail.",
            action: "",
            run: () => undefined,
          };
    case "off":
      return {
        text: "Connect your Google account to see mail and meetings here.",
        action: "Connect Google",
        run: () => openWindow("connect"),
      };
  }
}

function Strip({
  icon,
  tone = "quiet",
  className,
  children,
}: {
  icon: ReactNode;
  tone?: "quiet" | "needs";
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      role="status"
      className={cn(
        "flex shrink-0 items-center gap-2 border-b border-hair py-(--space-1-5) pr-3 pl-(--space-4) [&>svg]:size-4 [&>svg]:shrink-0",
        tone === "needs"
          ? "bg-accent-soft [&>svg]:text-accent-ink"
          : "bg-(--wash) [&>svg]:text-icon",
        className,
      )}
    >
      {icon}
      {children}
    </div>
  );
}

/** One line under the header, as long as there is something to say. */
export function MailboxLine() {
  const connect = useConnect();
  const mailbox = useMailbox();
  const { reading, setupClosed } = useConnections();
  const data = useCrm();
  const [closed, setClosed] = useState(false);
  if (mailbox === "lost")
    return (
      <Strip icon={<TriangleAlert aria-hidden />} tone="needs">
        <p className="min-w-0 flex-1 text-pretty">
          Google took its permission back. New mail and meetings are missing since yesterday.
        </p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => openWindow("connect", { name: "again" })}
        >
          Connect again
        </Button>
      </Strip>
    );
  if (reading)
    return (
      <Strip icon={<Mail aria-hidden />}>
        <button
          type="button"
          onClick={() => openWindow("connect")}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left"
        >
          <span className="min-w-0 truncate">
            {reading.finished ? "Your mailbox is read" : "Reading your mailbox"}
            <span className="text-text-2 tabular-nums">
              , {reading.contacts} contacts and {reading.companies} companies
              {reading.finished ? "" : " so far"}
            </span>
          </span>
          {!reading.finished && (
            <Progress
              value={reading.done}
              aria-label="Reading your mailbox"
              className="w-32 flex-none max-sm:hidden"
            />
          )}
        </button>
        {reading.finished && (
          <Button variant="ghost" size="sm" onClick={endReading}>
            Close
          </Button>
        )}
      </Strip>
    );
  // An empty CRM says it in the middle of the page, and the first steps in the list of pages.
  const empty = (["company", "person", "deal"] as const).every(
    (kind) => recordsOf(data, kind).length === 0,
  );
  if (!connect || closed || empty) return null;
  return (
    <Strip icon={<Mail aria-hidden />} {...(setupClosed ? {} : { className: "md:hidden" })}>
      <p className="min-w-0 flex-1 text-pretty text-text-2">{connect.text}</p>
      {connect.action && (
        <Button variant="outline" size="sm" onClick={connect.run}>
          {connect.action}
        </Button>
      )}
      <Button variant="ghost" size="sm" className="font-normal" onClick={() => setClosed(true)}>
        Later
      </Button>
    </Strip>
  );
}

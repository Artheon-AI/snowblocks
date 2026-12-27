// PROTOTYPE ONLY. What stands where mail and meetings would be, until a mailbox is connected.
// Calls and meetings can be written down by hand either way.
import { Mail, PhoneCall } from "lucide-react";

import { Button } from "../../../ui/button";
import { useConnect } from "../connect/mailbox";
import { Nothing } from "../empty";

export function NoMailbox({ onLog, line = false }: { onLog?: () => void; line?: boolean }) {
  const connect = useConnect();
  if (!connect) return null;
  if (line)
    return (
      <div className="flex flex-wrap items-center gap-2 pb-(--space-3)">
        <p className="min-w-0 flex-1 text-pretty text-text-2">{connect.text}</p>
        {connect.action && (
          <Button variant="outline" size="sm" onClick={connect.run}>
            {connect.action}
          </Button>
        )}
      </div>
    );
  return (
    <div className="flex min-h-72 flex-col">
      <Nothing icon={<Mail />} title="No mail here yet" text={connect.text}>
        {connect.action && <Button onClick={connect.run}>{connect.action}</Button>}
        {onLog && (
          <Button variant="outline" onClick={onLog}>
            <PhoneCall data-icon="inline-start" />
            Log a call
          </Button>
        )}
      </Nothing>
    </div>
  );
}

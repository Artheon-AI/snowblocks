import { useId, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useDesktop, type Desktop } from "@/lib/desktop";
import { describeTrouble, isOwn, troubleIn } from "@/lib/machine";
import { RemoveQuestion, StopQuestion } from "./questions";

/** Only in the desktop app, and only for the server that it set up on this machine. */
export function MachineSettings() {
  const desktop = useDesktop();
  if (!desktop?.connection || !isOwn(desktop.connection.address)) return null;
  return <Settings {...{ desktop }} cache={desktop.sessionOf(desktop.connection).cache} />;
}

function Settings({
  desktop,
  cache,
}: {
  desktop: Desktop;
  cache: ReturnType<Desktop["sessionOf"]>["cache"];
}) {
  const { machine, startAtLogin, stop, remove } = desktop.own;
  const id = useId();
  const [asking, setAsking] = useState<"stop" | "remove">();
  /** What they chose, until the system has it. */
  const [chosen, setChosen] = useState<boolean>();
  const [failure, setFailure] = useState("");
  async function choose(start: boolean) {
    if (chosen !== undefined) return;
    setChosen(start);
    setFailure("");
    try {
      await startAtLogin(start);
    } catch (error) {
      setFailure(describeTrouble(troubleIn(error)));
    }
    setChosen(undefined);
  }
  const close = () => setAsking(undefined);
  return (
    <section aria-labelledby={id} className="flex flex-col gap-(--space-3)">
      <h2 id={id} className="type-title text-lg">
        On this machine
      </h2>
      <ul className="surface-card divide-y divide-hair rounded-xl px-(--space-4)">
        <Row name="Start when I log in" of={`${id}-login`}>
          <Switch
            aria-labelledby={`${id}-login`}
            checked={chosen ?? machine.starts_at_login}
            onCheckedChange={(start) => void choose(start)}
          />
        </Row>
        <Row name="Running in the background">
          <Button variant="outline" className="max-sm:h-11" onClick={() => setAsking("stop")}>
            Stop
          </Button>
        </Row>
        <Row name="Remove Snowblocks from this machine">
          <Button variant="outline" className="max-sm:h-11" onClick={() => setAsking("remove")}>
            Remove
          </Button>
        </Row>
      </ul>
      {failure && (
        <p role="alert" className="text-pretty text-destructive">
          {failure}
        </p>
      )}
      <StopQuestion open={asking === "stop"} close={close} stop={stop} />
      <RemoveQuestion open={asking === "remove"} close={close} cache={cache} remove={remove} />
    </section>
  );
}

function Row({ name, of, children }: { name: string; of?: string; children: ReactNode }) {
  return (
    <li className="flex min-h-(--item-h) items-center justify-between gap-3 py-(--space-2-5)">
      <span id={of} className="min-w-0 font-medium">
        {name}
      </span>
      {children}
    </li>
  );
}

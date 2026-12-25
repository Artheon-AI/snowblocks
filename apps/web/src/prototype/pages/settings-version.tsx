// PROTOTYPE ONLY. Settings, Snowblocks instance: which version runs and the way to the next one, and
// on a person's own machine whether it starts by itself, how to stop it and how to remove it.
import { ArrowUpRight } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { openOverlay, useWorkspace } from "../nav";
import { Question } from "../shared/form-window";
import { setTweak, useTweak } from "../tweaks";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Spinner } from "../ui/spinner";
import { Switch } from "../ui/switch";
import { CodeBlock, List, ListRow, Section, SettingRow } from "./settings-parts";

const NEXT = "1.1.0";

/** An update is offered and never forced. With Docker Compose, the machine's owner runs it. */
export function VersionSection() {
  const { instance } = useWorkspace();
  const version = useTweak("version");
  const [asking, setAsking] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [updated, setUpdated] = useState(false);
  useEffect(() => {
    if (!updating) return undefined;
    const timer = window.setTimeout(() => {
      setUpdating(false);
      setUpdated(true);
      setTweak("version", "current");
      toast(`Snowblocks is updated to ${NEXT}`);
    }, 2600);
    return () => window.clearTimeout(timer);
  }, [updating]);

  const running = updated ? NEXT : instance.version;
  const offered = version !== "current" && !updating;
  return (
    <Section title="Version">
      <List>
        <ListRow
          title={`Snowblocks ${running}`}
          description={
            updating
              ? `Updating to ${NEXT}. Snowblocks is away for about a minute.`
              : version === "failed"
                ? `The update to ${NEXT} didn’t work, so ${running} runs again. Nothing was lost.`
                : version === "current"
                  ? "Up to date"
                  : `${NEXT} is available`
          }
        >
          {updating && <Spinner className="size-4" />}
          {offered && (
            <Button variant="ghost">
              What’s new
              <ArrowUpRight data-icon="inline-end" />
            </Button>
          )}
          {offered && version !== "docker" && (
            <Button onClick={() => setAsking(true)}>
              {version === "failed" ? "Try again" : "Update"}
            </Button>
          )}
          {version === "current" && !updating && (
            <Button
              variant="outline"
              onClick={() => toast("No newer version", { description: "Checked just now." })}
            >
              Check now
            </Button>
          )}
        </ListRow>
      </List>
      {version === "docker" && (
        <CodeBlock
          title="Run where your compose file is"
          code={"docker compose pull\ndocker compose up -d"}
          className="mb-(--space-4)"
        />
      )}
      {asking && (
        <Question
          title={`Update to ${NEXT}?`}
          text="Nobody can use Snowblocks for about a minute. If the update doesn’t work, this version comes back with your data."
          action="Update"
          close={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false);
            setUpdating(true);
          }}
        />
      )}
    </Section>
  );
}

/** Only in the desktop app, for the Snowblocks it runs on this machine. */
export function ThisMachineSection() {
  const [asking, setAsking] = useState<"stop" | "remove">();
  const [erase, setErase] = useState(false);
  const close = () => {
    setAsking(undefined);
    setErase(false);
  };
  return (
    <Section title="On this machine">
      <List>
        <SettingRow id="machine-login" label="Start when I log in">
          <Switch id="machine-login" defaultChecked />
        </SettingRow>
        <SettingRow label="Running in the background">
          <Button variant="outline" onClick={() => setAsking("stop")}>
            Stop
          </Button>
        </SettingRow>
        <SettingRow label="Remove Snowblocks from this machine">
          <Button variant="outline" onClick={() => setAsking("remove")}>
            Remove
          </Button>
        </SettingRow>
      </List>
      {asking === "stop" && (
        <Question
          title="Stop Snowblocks?"
          text="You and your agents can’t use it until you start it again. Your data stays."
          action="Stop"
          close={close}
          onConfirm={() => openOverlay("entry/stopped")}
        />
      )}
      {asking === "remove" && (
        <Question
          title="Remove Snowblocks from this machine?"
          text="It stops and no longer starts by itself. Your data stays here unless you delete it too."
          action={erase ? "Remove and delete data" : "Remove"}
          destructive
          close={close}
          onConfirm={() => openOverlay("entry/where")}
        >
          <label className="flex items-start gap-2.5">
            <Checkbox
              checked={erase}
              onCheckedChange={(next) => setErase(next)}
              className="mt-0.5"
            />
            <span className="text-pretty">
              Also delete all workspaces and accounts on it. This can’t be undone.
            </span>
          </label>
        </Question>
      )}
    </Section>
  );
}

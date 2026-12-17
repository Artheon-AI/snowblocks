// PROTOTYPE ONLY. Home on a first visit, before the workspace has any block: a short checklist.
// Only naming the workspace was required. Every other step is optional and can be dismissed.
import { Circle, CircleCheck, X } from "lucide-react";
import { useState } from "react";

import { AGENT } from "../data";
import { openOverlay, openSettings, useWorkspace } from "../nav";
import { WorkspaceAvatar } from "../shared/identity";
import { Button } from "../ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";

type Step = { id: string; title: string; about: string; action: string; run: () => void };

const STEPS: Step[] = [
  {
    id: "blocks",
    title: "Choose your blocks",
    about: "A block is an app in this workspace: one of ours, or a tool you already use.",
    action: "Choose blocks",
    run: () => openOverlay("catalogue"),
  },
  {
    id: "agent",
    title: "Connect your agent",
    about: `${AGENT.name}, Codex and the like read and change records through Snowblocks MCP.`,
    action: "Connect",
    run: () => openSettings("you/agents"),
  },
  {
    id: "invite",
    title: "Invite a teammate",
    about: "Teammates see the same blocks and get an Inbox of their own.",
    action: "Invite",
    run: () => openOverlay("invite"),
  },
];

export default function HomeFirst() {
  const { workspace, instance } = useWorkspace();
  const [dismissed, setDismissed] = useState<string[]>([]);
  const open = STEPS.filter((step) => !dismissed.includes(step.id));
  const skipped = STEPS.filter((step) => dismissed.includes(step.id));

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[40rem] flex-col gap-7 px-6 py-10">
        <header className="flex flex-col gap-2">
          <h2 className="text-xl font-semibold tracking-tight">Get {workspace.name} ready</h2>
          <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">
            The workspace exists and is empty. Three more steps make it useful. Each one is
            optional: do them in any order, or skip the ones you do not need yet.
          </p>
        </header>

        <ol className="flex flex-col border-t">
          <li className="flex items-start gap-3 border-b py-3.5">
            <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-label="Done" />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <p className="text-[13px] font-medium">Name the workspace</p>
              <p className="flex flex-wrap items-center gap-1.5 text-[13px] text-muted-foreground">
                <WorkspaceAvatar workspace={workspace} size="xs" />
                {workspace.name} on {instance.host}
              </p>
            </div>
            <span className="pt-0.5 text-xs text-muted-foreground">Done</span>
          </li>
          {open.map((step) => (
            <li key={step.id} className="flex items-start gap-3 border-b py-3.5">
              <Circle
                className="mt-0.5 size-4 shrink-0 text-muted-foreground/50"
                aria-label="To do"
              />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <p className="text-[13px] font-medium">{step.title}</p>
                <p className="text-[13px] leading-relaxed text-muted-foreground">{step.about}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button variant="outline" size="sm" onClick={step.run}>
                  {step.action}
                </Button>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Skip: ${step.title}`}
                        onClick={() => setDismissed((current) => [...current, step.id])}
                      />
                    }
                  >
                    <X />
                  </TooltipTrigger>
                  <TooltipContent>Skip this step</TooltipContent>
                </Tooltip>
              </div>
            </li>
          ))}
        </ol>

        {skipped.length > 0 && (
          <p className="-mt-3 text-xs text-muted-foreground">
            Skipped: {skipped.map((step) => step.title.toLowerCase()).join(", ")}.{" "}
            <button
              type="button"
              onClick={() => setDismissed([])}
              className="rounded-sm underline underline-offset-3 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              Bring {skipped.length === 1 ? "it" : "them"} back
            </button>
          </p>
        )}

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Button onClick={() => openOverlay("setup")}>Run the guided setup</Button>
          <p className="text-[13px] text-muted-foreground">
            It walks through the same steps, one at a time.
          </p>
        </div>
      </div>
    </div>
  );
}

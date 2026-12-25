// PROTOTYPE ONLY. The "Get started" page: its frame, the state of each step and the way out. What
// the steps that are not in the live app yet hold is in start-steps.tsx.
import { useEffect, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import {
  closeOverlay,
  go,
  openOverlay,
  openSettings,
  useBlocks,
  useDevice,
  useManages,
  useWorkspace,
} from "../nav";
import { ADDRESS_SETTINGS, useAddress } from "../shared/address";
import { ShellHeader } from "../shared/content";
import { Question } from "../shared/form-window";
import { useTweak } from "../tweaks";
import { Button } from "../ui/button";
import { useInvitations, useMembers } from "./people";
import { ChooseByJob, ChooseInline, FULL_SET } from "./choose-blocks";
import {
  endStart,
  reopenStart,
  START_NAME,
  useStart,
  useSteps,
  type StartStepId,
  type StepView,
} from "./start-model";
import { StepRow } from "./start-steps";

/** What the first step says while the choice stands right under it. */
const CHOOSE: Record<string, string> = {
  inline: FULL_SET,
  jobs: "The full set Snowblocks builds is ticked. Leave out what you don’t need, pick the app you use instead, or keep both. The plus in the rail adds anything later.",
};

/** What a step says about where it stands. */
function useNote(): (step: StepView) => ReactNode {
  const blocks = useBlocks();
  const members = useMembers();
  const invitations = useInvitations();
  const address = useAddress();
  const choose = useTweak("choose");
  const apps = blocks.filter((block) => block.kind === "external");
  const others = members.length - 1;
  return (step) => {
    if (!step.done) return step.id === "block" && choose !== "window" ? CHOOSE[choose] : step.about;
    if (step.id === "block") {
      const count = blocks.length - (choose === "jobs" ? 0 : apps.length);
      if (count === 0) return "None for now. The plus in the rail adds them.";
      if (count === 1)
        return `${blocks.find((block) => choose === "jobs" || block.kind !== "external")?.name ?? "One block"} is on the rail.`;
      return `${String(count)} blocks are on the rail.`;
    }
    if (step.id === "external") {
      return apps.length === 1
        ? `${apps[0]?.name ?? "One app"} is on the rail.`
        : `${String(apps.length)} apps are on the rail.`;
    }
    if (step.id === "domain") return `${address.main} leads here.`;
    if (step.id === "invite") {
      if (others > 0) {
        return others === 1
          ? "One more person is here."
          : `${String(others)} more people are here.`;
      }
      const waiting = invitations.filter((entry) => entry.state === "open").length;
      return waiting === 1
        ? "Your invitation is waiting. Nobody has joined yet."
        : `${String(waiting)} invitations are waiting. Nobody has joined yet.`;
    }
    return step.after ?? step.about;
  };
}

export default function StartPage() {
  const { workspace } = useWorkspace();
  const manages = useManages();
  const phone = useDevice() === "phone";
  const { showing } = useStart();
  const { steps, next, complete } = useSteps();
  const note = useNote();
  const choose = useTweak("choose");
  const act: Partial<Record<StartStepId, () => void>> = {
    external: () => openOverlay("add:apps"),
    domain: () => openSettings(ADDRESS_SETTINGS),
    invite: () => openOverlay("invite"),
  };
  // Opening it puts it back in the rail, wherever that was.
  useEffect(() => {
    if (manages && !showing) reopenStart();
  }, [manages, showing]);

  if (!manages) {
    return (
      <>
        <ShellHeader />
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-(--space-4) p-6 text-center">
          <h2 className="type-title text-lg">Page unavailable</h2>
          <Button variant="outline" onClick={() => go("home")}>
            Go Home
          </Button>
        </div>
      </>
    );
  }
  return (
    <>
      <ShellHeader title={START_NAME} />
      <article className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-xl flex-col gap-(--space-6) px-5 py-8 sm:px-8 sm:py-14">
          <div className="flex flex-col gap-1">
            {/* At the top of a phone it is the title already. */}
            {!phone && <h2 className="type-title text-xl">{START_NAME}</h2>}
            <p role="status" className="text-base text-pretty wrap-anywhere text-text-2">
              {complete
                ? `That’s it. ${workspace.name} is ready to use.`
                : `A few steps, and ${workspace.name} is ready for your team.`}
            </p>
          </div>
          <ul className="surface-card divide-y divide-hair rounded-xl px-(--space-4)">
            {steps.map((step) => {
              const choosing = step.id === "block" && !step.done;
              const go =
                step.id === "block"
                  ? () => openOverlay(step.done ? "add" : "choose-blocks")
                  : act[step.id];
              return (
                <StepRow
                  key={step.id}
                  step={step}
                  note={note(step)}
                  lead={next?.id === step.id}
                  {...(go ? { act: go } : {})}
                >
                  {!choosing || choose === "window" ? null : choose === "jobs" ? (
                    <ChooseByJob />
                  ) : (
                    <ChooseInline />
                  )}
                </StepRow>
              );
            })}
          </ul>
          <Button
            variant={complete ? "default" : "ghost"}
            className={cn("self-start", !complete && "-ml-3 text-text-2")}
            onClick={() => openOverlay("end-setup")}
          >
            {complete ? "Finish setup" : "Skip setup"}
          </Button>
        </div>
      </article>
    </>
  );
}

/** Asks before Get started leaves the rail, and says where it is from then on. */
export function EndSetup() {
  const { complete } = useSteps();
  const action = complete ? "Finish setup" : "Skip setup";
  return (
    <Question
      title={`${action}?`}
      text={`You can find ${START_NAME} again in Help.`}
      action={action}
      close={closeOverlay}
      onConfirm={() => {
        endStart(complete ? "finished" : "skipped");
        go("home");
      }}
    />
  );
}

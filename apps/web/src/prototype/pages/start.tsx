// PROTOTYPE ONLY. The "Get started" page for first-run onboarding.
import { ArrowRight, Flag, RotateCcw } from "lucide-react";

import { go, useWorkspace } from "../nav";
import { PageHeader } from "../shared/content";
import { useTweak } from "../tweaks";
import { Button } from "../ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../ui/empty";
import { reopenStart, setGuide, START_NAME, useStart, useSteps } from "./start-model";
import { StartChecklist } from "./start-steps";

export default function StartPage() {
  const { workspace } = useWorkspace();
  const start = useStart();
  const steps = useSteps();
  const onboarding = useTweak("onboarding");
  const nextIndex = steps.steps.findIndex((step) => step.status === "open");

  return (
    <>
      <PageHeader
        title={START_NAME}
        icon={<Flag className="size-4 shrink-0 text-muted-foreground" />}
      >
        {start.showing && onboarding === "steps" && nextIndex !== -1 && (
          <Button type="button" variant="outline" size="sm" onClick={() => setGuide(nextIndex)}>
            Guided walkthrough
            <ArrowRight data-icon="inline-end" />
          </Button>
        )}
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!start.showing ? (
          <div className="mx-auto flex w-full max-w-[36rem] flex-col px-4 py-12 sm:px-6">
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Flag />
                </EmptyMedia>
                <EmptyTitle>
                  {start.closed === "skipped"
                    ? "Onboarding was skipped"
                    : `${START_NAME} is finished`}
                </EmptyTitle>
                <EmptyDescription>
                  {String(steps.resolved)} of {String(steps.total)} steps resolved. Bring the
                  checklist back whenever you want — your progress is kept.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent className="flex-row flex-wrap justify-center gap-2">
                <Button type="button" variant="outline" onClick={reopenStart}>
                  <RotateCcw data-icon="inline-start" />
                  Reopen {START_NAME}
                </Button>
                <Button type="button" onClick={() => go("home")}>
                  Go to Home
                </Button>
              </EmptyContent>
            </Empty>
          </div>
        ) : (
          <div className="mx-auto flex w-full max-w-[42rem] flex-col gap-6 px-4 py-7 sm:px-6 sm:py-10">
            <header className="flex flex-col gap-1.5">
              <h2 className="text-xl font-semibold tracking-tight text-balance">
                Get {workspace.name} ready
              </h2>
              <p className="max-w-[60ch] text-sm text-pretty text-muted-foreground">
                Do these in any order, or skip what you do not need yet. Adding blocks keeps this
                checklist here until you finish or skip it.
              </p>
            </header>
            <StartChecklist variant="page" />
          </div>
        )}
      </div>
    </>
  );
}

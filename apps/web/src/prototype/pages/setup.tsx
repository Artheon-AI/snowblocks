// PROTOTYPE ONLY. First-run workspace naming screen and "Guided steps first" walkthrough.
//
// A brand-new workspace asks only for its name and Enter — no checklist preview on the name card.
// After naming:
// - onboarding="page":   opens the "Get started" page above Home.
// - onboarding="home":   opens Home with the "Get started" card at the top.
// - onboarding="widget": opens Home with the "Get started" progress card in the sidebar footer.
// - onboarding="steps":  walks through the five steps one at a time, then enters the workspace.
import { ArrowLeft, ArrowRight, Check, X } from "lucide-react";
import { useId, useState } from "react";

import { cn } from "@/lib/utils";

import type { Workspace } from "../data";
import { closeOverlay, go, useWorkspace } from "../nav";
import { WorkspaceAvatar } from "../shared/identity";
import { useProto } from "../state";
import { getTweak } from "../tweaks";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "../ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";
import {
  nameWorkspace,
  setGuide,
  shortOf,
  skipStep,
  START_STEPS,
  useStart,
  useSteps,
  type StepView,
} from "./start-model";
import { finishOnboarding, skipOnboarding, StepBody } from "./start-steps";

export default function Setup() {
  const start = useStart();

  if (!start.unnamed && start.guide !== null) {
    return <GuidedSteps stepIndex={start.guide} />;
  }

  return <NameWorkspace />;
}

// ---------------------------------------------------------------- name workspace

function NameWorkspace() {
  const { workspace, instance } = useWorkspace();
  const start = useStart();
  const overlay = useProto((s) => s.overlay);
  const inputId = useId();
  const [name, setName] = useState(() => (start.named ? start.named : ""));
  const trimmed = name.trim();
  const valid = trimmed.length > 0;
  const preview: Workspace = {
    ...workspace,
    name: trimmed || "Your workspace",
    short: valid ? shortOf(trimmed) : "",
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!valid) return;
    nameWorkspace(trimmed);
    closeOverlay();
    const mode = getTweak("onboarding");
    if (mode === "steps") {
      setGuide(0);
      return;
    }
    if (mode === "page") {
      go("start");
      return;
    }
    go("home");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-muted/30">
      {overlay === "setup" && !start.unnamed && (
        <div className="flex justify-end px-4 pt-3">
          <Button type="button" variant="ghost" size="sm" onClick={closeOverlay}>
            <X data-icon="inline-start" />
            Close
          </Button>
        </div>
      )}
      <div className="flex min-h-0 flex-1 overflow-y-auto px-4 py-10">
        <form onSubmit={handleSubmit} className="m-auto w-full max-w-sm">
          <Card>
            <CardHeader className="gap-3">
              <div className="flex items-center gap-2.5">
                {valid ? (
                  <WorkspaceAvatar workspace={preview} size="md" />
                ) : (
                  <span
                    aria-hidden
                    className="size-7 shrink-0 rounded-md border border-dashed border-muted-foreground/40"
                  />
                )}
                <span className="truncate text-xs text-muted-foreground">on {instance.host}</span>
              </div>
              <div className="flex flex-col gap-1">
                <CardTitle className="text-lg">Name your workspace</CardTitle>
                <CardDescription className="text-pretty">
                  Keep each business or team in its own workspace.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor={inputId}>Workspace name</FieldLabel>
                  <Input
                    id={inputId}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="Tidewater Labs"
                    autoComplete="off"
                    autoFocus
                    className="h-9"
                  />
                  <FieldDescription>You can rename it later in Settings.</FieldDescription>
                </Field>
              </FieldGroup>
            </CardContent>
            <CardFooter>
              <Button type="submit" disabled={!valid} className="w-full">
                Enter
              </Button>
            </CardFooter>
          </Card>
        </form>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- guided steps

function GuidedSteps({ stepIndex }: { stepIndex: number }) {
  const { workspace, instance } = useWorkspace();
  const { steps, complete } = useSteps();
  const index = Math.max(0, Math.min(stepIndex, START_STEPS.length - 1));
  const step = steps[index] as StepView;
  const Icon = step.icon;
  const last = index === steps.length - 1;

  // Will skipping or continuing on the last step resolve every step?
  const allOthersResolved = steps.every((entry, i) => i === index || entry.status !== "open");

  const handleSkipOnboarding = () => {
    go("home");
    skipOnboarding({ stay: true });
  };

  const handleSkipStep = () => {
    skipStep(step.id);
    if (last) {
      if (allOthersResolved) {
        go("home");
        finishOnboarding({ stay: true });
        return;
      } else {
        setGuide(null);
      }
      go("home");
    } else {
      setGuide(index + 1);
    }
  };

  const handlePrimary = () => {
    if (!last) {
      setGuide(index + 1);
      return;
    }
    if (complete) {
      go("home");
      finishOnboarding({ stay: true });
      return;
    } else {
      setGuide(null);
    }
    go("home");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b px-4">
        <div className="flex min-w-0 items-center gap-2">
          <WorkspaceAvatar workspace={workspace} size="sm" />
          <span className="truncate text-sm font-medium">{workspace.name}</span>
          <span className="hidden truncate text-xs text-muted-foreground sm:inline">
            on {instance.host}
          </span>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-mr-1.5 shrink-0 text-muted-foreground"
          onClick={handleSkipOnboarding}
        >
          Skip onboarding
        </Button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-xl flex-col gap-6 px-4 pt-7 pb-10 sm:px-6 sm:pt-12">
          <div className="flex items-center gap-3">
            <ol aria-label="Steps" className="flex flex-1 items-center gap-1.5">
              {steps.map((entry, i) => (
                <li key={entry.id} className="flex-1">
                  <button
                    type="button"
                    aria-label={`Step ${String(i + 1)}: ${entry.title}`}
                    aria-current={i === index ? "step" : undefined}
                    onClick={() => setGuide(i)}
                    className={cn(
                      "block h-1.5 w-full rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      i === index
                        ? "bg-foreground"
                        : entry.status === "done"
                          ? "bg-success/75"
                          : entry.status === "skipped"
                            ? "bg-muted-foreground/35"
                            : "bg-border hover:bg-muted-foreground/40",
                    )}
                  />
                </li>
              ))}
            </ol>
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {index + 1} of {steps.length}
            </span>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2.5">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg border bg-muted/40 text-foreground">
                <Icon className="size-4" />
              </span>
              <h1 className="text-xl font-semibold tracking-tight text-balance">{step.title}</h1>
              {step.status === "done" && (
                <Badge variant="secondary" className="ml-auto gap-1 font-normal">
                  <Check className="size-3 text-success" />
                  Done
                </Badge>
              )}
              {step.status === "skipped" && (
                <Badge variant="outline" className="ml-auto font-normal text-muted-foreground">
                  Skipped
                </Badge>
              )}
            </div>
            <p className="max-w-[58ch] text-sm leading-relaxed text-pretty text-muted-foreground">
              {step.about}
            </p>
          </div>

          <StepBody stepId={step.id} />
        </div>
      </div>

      <footer className="flex shrink-0 items-center justify-between gap-2 border-t bg-background px-4 py-3 sm:px-6">
        <div>
          {index > 0 && (
            <Button type="button" variant="ghost" onClick={() => setGuide(index - 1)}>
              <ArrowLeft data-icon="inline-start" />
              Back
            </Button>
          )}
        </div>
        <div className="flex items-center gap-2">
          {step.status === "open" && (
            <Button
              type="button"
              variant="ghost"
              className="text-muted-foreground"
              onClick={handleSkipStep}
            >
              Skip step
            </Button>
          )}
          <Button type="button" onClick={handlePrimary}>
            {last ? (complete ? "Finish" : "Open workspace") : "Continue"}
            {(!last || !complete) && <ArrowRight data-icon="inline-end" />}
          </Button>
        </div>
      </footer>
    </div>
  );
}

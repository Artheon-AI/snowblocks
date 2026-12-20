// PROTOTYPE ONLY. What shells and Home draw for first-run onboarding ("Get started").
import { Flag } from "lucide-react";

import { go } from "../nav";
import { START_NAME, useStart, useSteps } from "../pages/start-model";
import { finishOnboarding, skipOnboarding, StartChecklist } from "../pages/start-steps";
import { useTweak } from "../tweaks";
import { Button } from "../ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "../ui/card";
import { Progress } from "../ui/progress";

/** A small progress card that sits above the account, under a block's pages. */
export function StartCard() {
  const start = useStart();
  const { next, resolved, total, complete } = useSteps();
  const onboarding = useTweak("onboarding");

  if (!start.showing || onboarding !== "widget") return null;

  const progressValue = total === 0 ? 0 : Math.round((resolved / total) * 100);

  return (
    <div className="flex flex-col gap-2.5 rounded-lg border bg-card p-3 text-card-foreground">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => go("start")}
          className="flex min-w-0 items-center gap-1.5 text-left text-[13px] font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Flag className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{START_NAME}</span>
        </button>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {resolved}/{total}
        </span>
      </div>

      <Progress value={progressValue} aria-label="Onboarding progress" />

      <p className="truncate text-xs text-muted-foreground">
        {complete ? "All set" : next ? `Next: ${next.title}` : START_NAME}
      </p>

      <div className="flex items-center justify-between gap-1.5 pt-0.5">
        {complete ? (
          <Button type="button" size="xs" className="w-full" onClick={() => finishOnboarding()}>
            Finish
          </Button>
        ) : (
          <>
            <Button type="button" size="xs" variant="outline" onClick={() => go("start")}>
              Open
            </Button>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="text-muted-foreground"
              onClick={() => skipOnboarding()}
            >
              Skip
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

/** The same card at the foot of the rail, on Home and Inbox: a tile with the steps done so far. */
export function StartRing() {
  const start = useStart();
  const { resolved, total } = useSteps();
  const onboarding = useTweak("onboarding");

  if (!start.showing || onboarding !== "widget") return null;

  const label = `${START_NAME}, ${String(resolved)} of ${String(total)} steps`;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => go("start")}
      className="mt-2 flex size-10 flex-col items-center justify-center gap-1 rounded-lg border bg-card outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Flag className="size-3.5 text-muted-foreground" />
      <span className="text-[10px] leading-none font-medium tabular-nums">
        {resolved}/{total}
      </span>
    </button>
  );
}

/** The whole checklist as a card: what Home shows while onboarding lives there. */
export function StartHomeCard({ className }: { className?: string }) {
  const start = useStart();
  const { resolved, total, complete } = useSteps();
  const onboarding = useTweak("onboarding");

  if (!start.showing) return null;

  const progressValue = total === 0 ? 0 : Math.round((resolved / total) * 100);

  if (onboarding === "home") {
    return (
      <Card className={className}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Flag className="size-4 shrink-0 text-muted-foreground" />
            {START_NAME}
          </CardTitle>
          <CardDescription>
            {complete
              ? "All set. Finish to hide this checklist."
              : "Do these in any order, or skip what you do not need yet."}
          </CardDescription>
          <CardAction className="text-xs text-muted-foreground tabular-nums">
            {resolved} of {total}
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Progress value={progressValue} aria-label="Onboarding progress" />
          <StartChecklist variant="card" />
        </CardContent>
        <CardFooter className="justify-between gap-3">
          {complete ? (
            <>
              <span className="text-xs text-muted-foreground">
                Reopen any time in Settings → Workspace.
              </span>
              <Button type="button" size="sm" onClick={() => finishOnboarding({ stay: true })}>
                Finish
              </Button>
            </>
          ) : (
            <>
              <span className="text-xs text-muted-foreground">
                Progress stays saved if you skip.
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => skipOnboarding({ stay: true })}
              >
                Skip onboarding
              </Button>
            </>
          )}
        </CardFooter>
      </Card>
    );
  }

  return null;
}

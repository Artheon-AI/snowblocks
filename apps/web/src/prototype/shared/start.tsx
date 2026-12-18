// PROTOTYPE ONLY. What shells and Home draw for first-run onboarding ("Get started").
import { ArrowRight, Check, Flag } from "lucide-react";

import { go, useDevice, usePlace } from "../nav";
import { START_NAME, useStart, useSteps } from "../pages/start-model";
import { finishOnboarding, skipOnboarding, StartChecklist } from "../pages/start-steps";
import { useProto } from "../state";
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
import { SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem } from "../ui/sidebar";

const ROW = "h-8 text-[13px]";

/** A sidebar row that opens the "Get started" page. Draw it above Home, inside a SidebarMenu. */
export function StartItem() {
  const start = useStart();
  const { resolved, total, complete } = useSteps();
  const onboarding = useTweak("onboarding");
  const place = usePlace();
  const settingsOpen = useProto((s) => s.settings !== null);

  if (!start.showing) return null;
  if (onboarding !== "page" && !(onboarding === "steps" && start.guide === null)) return null;

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        tooltip={`${START_NAME} (${String(resolved)}/${String(total)})`}
        isActive={place.kind === "start" && !settingsOpen}
        onClick={() => go("start")}
        className={ROW}
      >
        <Flag />
        <span>{START_NAME}</span>
      </SidebarMenuButton>
      <SidebarMenuBadge className="tabular-nums text-[11px] text-muted-foreground">
        {complete ? (
          <Check className="size-3.5 text-success" />
        ) : (
          `${String(resolved)}/${String(total)}`
        )}
      </SidebarMenuBadge>
    </SidebarMenuItem>
  );
}

/** A small progress card for the foot of a sidebar. Draw it at the top of the SidebarFooter. */
export function StartCard({ collapsible = true }: { collapsible?: boolean }) {
  const start = useStart();
  const { next, resolved, total, complete } = useSteps();
  const onboarding = useTweak("onboarding");
  const place = usePlace();
  const settingsOpen = useProto((s) => s.settings !== null);

  if (!start.showing || onboarding !== "widget") return null;

  const progressValue = total === 0 ? 0 : Math.round((resolved / total) * 100);

  return (
    <>
      {collapsible && (
        <SidebarMenu className="hidden group-data-[collapsible=icon]:flex">
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip={`${START_NAME} (${String(resolved)}/${String(total)})`}
              isActive={place.kind === "start" && !settingsOpen}
              onClick={() => go("start")}
              className={ROW}
            >
              <Flag />
              <span>{START_NAME}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      )}

      <div className="flex flex-col gap-2.5 rounded-lg border bg-card p-3 text-card-foreground group-data-[collapsible=icon]:hidden">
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
    </>
  );
}

/**
 * The checklist as a card. Home draws it above everything else.
 * In "home" mode it renders the full checklist on every device.
 * On phone in other modes it renders a compact link card so phone can always reach the steps
 * even in shells without a sidebar (such as Rail and Shelf).
 */
export function StartHomeCard({ className }: { className?: string }) {
  const start = useStart();
  const { next, resolved, total, complete } = useSteps();
  const onboarding = useTweak("onboarding");
  const phone = useDevice() === "phone";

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

  // Phone fallback: every shell (including Rail and Shelf without a sidebar) can reach steps.
  if (phone) {
    return (
      <Card className={className}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <Flag className="size-4 shrink-0 text-muted-foreground" />
            {START_NAME}
          </CardTitle>
          <CardDescription>
            {complete ? "All set" : next ? `Next: ${next.title}` : START_NAME}
          </CardDescription>
          <CardAction className="text-xs text-muted-foreground tabular-nums">
            {resolved}/{total}
          </CardAction>
        </CardHeader>
        <CardContent>
          <Progress value={progressValue} aria-label="Onboarding progress" />
        </CardContent>
        <CardFooter className="justify-between gap-2">
          {complete ? (
            <Button
              type="button"
              size="sm"
              className="w-full"
              onClick={() => finishOnboarding({ stay: true })}
            >
              Finish
            </Button>
          ) : (
            <>
              <Button type="button" size="sm" onClick={() => go("start")}>
                Open steps
                <ArrowRight data-icon="inline-end" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => skipOnboarding({ stay: true })}
              >
                Skip
              </Button>
            </>
          )}
        </CardFooter>
      </Card>
    );
  }

  return null;
}

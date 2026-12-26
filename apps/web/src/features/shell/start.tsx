import { Circle, CircleCheck, Flag } from "lucide-react";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";

import {
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { useAddresses } from "@/features/address/queries";
import { ConnectAgent } from "@/features/agents/connect-agent";
import { useAgents } from "@/features/agents/queries";
import type { WorkspaceBlocks } from "@/features/blocks/use-blocks";
import { currentTile, tile } from "@/features/rail/rail-blocks";
import type { Navigation } from "@/features/tabs/use-navigation";
import { useInvitations, useTeam } from "@/features/team/queries";
import type { TeamProps } from "@/features/team/types";
import { useNarrow } from "@/lib/narrow";
import { cn } from "@/lib/utils";

type Step = {
  /** Undefined until the instance has said so. */
  done: boolean | undefined;
  text: ReactNode;
  failed?: boolean;
};
/** What the first step is called, and the window that it opens. */
export const startApps = "Add the apps you use";
const steps = {
  app: startApps,
  domain: "Use your own domain",
  agent: "Connect your agent",
  invite: "Invite a teammate",
};

/**
 * How far the steps are that someone can finish. Always from what the workspace has now, so nothing is
 * asked for twice after an interruption, and what someone undid counts as undone.
 */
function useProgress(people: TeamProps, list: WorkspaceBlocks, all: boolean) {
  // What someone added just for themselves is no step for the workspace.
  const apps = list.saved?.filter((block) => !block.personal);
  // The rail needs an answer only once the first step is done.
  const team = useTeam(people, all || !!apps?.length);
  const others = team.data && team.data.length - 1;
  const invitations = useInvitations(people, others === 0);
  const agents = useAgents(people, all);
  const waiting = invitations.data?.invitations.filter(({ state }) => state === "pending").length;

  const app: Step = !apps
    ? { done: undefined, text: "Could not load the apps.", failed: list.failed }
    : apps.length
      ? {
          done: true,
          text:
            apps.length === 1
              ? `${apps[0]!.name} is on the rail.`
              : `${String(apps.length)} apps are on the rail.`,
        }
      : { done: false, text: "Everyone finds the apps your team uses in one place." };
  const invite: Step = others
    ? {
        done: true,
        text: others === 1 ? "One more person is here." : `${String(others)} more people are here.`,
      }
    : waiting === undefined
      ? {
          done: undefined,
          text: "Could not check who is here.",
          failed: team.isError || invitations.isError,
        }
      : waiting
        ? {
            done: true,
            text:
              waiting === 1
                ? "Your invitation is waiting. Nobody has joined yet."
                : `${String(waiting)} invitations are waiting. Nobody has joined yet.`,
          }
        : {
            done: false,
            text: "They get the same apps, and you work in one place.",
          };
  const agent: Step = {
    done: agents.data && !!agents.data.length,
    text: !agents.data
      ? "Could not check your agents."
      : agents.data.length
        ? "Your agent works here as you."
        : "Claude, Codex or another agent works here as you.",
    failed: agents.isError && !agents.data,
  };
  return {
    app,
    agent,
    invite,
    /** For whoever only wants the workspace to be of use to a team. */
    ready: app.done && invite.done,
    done: app.done && agent.done && invite.done,
    checking: list.checking || team.isFetching || invitations.isFetching || agents.isFetching,
    refresh: () => {
      if (!apps) list.refresh();
      if (team.isError) void team.refetch();
      if (invitations.isError) void invitations.refetch();
      if (agents.isError) void agents.refetch();
    },
  };
}

/**
 * Whether Get started is in the rail. Opening it puts it there, wherever that was, and only
 * ending it takes it out again.
 */
export function useOffer(nav: Navigation, manages: boolean) {
  const { place, step } = nav.tab;
  const here = manages && place === "start";
  const opened = useEffectEvent(() => nav.note({ start: "offered" }));
  // Once for each visit, so that ending it in another window counts for this one too.
  useEffect(() => {
    if (here) opened();
  }, [here, step]);
  return manages && (here || nav.start === "offered");
}
/**
 * Offers it to an Owner once per device, if there is something to do. Later nothing brings
 * it back by itself. What someone undoes then is no first step.
 */
export function FirstOffer({
  people,
  list,
  nav: { note },
}: {
  people: TeamProps;
  list: WorkspaceBlocks;
  nav: Navigation;
}) {
  // A workspace that is in use is not begun again on each device for an agent.
  const { app, invite, ready } = useProgress(people, list, false);
  const undone = app.done === false || invite.done === false;
  useEffect(() => {
    if (ready || undone) note({ start: ready ? "over" : "offered" });
  });
  return null;
}
export function StartTile({ nav, pick }: { nav: Navigation; pick: Navigation["go"] }) {
  return (
    <button
      type="button"
      aria-label="Get started"
      title="Get started"
      aria-current={nav.tab.place === "start" ? "page" : undefined}
      onClick={(event) => pick("start", event.metaKey || event.ctrlKey)}
      className={cn(tile, currentTile)}
    >
      <Flag />
    </button>
  );
}

/** Asks before Get started leaves the rail, and says where it is from then on. */
export function EndSetup({
  how,
  end,
  finalFocus,
}: {
  how: "skip" | "finish";
  end: () => void;
  finalFocus: () => HTMLElement | false | null;
}) {
  const action = how === "skip" ? "Skip setup" : "Finish setup";
  return (
    <AlertDialogContent finalFocus={finalFocus}>
      <AlertDialogTitle>{action}?</AlertDialogTitle>
      <AlertDialogDescription>You can find Get started again in Help.</AlertDialogDescription>
      <div className="mt-2 flex justify-end gap-2">
        <AlertDialogCancel
          render={<Button variant="outline" className="max-sm:h-11 max-sm:flex-1" />}
        >
          Cancel
        </AlertDialogCancel>
        <Button className="max-sm:h-11 max-sm:flex-1" onClick={end}>
          {action}
        </Button>
      </div>
    </AlertDialogContent>
  );
}

export function StartPage({
  people,
  list,
  addresses,
  manageAddress,
  add,
  invite,
  end,
}: {
  people: TeamProps;
  list: WorkspaceBlocks;
  addresses: ReturnType<typeof useAddresses>;
  /** Only for whoever may change the address. */
  manageAddress: (() => void) | undefined;
  add: () => void;
  invite: () => void;
  end: (how: "skip" | "finish") => void;
}) {
  const { name } = people.workspace;
  const narrow = useNarrow();
  const progress = useProgress(people, list, true);
  const { done, checking, refresh } = progress;
  const { ip, domain } = addresses;
  return (
    <article className="page-scroll min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-xl flex-col gap-(--space-6) px-5 py-8 sm:px-8 sm:py-14">
        <div className="flex flex-col gap-1">
          {/* At the top of a phone it is the title already. */}
          {!narrow && <h2 className="type-title text-xl">Get started</h2>}
          <p role="status" className="text-base text-pretty wrap-anywhere text-text-2">
            {done
              ? `That’s it. ${name} is ready to use.`
              : `A few steps, and ${name} is ready for your team.`}
          </p>
        </div>
        <ul className="surface-card divide-y divide-hair rounded-xl px-(--space-4)">
          <StepRow
            title={steps.app}
            lead={progress.app.done === false}
            step={progress.app}
            action={progress.app.done ? "Add another" : "Browse apps"}
            {...{ checking, refresh }}
            act={add}
          />
          {/* Not everyone wants one, so it never holds up the others. */}
          {manageAddress && ip && (
            <StepRow
              title={steps.domain}
              lead={false}
              step={{
                done: !!domain,
                text: domain
                  ? `${domain} leads here.`
                  : "Optional. Open Snowblocks at your own domain instead of your server’s IP address.",
              }}
              action="Open settings"
              {...{ checking, refresh }}
              act={() => manageAddress()}
            />
          )}
          <StepRow
            title={steps.agent}
            lead={progress.agent.done === false && progress.app.done === true}
            step={progress.agent}
            action={progress.agent.done ? "Show the command" : "Connect"}
            {...{ checking, refresh }}
          >
            <ConnectAgent addresses={addresses} />
          </StepRow>
          <StepRow
            title={steps.invite}
            lead={progress.invite.done === false && !!progress.app.done && !!progress.agent.done}
            step={progress.invite}
            action={progress.invite.done ? "Invite someone else" : steps.invite}
            {...{ checking, refresh }}
            act={invite}
          />
        </ul>
        <Button
          variant={done ? "default" : "ghost"}
          className={cn("self-start max-sm:h-11", !done && "-ml-3")}
          onClick={() => end(done ? "finish" : "skip")}
        >
          {done ? "Finish setup" : "Skip setup"}
        </Button>
      </div>
    </article>
  );
}

function StepRow({
  title,
  lead,
  step: { done, text, failed },
  action,
  act,
  checking,
  refresh,
  children,
}: {
  title: string;
  /** Whether this is the next thing to do. */
  lead: boolean;
  step: Step;
  action: string;
  /** Where its button leads. Without it the step opens under its own row. */
  act?: () => void;
  checking: boolean;
  refresh: () => void;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const Icon = done ? CircleCheck : Circle;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 py-(--space-4)">
      <div className="flex min-w-0 flex-1 basis-56 gap-3">
        <Icon
          aria-hidden
          className={cn("mt-0.5 size-4 shrink-0", done ? "text-mark-green" : "text-text-3")}
        />
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3
            className="font-medium"
            aria-label={done === undefined ? undefined : `${title}, ${done ? "done" : "to do"}`}
          >
            {title}
          </h3>
          {done === undefined && !failed ? (
            <>
              <p role="status" className="sr-only">
                Checking…
              </p>
              <span aria-hidden className="skeleton my-1 h-3 w-44 max-w-full rounded-xs" />
            </>
          ) : (
            <p
              role={failed ? "alert" : undefined}
              className="text-pretty wrap-anywhere text-text-2"
            >
              {text}
            </p>
          )}
        </div>
      </div>
      {/* One button for both, so that the keyboard stays where it is. */}
      <Button
        variant={lead && !open ? "default" : "outline"}
        className="max-sm:h-11 max-sm:w-full"
        disabled={done === undefined && checking}
        focusableWhenDisabled
        aria-expanded={act || failed ? undefined : open}
        onClick={failed ? refresh : (act ?? (() => setOpen(!open)))}
      >
        {failed ? "Retry" : open ? "Close" : action}
      </Button>
      {open && !failed && <div className="w-full sm:pl-7">{children}</div>}
    </li>
  );
}

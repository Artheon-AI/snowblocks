import { Circle, CircleCheck, Flag } from "lucide-react";
import { useEffect, type ReactNode } from "react";

import { useInvitations } from "@/components/invitations";
import { useTeam, type TeamProps } from "@/components/team-settings";
import { Button } from "@/components/ui/button";
import { onlyThisComputer } from "@/lib/address";
import { useInstanceHost } from "@/lib/desktop";
import { cn } from "@/lib/utils";
import type { WorkspaceBlocks } from "./blocks";
import type { Navigation } from "./navigation";
import { currentTile, tile } from "./rail-blocks";

type Step = {
  /** Undefined until the instance has said so. */
  done: boolean | undefined;
  text: ReactNode;
  failed?: boolean;
};
const steps = { app: "Add an app", invite: "Invite a teammate" };

/**
 * How far the first two steps are. Always from what the workspace has now, so nothing is
 * asked for twice after an interruption, and what someone undid counts as undone.
 */
function useProgress(people: TeamProps, list: WorkspaceBlocks, all: boolean) {
  const apps = list.saved;
  // The rail needs an answer only once the first step is done.
  const team = useTeam(people, all || !!apps?.length);
  const others = team.data && team.data.length - 1;
  const invitations = useInvitations(people, others === 0);
  const sends = invitations.data?.email === "on";
  const open = invitations.data?.invitations.filter(({ state }) => state === "pending");
  // Nobody can be waiting for an email that was not sent.
  const waiting = open?.filter(
    ({ email }) => !email || (email.state !== "failed" && (email.state !== "queued" || sends)),
  ).length;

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
      : { done: false, text: "Put an app your team uses on the rail, so everyone finds it there." };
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
            text: open?.length
              ? "The email to them wasn’t sent. Open the invitation to send it again."
              : "Choose what they can do here, and send them a link.",
          };
  return {
    app,
    invite,
    done: app.done && invite.done,
    checking: list.checking || team.isFetching || invitations.isFetching,
    refresh: () => {
      if (!apps) list.refresh();
      if (team.isError) void team.refetch();
      if (invitations.isError) void invitations.refetch();
    },
  };
}

/** Offers the Owner to get started, until both steps are done or they skip it. */
export function StartTile({
  people,
  list,
  nav,
  pick,
}: {
  people: TeamProps;
  list: WorkspaceBlocks;
  nav: Navigation;
  pick: Navigation["go"];
}) {
  const here = nav.tab.place === "start";
  const { app, invite, done } = useProgress(people, list, false);
  const { note, start } = nav;
  const undone = app.done === false || invite.done === false;
  // Nothing brings it back once it is over. What someone undoes later is no first step.
  const next = start === "over" || (done && !here) ? "over" : undone ? "offered" : start;
  useEffect(() => {
    if (next !== start) note({ start: next });
  });
  // It waits for the answer only until this device has offered it once. Then it stays in
  // its place while the page loads again.
  if (!here && next !== "offered") return null;
  return (
    <button
      type="button"
      aria-label="Get started"
      title="Get started"
      aria-current={here ? "page" : undefined}
      onClick={(event) => pick("start", event.metaKey || event.ctrlKey)}
      className={cn(tile, currentTile)}
    >
      <Flag />
    </button>
  );
}

export function StartPage({
  people,
  list,
  offered,
  add,
  invite,
  leave,
}: {
  people: TeamProps;
  list: WorkspaceBlocks;
  /** Whether the rail offers this page, so that there is something to skip. */
  offered: boolean;
  add: () => void;
  invite: () => void;
  leave: () => void;
}) {
  const { name } = people.workspace;
  const host = useInstanceHost();
  const progress = useProgress(people, list, true);
  const { done, checking, refresh } = progress;
  const skips = offered && !done;
  return (
    <article className="page-scroll min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-xl flex-col gap-6 px-5 py-8 sm:px-8 sm:py-14">
        <div className="flex flex-col gap-1">
          <h2 className="type-title text-xl">Get started</h2>
          <p role="status" className="text-base text-pretty wrap-anywhere text-text-2">
            {done
              ? `That’s it. ${name} is ready to use.`
              : `Two steps get ${name} going. Take them in any order.`}
          </p>
        </div>
        <ul className="surface-card divide-y divide-hair rounded-xl px-4">
          <StepRow
            title={steps.app}
            lead={progress.app.done === false}
            step={progress.app}
            action={progress.app.done ? "Add another" : steps.app}
            {...{ checking, refresh }}
            act={add}
          />
          <StepRow
            title={steps.invite}
            lead={progress.invite.done === false && progress.app.done === true}
            step={progress.invite}
            action={progress.invite.done ? "Invite someone else" : steps.invite}
            {...{ checking, refresh }}
            act={invite}
          />
        </ul>
        {onlyThisComputer("https://" + host) && (
          <p className="flex gap-2.5 text-pretty text-text-2">
            <span aria-hidden className="mt-1.5 size-1.5 shrink-0 rounded-full bg-mark-amber" />
            <span className="wrap-anywhere">
              Teammates can’t reach this address. {host} works only on this computer, while it is
              on. For a team, run Snowblocks on a computer that is always on, at an HTTPS address
              they can open.
            </span>
          </p>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button variant={done ? "default" : "outline"} className="max-sm:h-11" onClick={leave}>
            {skips ? "Skip" : "Go to Home"}
          </Button>
          {skips && <p className="text-text-2">You can find this page again under Help.</p>}
        </div>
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
}: {
  title: string;
  /** Whether this is the next thing to do. */
  lead: boolean;
  step: Step;
  action: string;
  act: () => void;
  checking: boolean;
  refresh: () => void;
}) {
  const Icon = done ? CircleCheck : Circle;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 py-4">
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
        variant={lead ? "default" : "outline"}
        className="max-sm:h-11 max-sm:w-full"
        disabled={done === undefined && checking}
        focusableWhenDisabled
        onClick={failed ? refresh : act}
      >
        {failed ? "Retry" : action}
      </Button>
    </li>
  );
}

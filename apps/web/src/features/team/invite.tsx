import { Dialog } from "@base-ui/react/dialog";
import type { components } from "@snowblocks/api-client";
import { useRef, useState, type ReactNode } from "react";

import { CopyLink } from "@/components/copy-link";
import { Alert, FormWindow } from "@/components/form-window";
import { More } from "@/components/more";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { onlyThisComputer } from "@/lib/address";
import { privateRequest } from "@/lib/api";
import { continueHere } from "@/lib/focus";
import { drawSecret, linkTo } from "@/lib/invitation";
import { roleNames, withArticle } from "@/lib/roles";
import { describe, latest, offers, refusal, type Attempt } from "./invitation-copy";
import { useInvitations } from "./queries";
import type { TeamProps } from "./types";
import { useChange } from "./use-change";

type Invitation = components["schemas"]["Invitation"];
type Role = components["schemas"]["Role"];

const once = "It works once, for 7 days.";

/**
 * Makes one link, and turns into that link. Whoever wants another one opens it again.
 * With `earlier` the new link takes the place of that one.
 */
export function Invite({
  people,
  earlier,
  close,
  setPending,
  finalFocus,
}: {
  people: TeamProps;
  earlier?: Invitation | undefined;
  close: () => void;
  /** The window stays open while a request is on its way. Its answer is the only link there is. */
  setPending: (pending: boolean) => void;
  finalFocus: () => HTMLElement | false | null;
}) {
  const { client, actor, workspace } = people;
  const { workspace_id, membership_id } = workspace;
  const list = useInvitations(people);
  const { pending, failed, send } = useChange(people, list);
  const [role, setRole] = useState<Role>("editor");
  /** The link that was just made. It is nowhere else, and gone with this window. */
  const [made, setMade] = useState<{ invitation: Invitation; link: string }>();
  const unanswered = useRef<Attempt>(undefined);
  const trigger = useRef<HTMLButtonElement>(null);
  const submit = useRef<HTMLButtonElement>(null);
  const { data } = list;
  const roles = data?.roles ?? [];
  const wanted = earlier?.role ?? (roles.includes(role) ? role : "editor");

  async function create() {
    if (pending || !data) return;
    const replaces = earlier?.invitation_id;
    // A repeated question has the same answer. Another question is a new one.
    if (unanswered.current?.role !== wanted)
      unanswered.current = {
        ...{ operation_id: crypto.randomUUID(), secret: drawSecret(), role: wanted },
      };
    const { operation_id, secret } = unanswered.current;
    const body = {
      workspace: { actor, workspace_id, membership_id },
      ...{ operation_id, secret },
    };
    const options = {
      ...privateRequest,
      signal: AbortSignal.timeout(15000),
      params: { path: { workspace_id } },
    };
    setPending(true);
    const {
      data: invitation,
      now,
      problem,
    } = await send<Invitation>(earlier ? "replace" : "create", earlier, () =>
      replaces
        ? client.POST("/api/workspaces/{workspace_id}/invitations/replace", {
            ...options,
            body: { ...body, invitation_id: replaces },
          })
        : client.POST("/api/workspaces/{workspace_id}/invitations/create", {
            ...options,
            body: { ...body, role: wanted },
          }),
    );
    setPending(false);
    if (problem !== "unknown") unanswered.current = undefined;
    if (invitation)
      setMade({
        invitation,
        // The instance may have got another address since this opened.
        link: linkTo((now ?? data).join_address, actor.instance_id, secret),
      });
  }

  const shown = made && latest(made.invitation, data);
  const now = earlier && latest(earlier, data);
  // Whoever made a new one without hearing of it repeats that here, and gets its link.
  const over = !made && !pending && failed?.problem !== "unknown" && now && !offers(now).replace;
  const title = over
    ? "You can’t make a new link from this one"
    : earlier && !made
      ? "Make a new link?"
      : earlier
        ? "Your new link"
        : "Invite a teammate";
  let text: ReactNode;
  if (over) text = now.state === "pending" ? "Your access changed." : `${describe(now)}.`;
  else if (made) text = shown?.state === "pending" ? `Send them this link. ${once}` : undefined;
  else if (earlier)
    text = `The earlier link ${now?.state === "expired" ? "has expired" : "stops working at once"}.`;
  else text = `You get a link to send them. ${once}`;

  const local = !over && data && onlyThisComputer(data.join_address);
  const buttons = "flex justify-end gap-2 max-sm:[&>*]:h-11 max-sm:[&>*]:flex-1";
  return (
    <FormWindow
      title={title}
      description={text}
      {...{ finalFocus }}
      initialFocus={() => trigger.current ?? submit.current ?? true}
    >
      {local && (
        <p className="flex items-center gap-1.5 text-pretty text-text-2">
          <span className="wrap-anywhere">
            Only this computer can open links to {new URL(data.join_address).host}.{" "}
            <More label="Inviting people on other devices">
              Run Snowblocks at an HTTPS address they can open, and invite them from there.
            </More>
          </span>
        </p>
      )}
      {over ? (
        <div className={buttons}>
          <Dialog.Close ref={continueHere} render={<Button variant="outline" />}>
            Close
          </Dialog.Close>
        </div>
      ) : made && shown ? (
        shown.state === "pending" ? (
          <CopyLink
            link={made.link}
            label={`Link for ${withArticle(made.invitation.role)}`}
            hint="You won’t see it again once you close this window."
            copied="Copied. Now send it to them."
            leave={() => {}}
            done={close}
          />
        ) : (
          <>
            <p role="status" className="wrap-anywhere">
              {describe(shown)}
            </p>
            <div className={buttons}>
              <Button ref={continueHere} onClick={close}>
                Done
              </Button>
            </div>
          </>
        )
      ) : (
        <form
          noValidate
          className="flex flex-col gap-(--space-4)"
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          {!earlier && (
            <div className="flex items-center justify-between gap-3">
              <span aria-hidden className="font-medium">
                Role
              </span>
              <Select
                items={roleNames}
                value={wanted}
                // Trying again asks for the same link, so it has the same role.
                readOnly={pending || !data || failed?.problem === "unknown"}
                onValueChange={(next) => {
                  if (next) setRole(next);
                }}
              >
                <SelectTrigger ref={trigger} aria-label="Role for the invitation">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {roles.map((option) => (
                      <SelectItem key={option} value={option}>
                        {roleNames[option]}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          )}
          {failed ? (
            <Alert>{refusal(failed)}</Alert>
          ) : (
            list.isError && !data && <Alert>Could not load the invitations. Try again.</Alert>
          )}
          <div className={buttons}>
            <Dialog.Close disabled={pending} render={<Button variant="outline" />}>
              Cancel
            </Dialog.Close>
            {list.isError && !data ? (
              <Button
                disabled={list.isFetching}
                focusableWhenDisabled
                onClick={() => void list.refetch()}
              >
                Retry
              </Button>
            ) : (
              <Button ref={submit} type="submit" disabled={pending || !data} focusableWhenDisabled>
                {pending ? "Creating…" : earlier ? "Make new link" : "Create link"}
              </Button>
            )}
          </div>
        </form>
      )}
    </FormWindow>
  );
}

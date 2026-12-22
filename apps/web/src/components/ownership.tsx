import { Input } from "@base-ui/react/input";
import { useRef, useState, type ReactNode, type SubmitEvent } from "react";

import { privateRequest } from "@/components/account";
import { RowButton, useInvitations } from "@/components/invitations";
import { managesTeam, useTeam, type Member, type TeamProps } from "@/components/team-settings";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { continueHere } from "@/lib/focus";
import { roleNames, withArticle } from "@/lib/roles";
import { useWhileShown } from "@/lib/while-shown";

export type Departing = "leave" | "delete";
export type Departed = "done" | "refused" | "signed_out" | "unknown";
type Asking = Departing | "transfer";
type Props = TeamProps & {
  /** End this person's own access. The page moves on by itself once that is done. */
  depart: (act: Departing) => Promise<Departed>;
};

const allowed = (act: Asking, isOwner: boolean) => (act === "leave" ? !isOwner : isOwner);

/** Hand over a workspace, leave it, or delete it. */
export function Ownership(props: Props) {
  const { workspace, depart } = props;
  const isOwner = workspace.role === "owner";
  const heading = useRef<HTMLHeadingElement>(null);
  const [asking, setAsking] = useState<Asking>();
  const [pending, setPending] = useState(false);
  /** Whom this page made the Owner. */
  const [handed, setHanded] = useState<{ to: Member; at: number }>();
  /** What asked the question. It can be gone when the question is. */
  const opener = useRef<Element>(null);
  const team = useTeam(props, managesTeam(workspace.role));
  const others = team.data?.filter((member) => !member.current);
  // Once the list says otherwise, the message is out of date.
  const stands =
    handed &&
    !isOwner &&
    (team.dataUpdatedAt < handed.at ||
      others?.some((m) => m.membership_id === handed.to.membership_id && m.role === "owner"));

  function ask(act: Asking) {
    opener.current = document.activeElement;
    setHanded(undefined);
    setAsking(act);
  }
  const button = (act: Asking, label: string) => (
    <RowButton
      variant={act === "delete" ? "destructive" : "outline"}
      leave={() => heading.current?.focus()}
      onClick={() => ask(act)}
    >
      {label}
    </RowButton>
  );
  const shared = { workspace, pending, setPending };
  return (
    <section aria-labelledby="ownership" className="flex flex-col gap-3">
      <h2
        ref={heading}
        id="ownership"
        tabIndex={-1}
        className="type-title w-fit text-lg outline-none"
      >
        {isOwner ? "Ownership" : "Your membership"}
      </h2>
      <div className="surface-card rounded-xl px-4">
        <ul className="divide-y divide-hair">
          {isOwner && (
            <Row
              title="Transfer ownership"
              text={
                others?.length === 0
                  ? "Nobody else is a member yet. Invite someone first."
                  : "Make another member the Owner. You become an Admin."
              }
            >
              {!!others?.length && button("transfer", "Transfer…")}
            </Row>
          )}
          <Row
            title="Leave this workspace"
            text={
              !isOwner
                ? "You lose access. Everyone else keeps working."
                : others?.length === 0
                  ? "You are the only member, so you can only delete it."
                  : "A workspace always has an Owner. Transfer ownership first, then leave."
            }
          >
            {!isOwner && button("leave", "Leave…")}
          </Row>
          {isOwner && (
            <Row title="Delete this workspace" text="It is gone for everyone, for good.">
              {button("delete", "Delete…")}
            </Row>
          )}
        </ul>
        <div role="status">
          {stands && (
            <p className="border-t border-hair py-3 text-pretty wrap-anywhere text-text-2">
              {handed.to.username} is now the Owner, and you are {withArticle(workspace.role)}.
            </p>
          )}
        </div>
      </div>
      <AlertDialog
        open={!!asking}
        onOpenChange={(open) => {
          if (!open && !pending) setAsking(undefined);
        }}
      >
        {asking && (
          <AlertDialogContent
            finalFocus={() =>
              opener.current?.isConnected ? (opener.current as HTMLElement) : heading.current
            }
          >
            {!pending && !allowed(asking, isOwner) ? (
              <Over
                title={isOwner ? "You are the Owner now" : "You are no longer the Owner"}
                text={
                  isOwner
                    ? "Transfer ownership before you leave."
                    : `Your role is now ${roleNames[workspace.role]}. Only the Owner can ${
                        asking === "delete" ? "delete this workspace" : "transfer ownership"
                      }.`
                }
              />
            ) : asking === "transfer" ? (
              others?.length === 0 && !pending ? (
                <Over
                  title="Nobody is left to transfer to"
                  text="You are the only member now. Invite someone first."
                />
              ) : (
                <Transfer
                  {...props}
                  {...shared}
                  others={others ?? []}
                  me={team.data?.find((member) => member.current)?.username}
                  reread={async () => (await team.refetch()).data ?? undefined}
                  done={(to, at) => {
                    setHanded({ to, at });
                    setAsking(undefined);
                    props.recheck();
                  }}
                />
              )
            ) : (
              <Depart
                {...shared}
                key={asking}
                act={asking}
                depart={depart}
                members={team.data?.length}
              />
            )}
          </AlertDialogContent>
        )}
      </AlertDialog>
    </section>
  );
}

function Row({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <li className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
      <div className="min-w-0 flex-1 basis-56">
        <p className="font-medium">{title}</p>
        <p className="text-pretty text-text-2">{text}</p>
      </div>
      {children && <div className="flex max-sm:w-full">{children}</div>}
    </li>
  );
}

/** A question that no longer has an answer, because of what someone did meanwhile. */
function Over({ title, text }: { title: string; text: string }) {
  return (
    <>
      <AlertDialogTitle>{title}</AlertDialogTitle>
      <AlertDialogDescription role="alert">{text}</AlertDialogDescription>
      <AlertDialogCancel
        ref={continueHere}
        render={<Button variant="outline" className="mt-2 self-end max-sm:h-11 max-sm:w-full" />}
      >
        Close
      </AlertDialogCancel>
    </>
  );
}

function Buttons({
  pending,
  label,
  doing,
  destructive = false,
}: {
  pending: boolean;
  label: string;
  doing: string;
  destructive?: boolean;
}) {
  return (
    <div className="mt-2 flex justify-end gap-2">
      <AlertDialogCancel
        disabled={pending}
        render={<Button variant="outline" className="max-sm:h-11 max-sm:flex-1" />}
      >
        Cancel
      </AlertDialogCancel>
      <Button
        type="submit"
        variant={destructive ? "destructive" : "default"}
        className="max-sm:h-11 max-sm:flex-1"
        disabled={pending}
        focusableWhenDisabled
      >
        {pending ? doing : label}
      </Button>
    </div>
  );
}

function Problem({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} role="alert" className="text-pretty wrap-anywhere text-destructive">
      {children}
    </p>
  );
}

type Shared = {
  workspace: TeamProps["workspace"];
  pending: boolean;
  setPending: (pending: boolean) => void;
};

function Transfer({
  others,
  me,
  reread,
  done,
  pending,
  setPending,
  ...props
}: TeamProps &
  Shared & {
    others: Member[];
    me: string | undefined;
    reread: () => Promise<Member[] | undefined>;
    done: (to: Member, at: number) => void;
  }) {
  const { client, actor, workspace, signedOut, recheck } = props;
  const { workspace_id, membership_id } = workspace;
  const whileShown = useWhileShown();
  const trigger = useRef<HTMLButtonElement>(null);
  const [chosen, setChosen] = useState<Member>();
  const [problem, setProblem] = useState<"none" | "changed" | "unknown">();
  /** Asking again after a lost answer repeats the same request. */
  const attempt = useRef<{ key: string; operation_id: string }>(undefined);
  // Their role can change while this is open, and they can leave.
  const target = others.find((member) => member.membership_id === chosen?.membership_id);
  const gone = chosen && !target;
  const invitations = useInvitations(props).data?.invitations.filter(
    ({ state, role, invited_by }) => state === "pending" && role === "admin" && invited_by === me,
  );
  const waiting = invitations?.some(({ email }) => email?.state === "queued");

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!target) {
      setProblem("none");
      trigger.current?.focus();
      return;
    }
    setPending(true);
    setProblem(undefined);
    const { membership_id: to, role: from } = target;
    const key = to + from;
    if (attempt.current?.key !== key) attempt.current = { key, operation_id: crypto.randomUUID() };
    const { operation_id } = attempt.current;
    let status = 0;
    try {
      const { response } = await client.POST("/api/workspaces/{workspace_id}/transfer", {
        ...privateRequest,
        signal: AbortSignal.timeout(15000),
        params: { path: { workspace_id } },
        body: {
          workspace: { actor, workspace_id, membership_id },
          ...{ operation_id, membership_id: to, from },
        },
      });
      status = response.status;
    } catch {
      // It may be saved. The list read next decides.
    }
    const at = Date.now();
    if (status === 401) whileShown(signedOut);
    if (status === 403) whileShown(recheck);
    const now = await reread();
    setPending(false);
    if (status === 204 || now?.some((m) => m.membership_id === to && m.role === "owner"))
      return done(target, at);
    const refused = status === 403 || status === 409;
    if (refused) attempt.current = undefined;
    setProblem(refused ? "changed" : "unknown");
  }

  const wrong = problem === "none" && !target;
  return (
    <form noValidate className="contents" onSubmit={(event) => void submit(event)}>
      <AlertDialogTitle>Transfer ownership of {workspace.name}?</AlertDialogTitle>
      <AlertDialogDescription>
        The new Owner can do everything you can now, including appointing Admins and deleting the
        workspace. Only they can give ownership back to you.
      </AlertDialogDescription>
      <div className="mt-1 flex flex-col gap-1.5">
        <span id="new-owner" className="font-medium">
          New Owner
        </span>
        <Select
          value={target?.membership_id ?? null}
          readOnly={pending}
          onValueChange={(next) => {
            // It also reports that the chosen one is no longer in the list.
            if (!next) return;
            setProblem(undefined);
            setChosen(others.find((member) => member.membership_id === next));
          }}
        >
          <SelectTrigger
            ref={trigger}
            aria-labelledby="new-owner new-owner-value"
            aria-invalid={wrong || undefined}
            aria-describedby={wrong ? "new-owner-problem" : undefined}
            className="w-full sm:h-9"
          >
            <span id="new-owner-value" className="min-w-0 truncate">
              <SelectValue>{() => target?.username ?? "Choose a member"}</SelectValue>
            </span>
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {others.map((member) => (
                <SelectItem key={member.membership_id} value={member.membership_id}>
                  <span className="wrap-anywhere">{member.username}</span>{" "}
                  <span className="text-text-2">{roleNames[member.role]}</span>
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        {wrong && !gone && <Problem id="new-owner-problem">Choose who becomes the Owner.</Problem>}
        {gone && (
          <Problem id="new-owner-problem">
            {chosen.username} is no longer a member. Choose someone else.
          </Problem>
        )}
      </div>
      {target && (
        <dl aria-live="polite" className="divide-y divide-hair rounded-xl border border-hair px-3">
          <Change name={target.username} from={roleNames[target.role]} to="Owner" />
          <Change name="You" from="Owner" to="Admin" />
        </dl>
      )}
      {!!invitations?.length && (
        <p className="text-pretty text-text-2">
          {invitations.length === 1
            ? "Your open invitation for an Admin stops"
            : `Your ${String(invitations.length)} open invitations for Admins stop`}{" "}
          working until the new Owner replaces {invitations.length === 1 ? "it" : "them"}, because
          only the Owner can invite Admins.
          {waiting && " An email that still waits to be sent isn’t sent until then."}
        </p>
      )}
      {problem === "changed" && target && (
        <Problem>{target.username}’s access or yours changed. Check it and try again.</Problem>
      )}
      {problem === "unknown" && (
        <Problem>Could not confirm the transfer. Try again. It won’t be done twice.</Problem>
      )}
      <Buttons pending={pending} label="Transfer ownership" doing="Transferring…" />
    </form>
  );
}

function Change({ name, from, to }: { name: string; from: string; to: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="min-w-0 font-medium wrap-anywhere">{name}</dt>
      <dd className="shrink-0">
        <span className="text-text-2">{from} to </span>
        {to}
      </dd>
    </div>
  );
}

/** Spaces and capitals are no reason to type a name again. */
const plain = (name: string) => name.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();

function Depart({
  act,
  workspace: { name, role },
  members,
  depart,
  pending,
  setPending,
}: Shared & { act: Departing; members: number | undefined; depart: Props["depart"] }) {
  const field = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<"name" | "refused" | "unknown">();
  const leaving = act === "leave";
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!leaving && plain(typed) !== plain(name)) {
      setProblem("name");
      field.current?.focus();
      return;
    }
    setPending(true);
    setProblem(undefined);
    const answer = await depart(act);
    // The page moves on to where this person can work.
    if (answer === "done") return;
    setPending(false);
    if (answer !== "signed_out") setProblem(answer);
  }
  return (
    <form noValidate className="contents" onSubmit={(event) => void submit(event)}>
      <AlertDialogTitle>
        {leaving ? "Leave" : "Delete"} {name}?
      </AlertDialogTitle>
      <AlertDialogDescription>
        {leaving
          ? "You lose access at once, in every window and on every device. To come back, you need a new invitation."
          : "This is for everyone and can’t be undone."}
      </AlertDialogDescription>
      {leaving ? (
        <Points
          title="What happens"
          points={[
            "Your own rail, with its order and folders, is deleted.",
            "Blocks you added stay for the others.",
            managesTeam(role) &&
              "Open invitations you made stop working until someone replaces them.",
            "Your account and other workspaces stay as they are.",
          ]}
        />
      ) : (
        <>
          <Points
            title="Deleted"
            points={[
              "All blocks, and everyone’s own rail",
              `Everyone’s access${members ? ` (${String(members)} ${members > 1 ? "members" : "member"})` : ""}`,
              "Open invitations, and their emails that wait to be sent",
            ]}
          />
          <Points
            title="Not deleted"
            points={[
              "Accounts and other workspaces",
              "The apps that blocks open, and what is in them",
            ]}
          />
          <p className="text-pretty text-text-2">
            An email the mail server already has can still arrive. Its link won’t work.
          </p>
          <label className="mt-1 flex flex-col gap-1.5 font-medium">
            <span className="wrap-anywhere">Type “{name}” to confirm</span>
            <Input
              ref={field}
              value={typed}
              readOnly={pending}
              onValueChange={(next) => {
                setTyped(next);
                if (problem === "name") setProblem(undefined);
              }}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={problem === "name" || undefined}
              aria-describedby={problem === "name" ? "name-problem" : undefined}
              className="surface-field h-11 min-w-0 rounded-lg px-2.5 font-normal outline-offset-1 focus-visible:outline-2 sm:h-9"
            />
          </label>
          {problem === "name" && (
            <Problem id="name-problem">This isn’t the name of the workspace.</Problem>
          )}
        </>
      )}
      {problem === "unknown" && (
        <Problem>
          Could not confirm that {leaving ? "you left" : "it was deleted"}. Try again. Trying twice
          does no harm.
        </Problem>
      )}
      {problem === "refused" && <Problem>Your access changed. Check it and try again.</Problem>}
      <Buttons
        {...{ pending }}
        destructive
        label={leaving ? "Leave" : "Delete workspace"}
        doing={leaving ? "Leaving…" : "Deleting…"}
      />
    </form>
  );
}

function Points({ title, points }: { title: string; points: (string | false)[] }) {
  return (
    <div>
      <p className="font-medium">{title}</p>
      <ul className="list-disc pl-4 text-pretty text-text-2 marker:text-text-3">
        {points.map((point) => point && <li key={point}>{point}</li>)}
      </ul>
    </div>
  );
}

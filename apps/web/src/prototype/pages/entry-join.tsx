// PROTOTYPE ONLY. An invitation, from the link to the workspace, with everything that can be wrong
// with it. Somebody who is signed in joins with one click; anybody else creates an account.
import { useState } from "react";

import { WORKSPACES } from "../data";
import { WorkspaceAvatar } from "../shared/identity";
import { Button } from "../ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "../ui/card";
import { FieldGroup } from "../ui/field";
import {
  AccountFields,
  enter,
  Head,
  Host,
  OWN_DOMAIN,
  Said,
  show,
  SignedInAs,
  submit,
  TextField,
  WithGoogle,
} from "./entry-parts";

const NAME = WORKSPACES[0]?.name ?? "";

/** Open a link that somebody has in a message, also where links do not open this app. */
export function PasteLink({ signedIn }: { signedIn: boolean }) {
  const [link, setLink] = useState("");
  const [invalid, setInvalid] = useState(false);
  return (
    <>
      <form
        noValidate
        onSubmit={submit(() => {
          if (!link.includes("/join#")) return setInvalid(true);
          show(signedIn ? "join-as" : "join");
        })}
      >
        <Card>
          <Head title="Join a workspace">Paste the invitation link you were sent.</Head>
          <CardContent className="flex flex-col gap-(--space-3)">
            <TextField
              label="Invitation link"
              value=""
              autoComplete="off"
              placeholder="https://…/join#…"
              autoFocus
              onChange={(value) => {
                setLink(value);
                setInvalid(false);
              }}
            />
            {invalid && (
              <p role="alert" className="text-pretty text-destructive">
                This isn’t a whole invitation link. It ends with /join# and a long code.
              </p>
            )}
          </CardContent>
          <CardFooter>
            <Button type="submit" className="w-full">
              Continue
            </Button>
          </CardFooter>
        </Card>
      </form>
      {signedIn ? (
        <SignedInAs label="Use another account" />
      ) : (
        <Button
          variant="ghost"
          className="mt-(--space-3) w-full"
          onClick={() => show("signin-create")}
        >
          Create a workspace
        </Button>
      )}
    </>
  );
}

function JoinHead() {
  const workspace = WORKSPACES[0];
  return (
    <CardHeader className="gap-3">
      {workspace && <WorkspaceAvatar workspace={workspace} size="md" />}
      <div className="flex flex-col gap-1">
        <CardTitle className="text-lg">Join {NAME}</CardTitle>
        <CardDescription className="text-pretty">
          <Host>mara</Host> invited you as an Editor.
        </CardDescription>
      </div>
    </CardHeader>
  );
}

/** For somebody without an account here. */
export function Join({ host, onGoogle }: { host: string; onGoogle: () => void }) {
  return (
    <form onSubmit={submit(enter)}>
      <Card>
        <JoinHead />
        <CardContent className="flex flex-col gap-(--space-4)">
          <WithGoogle onClick={onGoogle} />
          <FieldGroup>
            <p className="font-semibold">
              Create your account on <span className="wrap-anywhere">{host}</span>
            </p>
            <AccountFields username="jonas" />
          </FieldGroup>
        </CardContent>
        <CardFooter className="flex-col gap-(--space-2)">
          <Button type="submit" className="w-full">
            Create account and join
          </Button>
          <Button variant="ghost" className="w-full" onClick={() => show("join-signin")}>
            I already have an account
          </Button>
        </CardFooter>
      </Card>
    </form>
  );
}

/** For somebody who is signed in, or has just done that. */
export function JoinAs() {
  return (
    <>
      <Card>
        <JoinHead />
        <CardFooter>
          <Button className="w-full" onClick={enter}>
            Join as mara
          </Button>
        </CardFooter>
      </Card>
      <SignedInAs label="Use another account" />
    </>
  );
}

const REFUSALS: Record<string, { title: string; text: string }> = {
  "join-unknown": {
    title: "This invitation link isn’t valid",
    text: "Part of it may be missing. Copy the whole link, or ask for a new one.",
  },
  "join-used": {
    title: "This invitation was already used",
    text: "If that was you, sign in with the account you used. Otherwise ask for a new link.",
  },
  "join-revoked": {
    title: "This invitation was withdrawn",
    text: "Ask for a new link if you still need one.",
  },
  "join-replaced": {
    title: "This invitation was replaced by a newer one",
    text: "Use the latest link you were sent.",
  },
  "join-expired": { title: "This invitation has expired", text: "Ask for a new link." },
  "join-elsewhere": {
    title: "This invitation is for another Snowblocks",
    text: `It is for snow.glasswing.example, and you are at ${OWN_DOMAIN}. Open the link itself in your browser to use it. Nothing was sent.`,
  },
};

/** The other ends of an invitation link. Undefined for a step that is none of them. */
export function JoinEnds({ step }: { step: string }) {
  if (step === "join-member") {
    return (
      <Said
        title={`You’re already in ${NAME}`}
        text="You’re the Owner there, so you don’t need this link."
      >
        <Button onClick={enter}>Open {NAME}</Button>
      </Said>
    );
  }
  const refusal = REFUSALS[step];
  if (!refusal) return null;
  return (
    <Said {...refusal}>
      {step === "join-used" && <Button onClick={() => show("join-signin")}>Sign in</Button>}
      <Button
        variant={step === "join-used" ? "outline" : "default"}
        onClick={() => show("paste-link")}
      >
        Use another link
      </Button>
    </Said>
  );
}

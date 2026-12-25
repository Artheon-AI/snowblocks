// PROTOTYPE ONLY. Everything before the workspace: where Snowblocks runs, creating an account,
// signing in and joining. The desktop app does all of it itself. Only Google opens the browser,
// and it leads back here. A browser starts at the server it is on, so it skips the first screens.
//
// The step is the overlay "entry/<step>", so every screen has its own address.
import { ArrowUpRight, ChevronLeft, ChevronRight, Laptop, Link2, Server } from "lucide-react";
import { useEffect, useId, useState, type ComponentType } from "react";

import { cn } from "@/lib/utils";

import { WORKSPACES } from "../data";
import { closeOverlay, openOverlay } from "../nav";
import { SERVER_IP } from "../shared/address";
import { WindowButtons } from "../shared/window-buttons";
import { useProto } from "../state";
import { setTweak, useTweak } from "../tweaks";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card, CardContent, CardFooter } from "../ui/card";
import { Field, FieldGroup, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";
import { ConnectionEnds, Connections, NewAddress } from "./entry-connections";
import { Join, JoinAs, JoinEnds, PasteLink } from "./entry-join";
import {
  AccountFields,
  ENTRY,
  enter,
  Head,
  Host,
  OWN_DOMAIN,
  Said,
  show,
  SignedInAs,
  submit,
  TextField,
  TextLink,
  WithGoogle,
} from "./entry-parts";
import { INSTALL } from "./install";
import { Progress } from "./move-server";
import { CodeBlock } from "./settings-parts";
import { restartFirstRun } from "./start-model";

export default function Entry() {
  const step = useProto((s) => s.overlay?.slice(ENTRY.length)) ?? "signin";
  const app = useTweak("host") === "app";
  // Which server the forms talk to. A setup link and this machine change it.
  const [host, setHost] = useState(OWN_DOMAIN);
  const [from, setFrom] = useState("signin");
  // Whoever comes from a workspace is signed in, and goes back to it.
  const [signedIn] = useState(step === "paste-link" || step === "connections");

  const back: Record<string, string> = {
    ...(app && {
      server: "where",
      local: "where",
      connect: "where",
      create: host === "this machine" ? "where" : "server",
      signin: "connect",
      join: "connect",
      "new-address": "connections",
      known: "connections",
    }),
    ...(signedIn && app && { where: "connections" }),
    code: "signin",
    google: from,
    forgot: "signin",
    reset: "forgot",
    "signin-create": "paste-link",
    "join-signin": "join",
    ...(!signedIn && !app && { "paste-link": "signin" }),
  };
  const previous = back[step];

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-(--wash)">
      <div
        data-tauri-drag-region
        className="flex h-(--bar-h) shrink-0 items-center gap-2 pl-(--bar-start)"
      >
        {app && <WindowButtons />}
        {(previous ?? (signedIn && ["paste-link", "connections"].includes(step))) && (
          <Button
            variant="ghost"
            size="sm"
            className="text-text-2 hover:text-foreground"
            onClick={() => (previous ? show(previous) : closeOverlay())}
          >
            <ChevronLeft data-icon="inline-start" />
            Back
          </Button>
        )}
      </div>
      <div className="flex min-h-0 flex-1 overflow-y-auto px-(--space-4) pt-(--space-4) pb-[max(10vh,2rem)]">
        <div
          key={step}
          className={cn(
            "page-in m-auto w-full",
            ["where", "server", "connections"].includes(step) ? "max-w-md" : "max-w-sm",
          )}
        >
          {step === "where" && <Where />}
          {step === "server" && (
            <OnServer
              onLink={() => {
                setHost(SERVER_IP);
                show("create");
              }}
            />
          )}
          {step === "local" && (
            <OnThisMachine
              onDone={() => {
                setHost("this machine");
                show("create");
              }}
            />
          )}
          {step === "connect" && (
            <Connect
              onAddress={(address) => {
                setHost(address);
                show("signin");
              }}
              onInvitation={() => {
                setHost(OWN_DOMAIN);
                show("join");
              }}
            />
          )}
          {step === "create" && <CreateAccount host={host === OWN_DOMAIN ? SERVER_IP : host} />}
          {step === "setup" && <Setup />}
          {SIGN_IN[step] && (
            <SignIn
              step={step}
              host={host}
              onGoogle={() => {
                setFrom(step);
                if (app) show("google");
                else enter();
              }}
            />
          )}
          {step === "code" && <Code />}
          {step === "google" && <InBrowser onBack={() => show(from)} />}
          {step === "join" && (
            <Join
              host={host}
              onGoogle={() => {
                setFrom("join");
                if (app) show("google");
                else enter();
              }}
            />
          )}
          {step === "paste-link" && <PasteLink signedIn={signedIn} />}
          {step === "join-as" && <JoinAs />}
          <JoinEnds step={step} />
          {step === "forgot" && <Forgot />}
          {step === "reset" && <Reset />}
          {step === "connections" && <Connections />}
          {step === "new-address" && <NewAddress />}
          <ConnectionEnds step={step} />
          <Ends step={step} />
          {step === "command-line" && <CommandLine host={host} />}
          {step === "agent" && <Agent host={host} name="Claude Code (snowblocks)" />}
          {step === "agent-web" && <Agent host={host} name="Claude" to="claude.ai" />}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- a new Snowblocks

const CHOICES: {
  icon: ComponentType<{ className?: string }>;
  title: string;
  about: string;
  recommended?: boolean;
  to: string;
}[] = [
  {
    icon: Server,
    title: "On a server",
    about: "Always on, and open from any device.",
    recommended: true,
    to: "server",
  },
  {
    icon: Laptop,
    title: "On this machine",
    about: "Opens only here, while this machine is on.",
    to: "local",
  },
  {
    icon: Link2,
    title: "It already runs somewhere",
    about: "You have an address or an invitation.",
    to: "connect",
  },
];

/** The CLI asks the same question with the same words. */
function Where() {
  return (
    <Card className="gap-(--space-3) pb-0">
      <Head title="Where should Snowblocks run?" />
      <ul className="flex flex-col divide-y border-t">
        {CHOICES.map(({ icon: Icon, title, about, recommended, to }) => (
          <li key={to}>
            <button
              type="button"
              onClick={() => show(to)}
              className="flex w-full items-center gap-3 px-(--space-4) py-(--space-3-5) text-left outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <Icon className="size-[1.125rem] shrink-0 text-icon" />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex items-center gap-2 text-sm font-medium">
                  {title}
                  {recommended && <Badge variant="secondary">Recommended</Badge>}
                </span>
                <span className="text-sm text-pretty text-muted-foreground">{about}</span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-faint" />
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function OnServer({ onLink }: { onLink: () => void }) {
  const id = useId();
  const [link, setLink] = useState("");
  return (
    <form onSubmit={submit(onLink)}>
      <Card>
        <Head title="Install it on your server">
          Run this on the server, then paste the link it gives you.
        </Head>
        <CardContent className="flex flex-col gap-(--space-4)">
          <CodeBlock title="Terminal" code={INSTALL} />
          <Field>
            <FieldLabel htmlFor={id}>Setup link</FieldLabel>
            <Input
              id={id}
              value={link}
              onChange={(event) => setLink(event.target.value)}
              placeholder={`https://${SERVER_IP}/setup#…`}
              autoComplete="off"
              spellCheck={false}
              className="h-(--ctl-lg)"
            />
          </Field>
        </CardContent>
        <CardFooter>
          <Button type="submit" className="w-full">
            Continue
          </Button>
        </CardFooter>
      </Card>
    </form>
  );
}

const LOCAL_STEPS = ["Download the server", "Prepare the database", "Start Snowblocks"];

function OnThisMachine({ onDone }: { onDone: () => void }) {
  const [done, setDone] = useState(0);
  useEffect(() => {
    const timer = window.setTimeout(
      () => (done === LOCAL_STEPS.length ? onDone() : setDone(done + 1)),
      900,
    );
    return () => window.clearTimeout(timer);
  }, [done, onDone]);
  return (
    <Card>
      <Head title="Setting up this machine">
        It keeps running in the background and starts when you log in. You can change that in
        Settings.
      </Head>
      <CardContent>
        <Progress steps={LOCAL_STEPS} done={done} />
      </CardContent>
    </Card>
  );
}

function CreateAccount({ host }: { host: string }) {
  return (
    <form
      onSubmit={submit(() => {
        // A new, empty Snowblocks: it asks for the workspace's name next, then Get started.
        restartFirstRun();
        setTweak("domain", host === "this machine" ? "local" : "ip");
      })}
    >
      <Card>
        <Head title="Create your account">
          On <Host>{host}</Host>. You will be its administrator.
        </Head>
        <CardContent>
          <FieldGroup>
            <AccountFields username="mara" />
          </FieldGroup>
        </CardContent>
        <CardFooter>
          <Button type="submit" className="w-full">
            Create account
          </Button>
        </CardFooter>
      </Card>
    </form>
  );
}

// ---------------------------------------------------------------- one that already runs

function Connect({
  onAddress,
  onInvitation,
}: {
  onAddress: (address: string) => void;
  onInvitation: () => void;
}) {
  const id = useId();
  const [value, setValue] = useState("");
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    if (!checking) return undefined;
    const timer = window.setTimeout(() => {
      const clean = value.trim().replace(/^https?:\/\//, "");
      if (clean.includes("/join")) onInvitation();
      else onAddress(clean.replace(/\/.*$/, "") || OWN_DOMAIN);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [checking, value, onAddress, onInvitation]);
  return (
    <form onSubmit={submit(() => setChecking(true))}>
      <Card>
        <Head title="Connect to Snowblocks">
          Paste the invitation you got, or type the address your team uses.
        </Head>
        <CardContent>
          <Field>
            <FieldLabel htmlFor={id}>Invitation or address</FieldLabel>
            <Input
              id={id}
              value={value}
              onChange={(event) => setValue(event.target.value)}
              placeholder={OWN_DOMAIN}
              autoComplete="off"
              spellCheck={false}
              autoFocus
              className="h-(--ctl-lg)"
            />
          </Field>
        </CardContent>
        <CardFooter>
          <Button type="submit" className="w-full" disabled={checking}>
            {checking && <Spinner data-icon="inline-start" />}
            Continue
          </Button>
        </CardFooter>
      </Card>
    </form>
  );
}

/**
 * A browser on a server that nobody has set up yet. The setup link carries the code, so only
 * somebody who typed the address by hand is asked for it.
 */
function Setup() {
  return (
    <form
      onSubmit={submit(() => {
        restartFirstRun();
        setTweak("domain", "ip");
      })}
    >
      <Card>
        <Head title="Set up Snowblocks">
          Create the first account. It will be the administrator.
        </Head>
        <CardContent>
          <FieldGroup>
            <TextField
              label="Setup code"
              value="a synthetic code"
              type="password"
              autoComplete="one-time-code"
              hint={
                <>
                  Run <code className="font-mono text-xs">snowblocks server setup-code</code> on the
                  server to get one.
                </>
              }
              autoFocus
            />
            <AccountFields username="mara" autoFocus={false} />
          </FieldGroup>
        </CardContent>
        <CardFooter>
          <Button type="submit" className="w-full">
            Create account
          </Button>
        </CardFooter>
      </Card>
    </form>
  );
}

/** The same form with another reason to be here. The first one is the plain sign-in. */
const SIGN_IN: Record<string, { title: string; text?: string }> = {
  signin: { title: "Sign in" },
  ended: {
    title: "Your session ended. Sign in again.",
    text: "You were logged out on this device, or your password changed. If that wasn’t you, set a new password.",
  },
  "signin-create": {
    title: "Sign in to create a workspace",
    text: "Only an administrator can create one.",
  },
  "reset-done": {
    title: "Your new password is set",
    text: "You’re logged out everywhere, so sign in with the new one.",
  },
  "join-signin": { title: `Sign in to join ${WORKSPACES[0]?.name ?? ""}` },
};

function SignIn({ step, host, onGoogle }: { step: string; host: string; onGoogle: () => void }) {
  const second = useTweak("login") === "code";
  const about = SIGN_IN[step];
  const next = () => {
    if (step === "join-signin") show("join-as");
    else if (second) show("code");
    else enter();
  };
  return (
    <>
      <form onSubmit={submit(next)}>
        <Card>
          <Head title={about?.title}>
            {about?.text ?? (
              <>
                To <Host>{host}</Host>
              </>
            )}
          </Head>
          <CardContent className="flex flex-col gap-(--space-4)">
            <WithGoogle onClick={onGoogle} />
            <FieldGroup>
              <TextField label="Username or email" value="mara" autoComplete="username" autoFocus />
              <TextField
                label="Password"
                value="a long synthetic password"
                type="password"
                autoComplete="current-password"
                aside={<TextLink onClick={() => show("forgot")}>Forgot your password?</TextLink>}
              />
            </FieldGroup>
          </CardContent>
          <CardFooter>
            <Button type="submit" className="w-full">
              Sign in
            </Button>
          </CardFooter>
        </Card>
      </form>
      {(step === "signin" || step === "ended") && (
        <Button
          variant="ghost"
          className="mt-(--space-3) w-full"
          onClick={() => show("paste-link")}
        >
          Join or create a workspace
        </Button>
      )}
    </>
  );
}

function Code() {
  const id = useId();
  const [code, setCode] = useState("");
  return (
    <form onSubmit={submit(enter)}>
      <Card>
        <Head title="Enter your code">Open your authenticator app and type the six digits.</Head>
        <CardContent>
          <Field>
            <FieldLabel htmlFor={id}>Code</FieldLabel>
            <Input
              id={id}
              value={code}
              onChange={(event) => {
                const next = event.target.value.replace(/\D/g, "").slice(0, 6);
                setCode(next);
                if (next.length === 6) window.setTimeout(enter, 250);
              }}
              placeholder="000000"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              className="h-(--ctl-lg) font-mono tracking-[0.2em]"
            />
          </Field>
        </CardContent>
        <CardFooter>
          <Button type="submit" className="w-full">
            Continue
          </Button>
        </CardFooter>
      </Card>
    </form>
  );
}

/** Google does not allow its sign-in inside an app, so the browser opens for this one step. */
function InBrowser({ onBack }: { onBack: () => void }) {
  useEffect(() => {
    const timer = window.setTimeout(enter, 3200);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <Card>
      <Head title="Continue in your browser">
        Google opened there. This window goes on by itself when you are done.
      </Head>
      <CardContent className="flex items-center gap-2.5 text-sm text-muted-foreground">
        <Spinner className="size-4" />
        Waiting for Google
      </CardContent>
      <CardFooter className="gap-2">
        <Button variant="outline" className="flex-1">
          Open it again
          <ArrowUpRight data-icon="inline-end" />
        </Button>
        <Button variant="ghost" onClick={onBack}>
          Cancel
        </Button>
      </CardFooter>
    </Card>
  );
}

/**
 * The link that `snowblocks login` prints leads here, on any device. Opening it does nothing. Whoever
 * sent the link could be a stranger, so the page asks for the code and says what they would get.
 */
function CommandLine({ host }: { host: string }) {
  return (
    <>
      <Card>
        <Head title="Sign in to the command line?">
          A terminal that calls itself <Host>mara-vps</Host> wants to use <Host>{host}</Host> as{" "}
          <Host>mara</Host>.
        </Head>
        <CardContent className="flex flex-col gap-(--space-4)">
          <p className="rounded-lg border bg-(--wash) py-(--space-4) text-center font-mono text-2xl tracking-[0.12em]">
            BXKR-PMTW
          </p>
          <p className="text-sm text-pretty text-muted-foreground">
            Allow it only if you started this and your terminal shows the same code. It can then do
            everything you can.
          </p>
        </CardContent>
        <CardFooter className="gap-2">
          <Button variant="outline" className="flex-1" onClick={() => show("command-line-refused")}>
            Don’t allow
          </Button>
          <Button className="flex-1" onClick={() => show("command-line-allowed")}>
            Allow
          </Button>
        </CardFooter>
      </Card>
      <SignedInAs label="Use another account" />
    </>
  );
}

/**
 * An agent opens this in the browser when somebody adds Snowblocks to it. The name is what the agent
 * says about itself, so the page also says where the access goes, which nobody can make up.
 */
function Agent({ host, name, to }: { host: string; name: string; to?: string }) {
  return (
    <>
      <Card>
        <Head title={`Connect ${name}?`}>
          It wants to use <Host>{host}</Host> as <Host>mara</Host>.
        </Head>
        <CardContent className="flex flex-col gap-(--space-3) text-sm text-pretty">
          <p className="rounded-lg border bg-(--wash) p-(--space-3)">
            {to ? (
              <>
                The access goes to <Host>{to}</Host>.
              </>
            ) : (
              <>
                The access goes to a program on <Host>this machine</Host>.
              </>
            )}
          </p>
          <p className="text-muted-foreground">
            Allow it only if you just started this. It can then do everything you can, except change
            your password or sign in anyone else. You can disconnect it in Settings.
          </p>
        </CardContent>
        <CardFooter className="gap-2">
          <Button variant="outline" className="flex-1" onClick={() => show("agent-refused")}>
            Don’t allow
          </Button>
          <Button className="flex-1" onClick={() => show("agent-allowed")}>
            Allow
          </Button>
        </CardFooter>
      </Card>
      <SignedInAs label="Use another account" />
    </>
  );
}

/** Snowblocks sends no email, so an administrator makes the link in Settings and hands it over. */
function Forgot() {
  return (
    <Card>
      <Head title="Forgot your password?">
        Ask your administrator for a link to set a new one. If that’s you, run{" "}
        <code className="font-mono text-xs text-foreground">snowblocks server recover</code> on the
        machine that runs Snowblocks.
      </Head>
      <CardFooter className="gap-2">
        <Button className="flex-1" onClick={() => show("reset")}>
          I have a link
        </Button>
        <Button variant="ghost" onClick={() => show("signin")}>
          Back
        </Button>
      </CardFooter>
    </Card>
  );
}

function Reset() {
  const id = useId();
  return (
    <form onSubmit={submit(() => show("reset-done"))}>
      <Card>
        <Head title="Set a new password">
          For <Host>mara</Host>
        </Head>
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={id}>Link from your administrator</FieldLabel>
              <Input
                id={id}
                defaultValue={`https://${OWN_DOMAIN}/reset#…`}
                autoComplete="off"
                spellCheck={false}
                autoFocus
                className="h-(--ctl-lg)"
              />
            </Field>
            <TextField
              label="New password"
              value="a long synthetic password"
              type="password"
              autoComplete="new-password"
              hint="At least 15 characters."
            />
            <p className="text-pretty text-text-2">
              This logs you out everywhere, and changes that aren’t saved yet are lost.
            </p>
          </FieldGroup>
        </CardContent>
        <CardFooter>
          <Button type="submit" className="w-full">
            Set password
          </Button>
        </CardFooter>
      </Card>
    </form>
  );
}

// ---------------------------------------------------------------- one thing to say

const ENDS: Record<string, { title: string; text?: string; to?: [string, () => void][] }> = {
  "command-line-allowed": {
    title: "You allowed it",
    text: "Go back to the terminal. It signs in when it asks next. You can end its session in Settings.",
  },
  "command-line-refused": {
    title: "Nobody was signed in",
    text: "If you didn’t start this, you can close the page.",
  },
  "command-line-used": {
    title: "This link was already used",
    text: "If you allowed it, go back to the terminal. You can end its session in Settings.",
  },
  "command-line-expired": {
    title: "This link has expired",
    text: "It works for 10 minutes. Go back to the terminal and start again.",
  },
  "command-line-unknown": {
    title: "This sign-in link isn’t valid",
    text: "Go back to the terminal and start again.",
  },
  // The agent shows a page of its own after these two. They stand in for it here.
  "agent-allowed": { title: "Your agent is connected", text: "You can go back to it." },
  "agent-refused": { title: "Nothing was connected", text: "You can close this page." },
  "agent-expired": {
    title: "This request has expired",
    text: "Go back to your agent and connect it again.",
  },
  "agent-unknown": {
    title: "This request isn’t valid",
    text: "It doesn’t say where the access should go, so nothing was connected. Go back to your agent and connect it again.",
  },
  "reset-used": {
    title: "This link was already used",
    text: "If you set your password with it, sign in with that one. If it wasn’t you, ask for a new link now.",
    to: [["Ask for a new link", () => show("forgot")]],
  },
  "reset-expired": {
    title: "This link has expired",
    text: "Ask for a new one.",
    to: [["Ask for a new link", () => show("forgot")]],
  },
  "no-workspaces": {
    title: "No workspaces yet",
    to: [
      ["New workspace", () => openOverlay("new-workspace")],
      ["Join a workspace", () => show("paste-link")],
    ],
  },
  "cannot-create": {
    title: "You can’t create a workspace here",
    text: "Only an administrator can. Ask them for one, or join your team with an invitation link.",
    to: [["Join a workspace", () => show("paste-link")]],
  },
  "access-ended": {
    title: "Your access to this workspace ended",
    text: "You’re no longer a member, or it was deleted. Your account still works.",
    to: [[`Open ${WORKSPACES[0]?.name ?? ""}`, enter]],
  },
  stopped: {
    title: "Snowblocks is stopped",
    text: "Your data is still on this machine.",
    to: [["Start", enter]],
  },
  "connection-lost": {
    title: "Connection lost",
    text: "Check your connection and try again.",
    to: [["Retry", enter]],
  },
};

/** Screens that somebody meets when something ended, went wrong or is not there yet. */
function Ends({ step }: { step: string }) {
  const end = ENDS[step];
  if (!end) return null;
  return (
    <>
      <Said title={end.title} text={end.text}>
        {end.to?.map(([label, run], index) => (
          <Button key={label} variant={index === 0 ? "default" : "outline"} onClick={run}>
            {label}
          </Button>
        ))}
      </Said>
      {["no-workspaces", "cannot-create", "access-ended"].includes(step) && <SignedInAs />}
    </>
  );
}

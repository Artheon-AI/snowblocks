// PROTOTYPE ONLY. Everything before the workspace: where Snowblocks runs, creating an account,
// signing in and joining. The desktop app does all of it itself. Only Google opens the browser,
// and it leads back here. A browser starts at the server it is on, so it skips the first screens.
//
// The step is the overlay "entry/<step>", so every screen has its own address.
import { ArrowUpRight, ChevronLeft, ChevronRight, Laptop, Link2, Server } from "lucide-react";
import {
  useEffect,
  useId,
  useState,
  type ComponentType,
  type FormEvent,
  type ReactNode,
} from "react";

import { cn } from "@/lib/utils";

import { WORKSPACES } from "../data";
import { closeOverlay, openOverlay } from "../nav";
import { WindowButtons } from "../shared/window-buttons";
import { SERVER_IP } from "../shared/address";
import { WorkspaceAvatar } from "../shared/identity";
import { store, useProto } from "../state";
import { setTweak, useTweak } from "../tweaks";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "../ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";
import { INSTALL } from "./install";
import { Progress } from "./move-server";
import { CodeBlock } from "./settings-parts";
import { restartFirstRun } from "./start-model";

type Step =
  | "where"
  | "server"
  | "local"
  | "connect"
  | "create"
  | "signin"
  | "code"
  | "google"
  | "join"
  | "forgot"
  | "reset"
  | "command-line";

export const ENTRY = "entry/";
const show = (step: Step) => openOverlay(`${ENTRY}${step}`);

const OWN_DOMAIN = "blocks.tidewater.example";
/** The server answers and the person is in. */
function enter() {
  setTweak("scenario", "mix");
  store.set({ at: "home", settings: null, peek: null });
  closeOverlay();
}

export default function Entry() {
  const step = useProto((s) => s.overlay?.slice(ENTRY.length)) as Step;
  const app = useTweak("host") === "app";
  // Which server the forms talk to. A setup link and this machine change it.
  const [host, setHost] = useState(OWN_DOMAIN);
  const [from, setFrom] = useState<Step>("signin");

  const back: Partial<Record<Step, Step>> = app
    ? {
        server: "where",
        local: "where",
        connect: "where",
        create: host === "this machine" ? "where" : "server",
        signin: "connect",
        join: "connect",
        code: "signin",
        google: from,
        forgot: "signin",
        reset: "forgot",
      }
    : { code: "signin", google: from, forgot: "signin", reset: "forgot" };
  const previous = back[step];

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-(--wash)">
      <div
        data-tauri-drag-region
        className="flex h-(--bar-h) shrink-0 items-center gap-2 pl-(--bar-start)"
      >
        {app && <WindowButtons />}
        {previous && (
          <Button
            variant="ghost"
            size="sm"
            className="text-text-2 hover:text-foreground"
            onClick={() => show(previous)}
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
            step === "where" || step === "server" ? "max-w-md" : "max-w-sm",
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
          {step === "signin" && (
            <SignIn
              host={host}
              onGoogle={() => {
                setFrom("signin");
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
          {step === "forgot" && <Forgot />}
          {step === "reset" && <Reset />}
          {step === "command-line" && <CommandLine host={host} />}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- pieces

function Head({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <CardHeader>
      <CardTitle className="text-lg">{title}</CardTitle>
      {children !== undefined && (
        <CardDescription className="text-pretty">{children}</CardDescription>
      )}
    </CardHeader>
  );
}

/** The app has no address bar, so each form names the server that gets the password. */
function Host({ children }: { children: ReactNode }) {
  return <span className="font-medium text-foreground">{children}</span>;
}

function TextField({
  label,
  value,
  type = "text",
  autoComplete,
  hint,
  aside,
  autoFocus = false,
}: {
  label: string;
  value: string;
  type?: string;
  autoComplete: string;
  hint?: string;
  aside?: ReactNode;
  autoFocus?: boolean;
}) {
  const id = useId();
  return (
    <Field>
      <div className="flex items-center justify-between gap-2">
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        {aside}
      </div>
      <Input
        id={id}
        type={type}
        defaultValue={value}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        className="h-9"
      />
      {hint && <FieldDescription>{hint}</FieldDescription>}
    </Field>
  );
}

function TextLink({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-sm text-sm text-text-2 underline decoration-hair-3 underline-offset-3 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </button>
  );
}

const submit = (run: () => void) => (event: FormEvent) => {
  event.preventDefault();
  run();
};

/** Shown once an administrator has turned Google on. Without it there is no trace of it. */
function WithGoogle({ onClick }: { onClick: () => void }) {
  if (useTweak("login") !== "google") return null;
  return (
    <div className="flex flex-col gap-(--space-4)">
      <Button type="button" variant="outline" size="lg" className="w-full" onClick={onClick}>
        Continue with Google
      </Button>
      <div className="flex items-center gap-3 text-xs text-faint">
        <span className="h-px flex-1 bg-hair" />
        or
        <span className="h-px flex-1 bg-hair" />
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
  to: Step;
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
    about: "Opens only here, while this machine is on. You can move to a server later.",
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
              className="h-9"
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
        Snowblocks runs in the background and starts with the machine.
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
            <TextField label="Username" value="mara" autoComplete="username" autoFocus />
            <TextField
              label="Email"
              value="mara@tidewater.example"
              type="email"
              autoComplete="email"
            />
            <TextField
              label="Password"
              value="a long synthetic password"
              type="password"
              autoComplete="new-password"
              hint="At least 15 characters."
            />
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
              className="h-9"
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

function SignIn({ host, onGoogle }: { host: string; onGoogle: () => void }) {
  const second = useTweak("login") === "code";
  return (
    <form onSubmit={submit(() => (second ? show("code") : enter()))}>
      <Card>
        <Head title="Sign in">
          To <Host>{host}</Host>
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
              className="h-9 font-mono tracking-[0.2em]"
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

function Join({ host, onGoogle }: { host: string; onGoogle: () => void }) {
  const workspace = WORKSPACES[0];
  if (!workspace) return null;
  return (
    <form onSubmit={submit(enter)}>
      <Card>
        <CardHeader className="gap-3">
          <WorkspaceAvatar workspace={workspace} size="md" />
          <div className="flex flex-col gap-1">
            <CardTitle className="text-lg">Join {workspace.name}</CardTitle>
            <CardDescription className="text-pretty">
              Mara Voss invited you. Create your account on <Host>{host}</Host>.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-(--space-4)">
          <WithGoogle onClick={onGoogle} />
          <FieldGroup>
            <TextField label="Username" value="jonas" autoComplete="username" autoFocus />
            <TextField
              label="Email"
              value="jonas@tidewater.example"
              type="email"
              autoComplete="email"
            />
            <TextField
              label="Password"
              value="a long synthetic password"
              type="password"
              autoComplete="new-password"
              hint="At least 15 characters."
            />
          </FieldGroup>
        </CardContent>
        <CardFooter className="flex-col gap-(--space-3)">
          <Button type="submit" className="w-full">
            Join
          </Button>
          <TextLink onClick={() => show("signin")}>I already have an account here</TextLink>
        </CardFooter>
      </Card>
    </form>
  );
}

/**
 * The link that `snowblocks login` prints leads here, on any device. Opening it does nothing. Whoever
 * sent the link could be a stranger, so the page asks for the code and says what they would get.
 */
function CommandLine({ host }: { host: string }) {
  const [answer, setAnswer] = useState<"allowed" | "refused" | null>(null);
  if (answer) {
    return (
      <Card>
        <Head title={answer === "allowed" ? "You’re signed in there" : "Nobody was signed in"}>
          {answer === "allowed"
            ? "Go back to the terminal. You can end this session in Settings."
            : "If you didn’t start this, you can close the page."}
        </Head>
      </Card>
    );
  }
  return (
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
        <Button variant="outline" className="flex-1" onClick={() => setAnswer("refused")}>
          Don’t allow
        </Button>
        <Button className="flex-1" onClick={() => setAnswer("allowed")}>
          Allow
        </Button>
      </CardFooter>
    </Card>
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
    <form onSubmit={submit(() => show("signin"))}>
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
                className="h-9"
              />
            </Field>
            <TextField
              label="New password"
              value="a long synthetic password"
              type="password"
              autoComplete="new-password"
              hint="At least 15 characters."
            />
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

// PROTOTYPE ONLY. What the entry screens share: their addresses, the card's head, a field, and who
// is signed in.
import { useId, type FormEvent, type ReactNode } from "react";

import { closeOverlay, openOverlay } from "../nav";
import { store } from "../state";
import { setTweak, useTweak } from "../tweaks";
import { Button } from "../ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../ui/card";
import { Field, FieldDescription, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";

export const ENTRY = "entry/";
export const show = (step: string) => openOverlay(`${ENTRY}${step}`);

export const OWN_DOMAIN = "blocks.tidewater.example";

/** The server answers and the person is in. */
export function enter() {
  setTweak("scenario", "mix");
  store.set({ at: "home", settings: null, peek: null });
  closeOverlay();
}

export const submit = (run: () => void) => (event: FormEvent) => {
  event.preventDefault();
  run();
};

export function Head({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <CardHeader>
      <CardTitle className="text-lg text-balance wrap-anywhere">{title}</CardTitle>
      {children !== undefined && (
        <CardDescription className="text-pretty wrap-anywhere">{children}</CardDescription>
      )}
    </CardHeader>
  );
}

/** A screen that says one thing and has the ways on under it. */
export function Said({
  title,
  text,
  children,
}: {
  title: ReactNode;
  text?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Card>
      <Head title={title}>{text}</Head>
      {children !== undefined && (
        <CardContent className="flex flex-col gap-(--space-2)">{children}</CardContent>
      )}
    </Card>
  );
}

/** Something a sentence depends on: the server that gets the password, or a name. */
export function Host({ children }: { children: ReactNode }) {
  return <span className="font-medium text-foreground">{children}</span>;
}

export function TextField({
  label,
  value,
  type = "text",
  autoComplete,
  placeholder,
  hint,
  aside,
  autoFocus = false,
  onChange,
}: {
  label: string;
  value: string;
  type?: string;
  autoComplete: string;
  placeholder?: string;
  hint?: ReactNode;
  aside?: ReactNode;
  autoFocus?: boolean;
  onChange?: (value: string) => void;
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
        placeholder={placeholder}
        autoFocus={autoFocus}
        autoCapitalize="none"
        spellCheck={false}
        onChange={(event) => onChange?.(event.target.value)}
        className="h-(--ctl-lg)"
      />
      {hint && <FieldDescription>{hint}</FieldDescription>}
    </Field>
  );
}

/** What a new account needs, wherever it is made. */
export function AccountFields({
  username,
  autoFocus = true,
}: {
  username: string;
  autoFocus?: boolean;
}) {
  return (
    <>
      <TextField label="Username" value={username} autoComplete="username" autoFocus={autoFocus} />
      <TextField
        label="Email address"
        value={`${username}@tidewater.example`}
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
    </>
  );
}

export function TextLink({ children, onClick }: { children: ReactNode; onClick: () => void }) {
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

/** Under a screen that acts for somebody: who it is, and the way out. */
export function SignedInAs({ label = "Log out" }: { label?: string }) {
  return (
    <footer className="mt-(--space-4) flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-1 text-sm text-text-2">
      <p>
        Signed in as <Host>mara</Host>
      </p>
      <TextLink onClick={() => show("signin")}>{label}</TextLink>
    </footer>
  );
}

/** Shown once an administrator has turned Google on. Without it there is no trace of it. */
export function WithGoogle({ onClick }: { onClick: () => void }) {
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

import { Input } from "@base-ui/react/input";
import { useId, type ComponentProps, type ReactNode } from "react";

/** One labelled field. What is wrong with it takes the place of its hint, and is announced. */
export function Field({
  label,
  hint,
  error,
  ...props
}: Omit<ComponentProps<typeof Input>, "className"> & {
  label: string;
  hint?: ReactNode;
  error?: string | false | undefined;
}) {
  const id = useId();
  const help = error || hint;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      <Input
        autoCapitalize="none"
        spellCheck={false}
        {...props}
        id={id}
        aria-invalid={!!error || undefined}
        aria-describedby={help ? id + "-help" : undefined}
        className="surface-field h-11 min-w-0 rounded-lg px-2.5 outline-offset-1 focus-visible:outline-2 aria-invalid:border-destructive sm:h-9"
      />
      {help && (
        <p
          id={id + "-help"}
          // Another element, so that a screen reader hears what is new.
          key={error ? "error" : "hint"}
          role={error ? "alert" : undefined}
          className={"text-pretty " + (error ? "text-destructive" : "text-text-2")}
        >
          {help}
        </p>
      )}
    </div>
  );
}

/** Tells a password manager whose password a form is about. Nobody sees or reaches it. */
export function Whose({ username }: { username: string }) {
  return (
    <input
      hidden
      readOnly
      type="text"
      name="username"
      autoComplete="username"
      value={username}
      tabIndex={-1}
    />
  );
}
export const emailHelp = "Enter a whole address, such as name@example.com.";
export const passwordHint = "Use 15 to 256 characters.";
export const passwordHelp =
  "Use 15 to 256 characters. Avoid common passwords, your username and repeated patterns.";
/** Why the instance did not get to it. Nothing happened then. */
export const heldUp: Partial<Record<string, string>> = {
  rate_limited: "Too many attempts. Wait a minute and try again.",
  busy: "This instance is busy and changed nothing. Try again in a moment.",
};

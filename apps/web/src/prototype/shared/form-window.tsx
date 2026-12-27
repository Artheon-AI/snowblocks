// PROTOTYPE ONLY. The two kinds of window that ask for something, as in the live app: a form, and
// a question before something that is not undone by closing a window. Both end in two buttons at
// the right, which share the width on a phone.
import { Check, Copy } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";

/** A window around a form. */
export function FormWindow({
  title,
  description,
  close,
  onSubmit,
  submit,
  wide = false,
  children,
}: {
  title: string;
  /** Room for two things side by side. */
  wide?: boolean;
  description?: ReactNode;
  close: () => void;
  onSubmit?: () => void;
  /** The label of the button that sends the form. Without it the window brings its own. */
  submit?: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent
        ref={box}
        showCloseButton={false}
        // A field takes the focus. Without one the window does, not the first button in it.
        initialFocus={() => {
          if (box.current?.contains(document.activeElement)) return false;
          return box.current?.querySelector("input:not([type=file]), textarea, [aria-haspopup]")
            ? true
            : box.current;
        }}
        className={cn(
          "max-h-[calc(100dvh-1rem)] max-w-[calc(100%-1rem)] overflow-y-auto",
          wide ? "sm:max-w-2xl" : "sm:max-w-md",
        )}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description !== undefined && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form
          noValidate
          className="flex min-w-0 flex-col gap-(--space-4)"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            onSubmit?.();
          }}
        >
          {children}
          {submit !== undefined && (
            <DialogFooter>
              <Button type="button" variant="outline" onClick={close}>
                Cancel
              </Button>
              <Button type="submit">{submit}</Button>
            </DialogFooter>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A question that has to be answered before anything else in the app. */
export function Question({
  title,
  text,
  action,
  destructive = false,
  disabled = false,
  over = false,
  close,
  onConfirm,
  children,
}: {
  title: string;
  text: ReactNode;
  action: string;
  destructive?: boolean;
  disabled?: boolean;
  /** It is about what is not saved yet in the window under it, which stays in view. */
  over?: boolean;
  close: () => void;
  onConfirm: () => void;
  children?: ReactNode;
}) {
  return (
    <AlertDialog open onOpenChange={(open) => !open && close()}>
      <AlertDialogContent over={over}>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>{text}</AlertDialogDescription>
        <form
          noValidate
          className="flex flex-col gap-(--space-4)"
          onSubmit={(event) => {
            event.preventDefault();
            if (!disabled) onConfirm();
          }}
        >
          {children && (
            <div className="flex flex-col gap-(--space-4) pt-(--space-2)">{children}</div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              type="submit"
              variant={destructive ? "destructive" : "default"}
              disabled={disabled}
            >
              {action}
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** One labelled field. What is wrong with it takes the place of its hint. */
export function TextField({
  label,
  value,
  onChange,
  hint,
  error,
  type = "text",
  placeholder,
  autoFocus = false,
  selects = false,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  error?: string | false | undefined;
  type?: "text" | "password" | "email" | "url";
  placeholder?: string;
  autoFocus?: boolean;
  /** What it starts with is a suggestion, so typing replaces it. */
  selects?: boolean;
  /** Stands at the end of the field's own line. */
  children?: ReactNode;
}) {
  const id = useId();
  const help = error || hint;
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-(--space-1-5)">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      <Input
        id={id}
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        autoFocus={autoFocus}
        onFocus={selects ? (event) => event.currentTarget.select() : undefined}
        aria-invalid={!!error || undefined}
        aria-describedby={help ? `${id}-help` : undefined}
      />
      {help && (
        <p
          id={`${id}-help`}
          role={error ? "alert" : undefined}
          className={cn("text-pretty", error ? "text-destructive" : "text-text-2")}
        >
          {help}
        </p>
      )}
      {children}
    </div>
  );
}

/** One of several small choices: an icon or a colour. */
export function Choices({ legend, children }: { legend: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-(--space-1-5) font-medium">{legend}</legend>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-0.5 sm:grid-cols-[repeat(auto-fill,minmax(2.25rem,1fr))]">
        {children}
      </div>
    </fieldset>
  );
}

export function Choice({
  name,
  label,
  checked,
  onPick,
  children,
}: {
  name: string;
  label: string;
  checked: boolean;
  onPick: () => void;
  children: ReactNode;
}) {
  return (
    <label
      title={label}
      className="grid h-(--ctl) cursor-pointer place-items-center rounded-lg text-icon hover:bg-(--wash-on) has-checked:bg-(--wash-press) has-checked:text-foreground has-focus-visible:outline-2 [&_svg]:size-4"
    >
      <input
        type="radio"
        name={name}
        aria-label={label}
        className="peer sr-only"
        checked={checked}
        onChange={onPick}
      />
      {children}
    </label>
  );
}
/** Around the colour that is picked. */
export const PICKED_COLOUR =
  "size-5 rounded-md peer-checked:outline-2 peer-checked:outline-offset-2 peer-checked:outline-solid peer-checked:outline-foreground";

/** The only moment in which anyone sees a link that was just made. */
export function CopyLink({
  label,
  link,
  hint,
  copied: after,
  done,
}: {
  label: string;
  link: string;
  /** What to know before copying it, and after. */
  hint: string;
  copied: string;
  done: () => void;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const [copied, setCopied] = useState(false);
  // It replaces the control that asked for it.
  useEffect(() => button.current?.focus(), []);
  const Icon = copied ? Check : Copy;
  return (
    <div className="flex flex-col gap-(--space-1-5)">
      <label className="font-medium wrap-anywhere" htmlFor={id}>
        {label}
      </label>
      <div className="relative">
        <Input
          id={id}
          readOnly
          value={link}
          onFocus={(event) => event.currentTarget.select()}
          className="h-(--ctl-lg) pr-10 font-mono text-xs md:text-xs"
        />
        <button
          ref={button}
          type="button"
          aria-label="Copy link"
          title="Copy link"
          onClick={() => {
            // The clipboard can be refused inside the device frame. The prototype carries on.
            void navigator.clipboard?.writeText(link).catch(() => undefined);
            setCopied(true);
          }}
          className="press absolute inset-y-0 right-0 grid w-9 place-items-center rounded-lg text-icon hover:text-foreground"
        >
          <Icon aria-hidden className={cn("size-4", copied && "text-mark-green")} />
        </button>
      </div>
      <p role="status" className="text-pretty text-text-2">
        {copied ? after : hint}
      </p>
      <Button type="button" className="mt-(--space-2-5) self-end max-sm:w-full" onClick={done}>
        Done
      </Button>
    </div>
  );
}

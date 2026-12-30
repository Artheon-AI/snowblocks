import { Dialog } from "@base-ui/react/dialog";
import { useRef, type ReactNode, type ComponentProps } from "react";

import { Close } from "@/components/window";
import { useHeldFocus } from "@/lib/focus";
import { cn } from "@/lib/utils";

export const field =
  "surface-field h-11 min-w-0 rounded-lg px-2.5 font-normal outline-offset-1 focus-visible:outline-2 aria-invalid:border-destructive sm:h-(--ctl)";
export const option =
  "grid h-11 cursor-pointer place-items-center rounded-lg text-icon hover:bg-(--wash-on) has-checked:bg-(--wash-press) has-checked:text-foreground has-focus-visible:outline-2 has-disabled:cursor-default sm:h-(--ctl) [&_svg]:size-4";
const options =
  "grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-0.5 sm:grid-cols-[repeat(auto-fill,minmax(2.25rem,1fr))]";

/** The window around a form. It keeps the keyboard when a control in it goes away. */
export function FormWindow({
  title,
  description,
  isSheet = false,
  closes = false,
  className,
  children,
  ...props
}: {
  title: string;
  description?: ReactNode;
  /** On a phone it comes from below and is as wide as the screen. */
  isSheet?: boolean;
  /** It has a × of its own, where each of its buttons does more than close it. */
  closes?: boolean;
  className?: string;
} & ComponentProps<typeof Dialog.Popup>) {
  const popup = useRef<HTMLDivElement>(null);
  const onFocus = useHeldFocus(popup);
  return (
    <Dialog.Popup
      ref={popup}
      onFocus={onFocus}
      className={cn(
        "centred-window window-middle surface-pop flex max-h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-md flex-col gap-(--space-4) overflow-y-auto rounded-2xl p-(--space-4) outline-none",
        isSheet &&
          "max-sm:top-auto max-sm:m-0 max-sm:max-h-[92dvh] max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none",
        className,
      )}
      {...props}
    >
      <div className={cn("flex flex-col gap-1", closes && "pr-9")}>
        <Dialog.Title className="type-title text-base wrap-anywhere">{title}</Dialog.Title>
        {description && (
          <Dialog.Description className="text-pretty text-text-2 wrap-anywhere">
            {description}
          </Dialog.Description>
        )}
      </div>
      {children}
      {closes && (
        <Close label="Close" className="absolute top-1 right-1 sm:top-2.5 sm:right-2.5" />
      )}
    </Dialog.Popup>
  );
}

export function Alert({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="text-pretty text-destructive wrap-anywhere">
      {children}
    </p>
  );
}

/** While nothing can change, the chosen option stays enabled so it can keep the keyboard. */
export function Choices({
  legend,
  readOnly,
  children,
}: {
  legend: string;
  readOnly: boolean;
  children: ReactNode;
}) {
  return (
    <fieldset aria-disabled={readOnly} className="min-w-0 aria-disabled:opacity-45">
      <legend className="mb-(--space-1-5) font-medium">{legend}</legend>
      <div className={options}>{children}</div>
    </fieldset>
  );
}

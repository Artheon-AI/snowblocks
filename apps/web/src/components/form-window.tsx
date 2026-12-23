import { Dialog } from "@base-ui/react/dialog";
import { useRef, type ReactNode, type ComponentProps } from "react";

import { useHeldFocus } from "@/lib/focus";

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
  children,
  ...props
}: { title: string; description?: ReactNode } & ComponentProps<typeof Dialog.Popup>) {
  const popup = useRef<HTMLDivElement>(null);
  const onFocus = useHeldFocus(popup);
  return (
    <Dialog.Popup
      ref={popup}
      onFocus={onFocus}
      className="centred-window surface-pop fixed top-1/2 left-1/2 flex max-h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col gap-(--space-4) overflow-y-auto rounded-2xl p-(--space-4) outline-none"
      {...props}
    >
      <div className="flex flex-col gap-1">
        <Dialog.Title className="type-title text-base">{title}</Dialog.Title>
        {description && (
          <Dialog.Description className="text-pretty text-text-2 wrap-anywhere">
            {description}
          </Dialog.Description>
        )}
      </div>
      {children}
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

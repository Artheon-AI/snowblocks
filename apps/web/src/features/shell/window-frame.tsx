import { Dialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";

/** What can lie over the page. Only one of them does at a time. */
export type WindowName =
  | "search"
  | "settings"
  | "menu"
  | "tabs"
  | "add"
  | "invite"
  | "edit"
  | "remove"
  | "folder"
  | "reset"
  | "skip"
  | "finish";

export const frame =
  "window-top fixed left-1/2 flex max-h-dvh w-full -translate-x-1/2 flex-col overflow-hidden bg-popover shadow-(--sh-pop) outline-none sm:rounded-2xl sm:border sm:border-hair";
export function Close({ label }: { label: string }) {
  return (
    <Dialog.Close
      aria-label={label}
      className="grid size-11 shrink-0 place-items-center rounded-lg text-icon hover:bg-(--wash-on) hover:text-foreground sm:size-(--ctl-sm)"
    >
      <X className="size-4" />
    </Dialog.Close>
  );
}

import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";

import { continueHere } from "@/lib/focus";
import { StatusPanel } from "./status-panel";

/** One question or one message, and the way back above it. */
export function Page({
  title,
  text,
  alert = false,
  back = true,
  children,
  footer,
}: {
  title: ReactNode;
  text?: ReactNode;
  alert?: boolean;
  /** Whether there is somewhere to go back to. */
  back?: boolean;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <StatusPanel
      header={
        <>
          {back && <Leave />}
          <header role={alert ? "alert" : undefined} className="flex flex-col gap-1">
            <h1
              id="status-title"
              ref={continueHere}
              tabIndex={-1}
              className="type-title text-xl text-balance wrap-anywhere outline-none"
            >
              {title}
            </h1>
            {text && <p className="text-pretty wrap-anywhere text-text-2">{text}</p>}
          </header>
        </>
      }
    >
      {children}
      {footer}
    </StatusPanel>
  );
}
export const choice =
  "inline-flex min-h-11 cursor-pointer items-center text-left underline underline-offset-3 hover:text-foreground aria-disabled:cursor-wait aria-disabled:opacity-45 sm:min-h-8";

/** Leave this page, with whatever link it is about, and go where this instance would have started. */
export function Leave() {
  return (
    <Link
      to="/"
      className="-mb-2 inline-flex min-h-11 items-center gap-1.5 self-start text-text-2 hover:text-foreground sm:min-h-8"
    >
      <ArrowLeft aria-hidden className="size-3.5" />
      Back to Snowblocks
    </Link>
  );
}
export function focusField(field: HTMLInputElement | null) {
  field?.focus();
}

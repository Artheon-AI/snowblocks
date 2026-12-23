import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { continueHere } from "@/lib/focus";
import { StatusPanel } from "./status-panel";

export function Page({
  title,
  text,
  alert = false,
  children,
  choices,
}: {
  title: ReactNode;
  text?: ReactNode;
  alert?: boolean;
  children?: ReactNode;
  choices: ReactNode;
}) {
  return (
    <StatusPanel
      header={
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
      }
    >
      {children}
      {choices}
    </StatusPanel>
  );
}
export const choice = "inline-flex min-h-11 items-center text-left underline sm:min-h-8";

/** Give up this link and go where this instance would have started. */
export function Leave() {
  return (
    <Link to="/" className={`${choice} self-start`}>
      Back to Snowblocks
    </Link>
  );
}
export function focusField(field: HTMLInputElement | null) {
  field?.focus();
}

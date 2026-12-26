import type { ReactNode } from "react";

import { desktopPlatform } from "@/lib/desktop";

/** Lets a person move the desktop window from a screen without tabs. */
export function WindowBar() {
  if (!desktopPlatform()) return null;
  return (
    <div
      aria-hidden="true"
      data-tauri-drag-region="deep"
      className="-mt-(--inset) h-(--bar-h) shrink-0"
    />
  );
}

/** Comes only when something takes longer than about half a second. A screen reader says it at once. */
export const late = "animate-[sb-fade-in_150ms_ease-out_500ms_backwards]";

/** The frame while nobody knows yet what belongs in it. */
export function Waiting() {
  return (
    <Frame>
      <p role="status" className={`text-center text-text-2 ${late}`}>
        Checking your access…
      </p>
    </Frame>
  );
}

/** One thing at a time on a card: its title, and under it what to do. */
export function StatusPanel({
  above,
  header,
  children,
  footer,
}: {
  /** What is not about this one thing: where this is, or the way back. */
  above?: ReactNode;
  header?: ReactNode;
  children?: ReactNode;
  /** Another way on, or who is signed in. */
  footer?: ReactNode;
}) {
  return (
    <Frame titled={!!(above || header)}>
      {above}
      <div className="surface-card flex min-w-0 flex-col gap-4 rounded-xl p-5">
        {header}
        {children}
      </div>
      {footer}
    </Frame>
  );
}

/** The middle of an otherwise empty window. */
export function Frame({ children, titled = false }: { children?: ReactNode; titled?: boolean }) {
  return (
    <main className="flex min-h-dvh flex-col bg-panel sm:bg-frame sm:p-(--inset)">
      <WindowBar />
      <div className="flex min-w-0 flex-1 items-center justify-center px-4 py-6 sm:surface-panel sm:rounded-panel">
        <section
          aria-labelledby={titled ? "status-title" : undefined}
          className="flex w-full min-w-0 max-w-sm flex-col gap-4"
        >
          {children}
        </section>
      </div>
    </main>
  );
}

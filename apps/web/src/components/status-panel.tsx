import type { ReactNode } from "react";

import { desktopPlatform } from "@/lib/desktop";

/** Lets a person move the desktop window from a screen without tabs. */
export function WindowBar() {
  if (!desktopPlatform()) return null;
  return (
    <div aria-hidden="true" data-tauri-drag-region="deep" className="-mt-(--inset) h-10 shrink-0" />
  );
}

export function StatusPanel({ children, header }: { children: ReactNode; header?: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col bg-panel sm:bg-frame sm:p-(--inset)">
      <WindowBar />
      <div className="flex min-w-0 flex-1 items-center justify-center px-4 py-6 sm:surface-panel sm:rounded-panel">
        <section
          aria-labelledby={header ? "status-title" : undefined}
          className="flex w-full min-w-0 max-w-sm flex-col gap-4"
        >
          {header}
          {children}
        </section>
      </div>
    </main>
  );
}

import type { ReactNode } from "react";

export function StatusPanel({ children, header }: { children: ReactNode; header?: ReactNode }) {
  return (
    <main className="flex min-h-dvh bg-panel sm:bg-frame sm:p-(--inset)">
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

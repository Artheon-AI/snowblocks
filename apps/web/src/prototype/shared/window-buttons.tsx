// PROTOTYPE ONLY. The close, minimise and zoom buttons at the start of the title bar.
import { cn } from "@/lib/utils";

/** Inside the real desktop window the system draws them, so only their room is kept. */
const real = globalThis.__SNOWBLOCKS_RUNTIME_TARGET__ !== undefined;

/**
 * A Mac window that draws its own title bar keeps the close, minimise and zoom buttons at the
 * bar's left end. This stands in for them, so the bar can be judged as the desktop app shows it.
 */
export function WindowButtons() {
  return (
    <div
      aria-hidden
      data-tauri-drag-region
      className={cn(
        "flex h-full shrink-0 items-center gap-2 pl-(--bar-lights-x)",
        real ? "w-[4.25rem]" : "w-(--bar-lights-w)",
      )}
    >
      {!real && (
        <>
          <span className="size-3 rounded-full bg-mark-red" />
          <span className="size-3 rounded-full bg-mark-amber" />
          <span className="size-3 rounded-full bg-mark-green" />
        </>
      )}
    </div>
  );
}

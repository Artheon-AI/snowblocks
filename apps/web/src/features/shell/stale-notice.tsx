import { Button } from "@/components/ui/button";

/** Nothing here could be checked since the workspace was opened. */
export function StaleNotice({ retry }: { retry: () => void }) {
  return (
    <div className="flex shrink-0 items-center justify-between gap-3 border-b border-hair bg-(--wash) py-(--space-1-5) pr-(--space-2) pl-(--space-4)">
      <p role="alert" className="flex min-w-0 items-center gap-2.5 text-pretty">
        <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-mark-amber" />
        Could not check for changes. What you see may be out of date.
      </p>
      <Button variant="outline" className="shrink-0 max-sm:h-11" onClick={retry}>
        Retry
      </Button>
    </div>
  );
}

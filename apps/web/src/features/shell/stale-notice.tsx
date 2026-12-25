import { Button } from "@/components/ui/button";

/** What is here is not up to date, because nobody answers or because this page is an old one. */
export function StaleNotice({ outdated, retry }: { outdated: boolean; retry: () => void }) {
  return (
    <div className="flex shrink-0 items-center justify-between gap-3 border-b border-hair bg-(--wash) py-(--space-1-5) pr-(--space-2) pl-(--space-4)">
      <p role="alert" className="flex min-w-0 items-center gap-2.5 text-pretty">
        <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-mark-amber" />
        {outdated
          ? "Snowblocks was updated. Finish what you are typing, then reload this page."
          : "Could not check for changes. What you see may be out of date."}
      </p>
      <Button
        variant="outline"
        className="shrink-0 max-sm:h-11"
        onClick={outdated ? () => location.reload() : retry}
      >
        {outdated ? "Reload" : "Retry"}
      </Button>
    </div>
  );
}

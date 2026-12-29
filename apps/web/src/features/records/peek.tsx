import { Dialog } from "@base-ui/react/dialog";
import { Maximize2, X } from "lucide-react";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Scrim } from "@/components/window";
import { goOnHere, useHandOn, useHeldFocus } from "@/lib/focus";
import { isElsewhere } from "@/lib/keys";
import { useNarrow } from "@/lib/narrow";

type Props = {
  /** What the record is called, for whoever hears it. */
  label: string;
  /** The records before and after it in the list that it was opened from. */
  stepper: ReactNode;
  /** Opens its page. */
  open: () => void;
  close: () => void;
  /** What has the keyboard once this is closed. */
  under: () => HTMLElement | null;
  children: ReactNode;
};

/**
 * A record beside a page, or on a phone in a sheet from below. It knows nothing of what the record
 * is, so every kind of record and every block can use it.
 */
export function PeekFrame({
  away,
  children,
  stepper,
  open,
  ...frame
}: Props & {
  /** Another window lies over all of it. */
  away: boolean;
}) {
  const isNarrow = useNarrow();
  const inside = (
    <>
      <div className="flex h-(--head-h) shrink-0 items-center gap-1 border-b border-hair px-(--space-3)">
        {stepper}
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          <Button
            variant="tool"
            size="icon-sm"
            aria-label="Open the full page"
            title="Open the full page"
            onClick={open}
          >
            <Maximize2 aria-hidden />
          </Button>
          <Button
            variant="tool"
            size="icon-sm"
            aria-label="Close"
            aria-keyshortcuts="Escape"
            title="Close  Esc"
            onClick={frame.close}
          >
            <X aria-hidden />
          </Button>
        </div>
      </div>
      {children}
    </>
  );
  return isNarrow ? (
    <Sheet {...{ ...frame, away }}>{inside}</Sheet>
  ) : (
    <Beside {...frame}>{inside}</Beside>
  );
}

function Sheet({
  label,
  close,
  under,
  away,
  children,
}: Omit<Props, "stepper" | "open"> & { away: boolean }) {
  const window = useRef<HTMLDivElement>(null);
  return (
    <Dialog.Root
      open
      onOpenChange={(isOpen, { event }) => {
        // Escape belongs first to what somebody types in.
        if (!isOpen && !away && !event.defaultPrevented) close();
      }}
    >
      <Dialog.Portal>
        <Scrim />
        <Dialog.Popup
          ref={window}
          data-peek=""
          aria-label={label}
          // The record has the keyboard, and none of its buttons.
          initialFocus={window}
          finalFocus={under}
          className="fixed inset-x-0 bottom-0 flex h-[88dvh] flex-col border-t border-hair bg-panel shadow-(--sh-pop) transition duration-200 outline-none data-starting-style:translate-y-10 data-starting-style:opacity-0 motion-reduce:transition-none"
        >
          {children}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Beside the page, which goes on as it is. In a narrow window it lies over it. */
function Beside({ label, close, under, children }: Omit<Props, "stepper" | "open">) {
  const part = useRef<HTMLElement>(null);
  const onFocus = useHeldFocus(part);
  useEscape(close);
  // Whoever opened it from the page goes on there. Whoever comes back to it goes on in here.
  const hasKeys = useRef(false);
  useLayoutEffect(() => {
    // While it is developed React begins twice, and hands the keyboard on in between.
    if (hasKeys.current) part.current!.focus({ preventScroll: true });
    goOnHere(part.current);
    hasKeys.current = document.activeElement === part.current;
  }, []);
  // The keyboard goes back to the page only from in here.
  useHandOn(part, () => under()?.focus({ preventScroll: true }));
  return (
    <aside
      ref={part}
      tabIndex={-1}
      data-peek=""
      aria-label={label}
      onFocus={onFocus}
      className="sheet-in flex w-[26rem] max-w-[46%] shrink-0 flex-col border-l border-hair bg-panel outline-none @max-[46rem]/body:absolute @max-[46rem]/body:inset-y-0 @max-[46rem]/body:right-0 @max-[46rem]/body:z-20 @max-[46rem]/body:max-w-full @max-[46rem]/body:shadow-(--sh-pop)"
    >
      {children}
    </aside>
  );
}
/** Escape closes it from wherever the keyboard is, unless something else has a use for it. */
function useEscape(close: () => void) {
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented || isElsewhere(event)) return;
    event.preventDefault();
    close();
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKey(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);
}

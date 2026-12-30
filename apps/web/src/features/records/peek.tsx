import { Dialog } from "@base-ui/react/dialog";
import { Maximize2, X } from "lucide-react";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { Edge } from "@/components/edge";
import { Button } from "@/components/ui/button";
import { Scrim } from "@/components/window";
import { besideWidths } from "@/features/tabs/model";
import { goOnHere, useHandOn, useHeldFocus } from "@/lib/focus";
import { isElsewhere } from "@/lib/keys";
import { useNarrow, useWidth } from "@/lib/narrow";
import { cn } from "@/lib/utils";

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
type Look = {
  /** Another window lies over all of it. */
  away: boolean;
  /** As wide as somebody made it beside a page. Until then the look says so. */
  width: number | undefined;
  resize: (width?: number) => void;
  /** Whoever comes back to it finds it there. It does not come in again. */
  isBack: boolean;
};

/**
 * A record beside a page, or on a phone in a sheet from below. It knows nothing of what the record
 * is, so every kind of record and every block can use it.
 */
export function PeekFrame({
  children,
  stepper,
  open,
  away,
  width,
  resize,
  isBack,
  ...frame
}: Props & Look) {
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
    <Beside {...{ ...frame, width, resize, isBack }}>{inside}</Beside>
  );
}

function Sheet({
  label,
  close,
  under,
  away,
  children,
}: Omit<Props, "stepper" | "open"> & Pick<Look, "away">) {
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

/** So much stays of the page, and of one that it lies over, because both have no room. In px. */
const REST = 352;
const REST_UNDER = 48;

/** Beside the page, which goes on as it is. Where the page has no room for both it lies over it. */
function Beside({
  label,
  close,
  under,
  width,
  resize,
  isBack,
  children,
}: Omit<Props, "stepper" | "open"> & Omit<Look, "away">) {
  const part = useRef<HTMLElement>(null);
  const body = useRef<HTMLElement>(null);
  // It begins before the widths are read.
  useLayoutEffect(() => void (body.current = part.current!.offsetParent as HTMLElement), []);
  const own = useWidth(part, besideWidths.min);
  const whole = useWidth(body, 0);
  const { min, max } = besideWidths;
  const rest = whole < min + REST ? REST_UNDER : REST;
  // Only how it came in counts, and not what happens while it is open.
  const [comesIn] = useState(!isBack);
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
      style={{ width }}
      // Over the heads of a table too, so that its edge can be taken anywhere.
      className={cn(
        "relative z-20 flex w-(--beside-w) max-w-[calc(100cqw-22rem)] shrink-0 border-l border-hair bg-panel outline-none @max-[46rem]/body:absolute @max-[46rem]/body:inset-y-0 @max-[46rem]/body:right-0 @max-[46rem]/body:max-w-[calc(100cqw-3rem)] @max-[46rem]/body:shadow-(--sh-pop)",
        comesIn && "sheet-in",
      )}
    >
      <Edge
        label="Resize the side view"
        of="right"
        width={own}
        min={Math.min(min, own)}
        max={Math.min(max, Math.max(own, whole - rest))}
        resize={resize}
      />
      <div className="flex min-w-0 flex-1 flex-col">{children}</div>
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

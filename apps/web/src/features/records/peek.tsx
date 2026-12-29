import { Dialog } from "@base-ui/react/dialog";
import { Menu } from "@base-ui/react/menu";
import {
  AppWindow,
  ArrowLeft,
  ArrowRight,
  Maximize2,
  PanelRight,
  PlusSquare,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useEffect, useEffectEvent, useRef, type ReactNode, type RefObject } from "react";

import { MenuChoice, MenuItem, MenuLabel, MenuRule, menuSurface, Submenu } from "@/components/menu";
import { buttonVariants, Button } from "@/components/ui/button";
import { Scrim } from "@/components/window";
import { useHandOn, useHeldFocus } from "@/lib/focus";
import { isElsewhere } from "@/lib/keys";
import { useNarrow } from "@/lib/narrow";
import type { Peek } from "@/lib/place";
import { cn } from "@/lib/utils";
import type { OpenIn } from "./table/layout";

const modes = [
  { value: "side", label: "Side peek", icon: PanelRight },
  { value: "center", label: "Center peek", icon: AppWindow },
  { value: "page", label: "Full page", icon: Maximize2 },
] as const;

function Modes({ value, change }: { value: OpenIn; change: (mode: OpenIn) => void }) {
  return (
    <Menu.RadioGroup value={value} onValueChange={(next) => change(next as OpenIn)}>
      {modes.map(({ value: mode, label, icon: Icon }) => (
        <MenuChoice key={mode} value={mode}>
          <Icon aria-hidden /> {label}
        </MenuChoice>
      ))}
    </Menu.RadioGroup>
  );
}

/** How records open from one view, which is kept on this device. */
export type ViewDefault = { opens: OpenIn; setOpens: (mode: OpenIn) => void };
const ViewChoices = ({ opens, setOpens }: ViewDefault) => (
  <Menu.Group>
    <MenuLabel>Open records in</MenuLabel>
    <Modes value={opens} change={setOpens} />
  </Menu.Group>
);

const Tool = ({ label, ...props }: { label: string; children: ReactNode; onClick: () => void }) => (
  <Button variant="tool" size="icon-sm" aria-label={label} title={label} {...props} />
);
const surface = cn(menuSurface, "outline-none");

/** What belongs to the view itself, in the header of its page. */
export function ViewSettings(props: ViewDefault) {
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label="View settings"
        title="View settings"
        className={buttonVariants({ variant: "tool", size: "icon-sm" })}
      >
        <SlidersHorizontal aria-hidden />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={4} collisionPadding={8} className="z-50">
          <Menu.Popup className={cn(surface, "w-48")}>
            <ViewChoices {...props} />
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/** Shows this one record in another way. What the view does with the next one is chosen below. */
function PeekMode({
  as,
  change,
  view,
}: {
  as: Peek["as"];
  change: (mode: OpenIn | "tab") => void;
  view: ViewDefault;
}) {
  const Icon = as === "center" ? AppWindow : PanelRight;
  /** The button goes away with the way in which the record was shown. */
  const isLast = useRef(false);
  function leave(mode: OpenIn | "tab") {
    isLast.current = mode !== as;
    change(mode);
  }
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label="Switch peek mode"
        title="Switch peek mode"
        className={buttonVariants({ variant: "tool", size: "icon-sm" })}
      >
        <Icon aria-hidden />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={4} collisionPadding={8} className="z-50">
          <Menu.Popup finalFocus={() => !isLast.current} className={cn(surface, "w-52")}>
            <Menu.Group>
              <MenuLabel>Switch peek mode</MenuLabel>
              <Modes value={as} change={leave} />
              <MenuItem onClick={() => leave("tab")}>
                <PlusSquare aria-hidden /> New tab
              </MenuItem>
            </Menu.Group>
            <MenuRule />
            <Submenu label="Edit view default">
              <ViewChoices {...view} />
            </Submenu>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/**
 * A record over a page: beside it, in a window in the centre, or on a phone as a sheet from below.
 * It knows nothing of what the record is, so every kind of record and every block can use it.
 */
export function PeekFrame({
  as,
  label,
  stepper,
  view,
  change,
  back,
  forward,
  close,
  away,
  under,
  children,
}: {
  as: Peek["as"];
  /** What the record is called, for whoever hears it. */
  label: string;
  /** How far it is in the list that it was opened from. */
  stepper: ReactNode;
  view: ViewDefault;
  change: (mode: OpenIn | "tab") => void;
  /** To the records that were open here before and after this one. */
  back: (() => void) | undefined;
  forward: (() => void) | undefined;
  close: () => void;
  /** Another window is open, and one in the centre makes way for it. */
  away: boolean;
  /** What has the keyboard once this is closed. */
  under: () => HTMLElement | null;
  children: ReactNode;
}) {
  const isNarrow = useNarrow();
  /** The record is about to be shown in another way, and keeps the keyboard. */
  const isSwitched = useRef(false);
  const window = useRef<HTMLDivElement>(null);
  function show(mode: OpenIn | "tab") {
    isSwitched.current = mode !== as;
    change(mode);
  }
  const bar = (
    <div className="flex h-(--head-h) shrink-0 items-center gap-1 border-b border-hair px-(--space-2)">
      {(back ?? forward) && (
        <div className="flex shrink-0 items-center">
          <Button
            variant="tool"
            size="icon-sm"
            aria-label="Back to the previous record"
            disabled={!back}
            focusableWhenDisabled
            onClick={back}
          >
            <ArrowLeft aria-hidden />
          </Button>
          <Button
            variant="tool"
            size="icon-sm"
            aria-label="Forward"
            disabled={!forward}
            focusableWhenDisabled
            onClick={forward}
          >
            <ArrowRight aria-hidden />
          </Button>
        </div>
      )}
      {stepper}
      <div className="ml-auto flex shrink-0 items-center">
        <Tool label="Open as a page" onClick={() => show("page")}>
          <Maximize2 aria-hidden />
        </Tool>
        {!isNarrow && <PeekMode {...{ as, view }} change={show} />}
        <Button
          variant="tool"
          size="icon-sm"
          aria-label="Close"
          aria-keyshortcuts="Escape"
          title="Close  Esc"
          onClick={close}
        >
          <X aria-hidden />
        </Button>
      </div>
    </div>
  );
  const inside = (
    <>
      {bar}
      {children}
    </>
  );
  if (!isNarrow && as === "side")
    return <Beside {...{ label, close, under, isSwitched }}>{inside}</Beside>;
  return (
    <Dialog.Root
      open={!away || isNarrow}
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
          initialFocus={() => {
            isSwitched.current = false;
            return window.current;
          }}
          // In another way of showing it the record takes the keyboard itself.
          finalFocus={() => (isSwitched.current ? false : under())}
          className={cn(
            "flex flex-col bg-panel shadow-(--sh-pop) outline-none",
            isNarrow
              ? "fixed inset-x-0 bottom-0 h-[88dvh] border-t border-hair transition duration-200 data-starting-style:translate-y-10 data-starting-style:opacity-0 motion-reduce:transition-none"
              : "window-middle h-[min(80dvh,46rem)] w-[calc(100vw-2rem)] max-w-3xl overflow-hidden rounded-2xl border border-hair-2",
          )}
        >
          {inside}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Beside the page, which goes on as it is. In a narrow window it lies over it. */
function Beside({
  label,
  close,
  under,
  isSwitched,
  children,
}: {
  label: string;
  close: () => void;
  under: () => HTMLElement | null;
  /** It was in a window until now, and keeps the keyboard. */
  isSwitched: RefObject<boolean>;
  children: ReactNode;
}) {
  const part = useRef<HTMLElement>(null);
  const onFocus = useHeldFocus(part);
  useEscape(close);
  useEffect(() => {
    if (isSwitched.current) part.current!.focus();
  }, [isSwitched]);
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

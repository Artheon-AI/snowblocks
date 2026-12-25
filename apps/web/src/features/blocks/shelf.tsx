import { Dialog } from "@base-ui/react/dialog";
import { Input } from "@base-ui/react/input";
import { ArrowLeft, Check, Plus, Search } from "lucide-react";
import {
  useEffectEvent,
  useLayoutEffect,
  useRef,
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
  type SubmitEvent,
} from "react";

import { Button } from "@/components/ui/button";
import { Close, Window } from "@/components/window";
import { useHeldFocus } from "@/lib/focus";
import { useNarrow } from "@/lib/narrow";
import { cn } from "@/lib/utils";

// The window in which apps are picked: a title, a grid of logos and a line of buttons. A form can
// take the place of the grid. Its measures are the --shelf-* tokens in globals.css.

/** "again" is here already and can be added once more. */
type Mark = "tick" | "untick" | "here" | "again";
const marks: Record<Mark, string> = {
  tick: "rounded-md bg-acc-fill text-on-acc",
  untick:
    "rounded-md border border-hair-3 bg-popover text-transparent opacity-0 group-hover/tile:opacity-100 group-focus-visible/tile:opacity-100",
  here: "rounded-full bg-text-3 text-popover",
  again:
    "rounded-full bg-text-3 text-popover group-hover/tile:bg-foreground group-focus-visible/tile:bg-foreground",
};

/**
 * On the corner of a logo, away from the name. A square one is a tick, which nothing happens to
 * yet. A round one is what is here already. For an app that turns into a plus under the pointer,
 * because it can be added once more.
 */
function CornerMark({ mark }: { mark: Mark }) {
  return (
    <span
      aria-hidden
      className={cn(
        "absolute -top-(--shelf-out) -right-(--shelf-out) grid size-(--shelf-mark) place-items-center shadow-[0_0_0_2px_var(--popover)] [&_svg]:size-[78%] [&_svg]:[stroke-width:2.5]",
        marks[mark],
      )}
    >
      <Check
        className={cn(
          mark === "again" && "group-hover/tile:hidden group-focus-visible/tile:hidden",
        )}
      />
      {mark === "again" && (
        <Plus className="hidden group-hover/tile:block group-focus-visible/tile:block" />
      )}
    </span>
  );
}

const tileLook =
  "group/tile relative flex w-full min-w-0 flex-col items-center gap-(--shelf-stack) rounded-xl px-0.5 py-(--shelf-y) text-center";

function TileFace({ name, picture, mark }: { name: string; picture: ReactNode; mark: Mark }) {
  return (
    <>
      <span className="relative shrink-0">
        {picture}
        <CornerMark mark={mark} />
      </span>
      <span className={cn("max-w-full truncate font-medium", mark === "here" && "text-text-2")}>
        {name}
      </span>
    </>
  );
}

/** One thing to pick, with only its name under it. */
export function Tile({
  name,
  picture,
  mark,
  ...button
}: { name: string; picture: ReactNode; mark: Exclude<Mark, "here"> } & Omit<
  ComponentProps<"button">,
  "name"
>) {
  return (
    <button
      type="button"
      data-tile
      {...button}
      className={cn(
        tileLook,
        "outline-none hover:bg-(--wash-hover) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid active:bg-(--wash-press) aria-checked:bg-(--wash-on) aria-disabled:pointer-events-none",
      )}
    >
      <TileFace {...{ name, picture, mark }} />
    </button>
  );
}

/** What is here already and cannot be added again. */
export function HereTile({ name, picture }: { name: string; picture: ReactNode }) {
  return (
    <div className={tileLook} title={name}>
      <TileFace {...{ name, picture }} mark="here" />
      <span className="sr-only">Already here</span>
    </div>
  );
}

export function Grid({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      role="group"
      aria-label={label}
      className="-mx-2 grid min-w-0 grid-cols-4 gap-(--shelf-gap) sm:grid-cols-6"
    >
      {children}
    </div>
  );
}

const steps: Record<string, readonly [number, number]> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
};
/** The arrow keys go from the search to the tiles and between them, wherever those are. */
function walk(event: KeyboardEvent<HTMLElement>) {
  const step = steps[event.key];
  const from = document.activeElement;
  if (!step || event.nativeEvent.isComposing || !(from instanceof HTMLElement)) return;
  const [dx, dy] = step;
  const window = event.currentTarget;
  const field = window.querySelector<HTMLElement>('[type="search"]');
  const isField = from === field;
  if (isField ? dy !== 1 : !from.matches("[data-tile]")) return;
  const middle = (element: Element) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    return [left + width / 2, top + height / 2] as const;
  };
  const [x, y] = middle(from);
  const ahead = [...window.querySelectorAll<HTMLElement>("[data-tile]")]
    .map((element) => {
      const [toX, toY] = middle(element);
      const [right, down] = [toX - x, toY - y];
      const along = right * dx + down * dy;
      return { element, along, across: Math.abs(right * dy) + Math.abs(down * dx) };
    })
    .filter(({ along, across }) => along > 4 && (dx === 0 || across < 8));
  // From the search to the first of the list, and otherwise to the nearest.
  const next = isField
    ? ahead[0]
    : ahead.toSorted((a, b) => a.along + a.across * 2 - (b.along + b.across * 2))[0];
  const target = next?.element ?? (dy === -1 ? field : null);
  if (!target) return;
  event.preventDefault();
  target.focus();
  target.scrollIntoView({ block: "nearest" });
}

/** Where someone was in the list before a form took its place. */
export function usePlace() {
  const place = useRef<{ top: number; focus: string }>(undefined);
  return {
    /** `focus` finds what gets the keyboard once the list is back. */
    leave(focus: string) {
      place.current = { top: document.querySelector("[data-scroll]")?.scrollTop ?? 0, focus };
    },
    /** Something else is to get it, because the form made that. */
    lead(focus: string) {
      if (place.current) place.current.focus = focus;
    },
    arrive(scroller: HTMLElement) {
      if (!place.current) return;
      const { top, focus } = place.current;
      place.current = undefined;
      scroller.scrollTop = top;
      const window = scroller.closest<HTMLElement>('[role="dialog"]');
      const target = window?.querySelector<HTMLElement>(focus);
      (target ?? window)?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "nearest" });
    },
  };
}
export type Place = ReturnType<typeof usePlace>;

/** The search, and beside it the way to add what is not in the list. */
export function SearchField({
  words,
  search,
  addOwn,
  disabled,
}: {
  words: string;
  search: (words: string) => void;
  addOwn: () => void;
  disabled: boolean;
}) {
  const narrow = useNarrow();
  return (
    <div className="flex items-center gap-(--space-2)">
      <label className="surface-field relative flex h-11 min-w-0 flex-1 items-center rounded-lg sm:h-(--ctl-lg)">
        <Search aria-hidden className="pointer-events-none absolute left-2 size-4 text-icon" />
        <Input
          type="search"
          aria-label="Search apps"
          placeholder="Search apps"
          autoComplete="off"
          spellCheck={false}
          value={words}
          onChange={(event) => search(event.target.value)}
          className="h-full w-full min-w-0 rounded-lg pr-2.5 pl-8 outline-none placeholder:text-text-3 max-sm:text-base [&::-webkit-search-cancel-button]:hidden"
        />
      </label>
      <Button
        variant="outline"
        data-own
        aria-label="Add your own app"
        className="h-11 sm:h-(--ctl-lg)"
        disabled={disabled}
        focusableWhenDisabled
        onClick={addOwn}
      >
        <Plus />
        {narrow ? "Your own" : "Add your own app"}
      </Button>
    </div>
  );
}

const edge = "px-(--space-4) sm:px-(--space-5)";

/**
 * What the window shows: the list, or a form in its place. A form has a Back arrow, and whoever
 * comes back finds the list as it was.
 */
export function ShelfPage({
  title,
  about,
  top,
  foot,
  place,
  back,
  submit,
  children,
}: {
  title: string;
  about?: string;
  /** Stands over what scrolls. */
  top?: ReactNode;
  foot: ReactNode;
  /** A list goes back to the place it was left at. */
  place?: Place;
  back?: () => void;
  /** Makes it a form. */
  submit?: (form: HTMLFormElement) => void;
  children: ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const arrive = useEffectEvent(() => {
    if (scroller.current) place?.arrive(scroller.current);
  });
  useLayoutEffect(() => arrive(), []);
  const inside = (
    <>
      <header className={cn("flex shrink-0 flex-col py-(--space-3)", edge)}>
        <div className="flex min-h-11 items-center gap-1 sm:min-h-(--ctl-sm)">
          {back && (
            <button
              type="button"
              aria-label="Back"
              title="Back"
              onClick={back}
              className="-ml-3 grid size-11 shrink-0 place-items-center rounded-lg text-icon hover:bg-(--wash-on) hover:text-foreground sm:-ml-1.5 sm:size-(--ctl-sm)"
            >
              <ArrowLeft aria-hidden className="size-4" />
            </button>
          )}
          <Dialog.Title className="type-title min-w-0 flex-1 text-base wrap-anywhere">
            {title}
          </Dialog.Title>
          <Close label="Close" className="-my-2 -mr-3 sm:my-0 sm:-mr-1.5" />
        </div>
        {about && (
          <Dialog.Description className="text-pretty text-text-2">{about}</Dialog.Description>
        )}
      </header>
      {top && <div className={cn("shrink-0 border-b border-hair pb-(--space-3)", edge)}>{top}</div>}
      <div
        ref={scroller}
        data-scroll
        className={cn(
          "flex-1 overflow-y-auto",
          // In a low window two rows stay in sight, and everything scrolls.
          top ? "min-h-44" : "min-h-0",
          edge,
          // Room for the ring of the first field.
          top ? "py-(--space-3)" : "-mt-1.5 pt-1.5 pb-(--space-4)",
        )}
      >
        {children}
      </div>
      <footer
        className={cn(
          "flex shrink-0 flex-wrap items-center gap-(--space-2) border-t border-hair py-(--space-3)",
          edge,
        )}
      >
        {foot}
      </footer>
    </>
  );
  const box = "flex min-h-0 flex-1 flex-col overflow-y-auto";
  if (!submit) return <div className={box}>{inside}</div>;
  return (
    <form
      method="post"
      noValidate
      className={box}
      onSubmit={(event: SubmitEvent<HTMLFormElement>) => {
        event.preventDefault();
        submit(event.currentTarget);
      }}
    >
      {inside}
    </form>
  );
}

/**
 * Six logos wide, whatever it shows. The list keeps one height, so nothing in it jumps, and a form
 * is as high as it has to be. On a phone it is a sheet from below, for both.
 */
export function ShelfWindow({
  isForm,
  children,
  ...props
}: { isForm: boolean } & ComponentProps<typeof Window>) {
  const popup = useRef<HTMLDivElement>(null);
  const onFocus = useHeldFocus(popup);
  const narrow = useNarrow();
  return (
    <Window
      ref={popup}
      onFocus={onFocus}
      onKeyDown={walk}
      // On a phone not the search, which would open the keyboard over what there is to see.
      initialFocus={() =>
        narrow ? popup.current : popup.current!.querySelector<HTMLElement>('[type="search"]')
      }
      className={cn(
        "[--window-h:var(--shelf-tall)] max-sm:mt-auto max-sm:mb-0 max-sm:h-[92dvh] max-sm:rounded-t-xl",
        // The grid reaches 8px further out than the text, and the window has two hairlines.
        "sm:w-[calc(6*var(--shelf-cell)+5*var(--shelf-gap)+2*var(--space-5)-14px)] sm:max-w-[calc(100%-2rem)]",
        isForm && "sm:h-fit sm:max-h-[88dvh]",
      )}
      {...props}
    >
      {children}
    </Window>
  );
}

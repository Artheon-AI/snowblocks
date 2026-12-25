// PROTOTYPE ONLY. The one kind of window in which blocks and apps are picked: a title, a grid of
// logos and a line of buttons. Get started opens two of them, and the plus in the rail a third. They
// are in choose-blocks.tsx and add-window.tsx. What they measure is in section 6b of theme.css.
import { ArrowLeft, Check, Plus, Search, X } from "lucide-react";
import {
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";

import { cn } from "@/lib/utils";

import { useDevice } from "../nav";
import { Button } from "../ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import { Sheet, SheetContent } from "../ui/sheet";

// ---------------------------------------------------------------- the grid

/** The 36 apps fill six rows of six, or nine of four on a phone. */
export const useAppColumns = (): number => (useDevice() === "phone" ? 4 : 6);
/** Nine native blocks are a row of six and one of three, or three of three on a phone. */
export const useBlockColumns = (): number => (useDevice() === "phone" ? 3 : 6);

export const GRID =
  "grid grid-cols-[repeat(var(--cols),minmax(0,1fr))] gap-(--shelf-gap) -mx-2 min-w-0";
export const columns = (count: number) => ({ "--cols": count }) as CSSProperties;

/** "again" is here already and can be added once more. */
export type Mark = "tick" | "untick" | "here" | "again";

const QUIET = "opacity-0 group-hover/tile:opacity-100 group-focus-visible/tile:opacity-100";
const MARKS: Record<Mark, string> = {
  tick: "rounded-(--r-md) bg-acc-fill text-on-acc",
  untick: cn("rounded-(--r-md) border border-hair-3 bg-popover text-transparent", QUIET),
  here: "rounded-full bg-text-3 text-popover",
  again:
    "rounded-full bg-text-3 text-popover group-hover/tile:bg-foreground group-focus-visible/tile:bg-foreground",
};

/**
 * On the corner of a logo, away from the name. A square one is a tick, which nothing happens to
 * yet. A round one is what is there already. For an app that turns into a plus under the pointer,
 * because it can be added once more.
 */
function CornerMark({ mark }: { mark: Mark }) {
  return (
    <span
      aria-hidden
      className={cn(
        "absolute -top-(--shelf-out) -right-(--shelf-out) grid size-(--shelf-mark) place-items-center shadow-[0_0_0_2px_var(--popover)] [&_svg]:size-[78%]! [&_svg]:[stroke-width:2.5]",
        MARKS[mark],
      )}
    >
      {mark === "again" ? (
        <>
          <Check className="group-hover/tile:hidden group-focus-visible/tile:hidden" />
          <Plus className="hidden group-hover/tile:block group-focus-visible/tile:block" />
        </>
      ) : (
        <Check />
      )}
    </span>
  );
}

type TileProps = {
  name: string;
  icon: ReactNode;
  mark: Mark;
  /** A few words on what it does. The name then stands over them, beside the logo. */
  words?: ReactNode;
} & Omit<ComponentProps<"button">, "name">;

/** One thing to pick. What is there already is not a button any more, unless it can be again. */
export function Tile({ name, icon, mark, words, className, ...button }: TileProps) {
  const row = words !== undefined;
  const look = cn(
    "group/tile relative flex w-full min-w-0 rounded-xl py-(--shelf-y) outline-none",
    row
      ? "items-start gap-3 px-2 text-left"
      : "flex-col items-center gap-(--shelf-stack) px-0.5 text-center",
    className,
  );
  const inside = (
    <>
      <span className="relative shrink-0">
        {icon}
        <CornerMark mark={mark} />
      </span>
      <span className={cn("flex min-w-0 flex-col", row ? "flex-1" : "max-w-full")}>
        <span className={cn("truncate font-medium", mark === "here" && "text-text-2")}>{name}</span>
        {row && <span className="text-xs text-pretty text-text-2">{words}</span>}
      </span>
    </>
  );
  if (mark === "here") {
    const { title = name } = button;
    return (
      <div className={look} title={title} data-here>
        {inside}
        <span className="sr-only">Already here</span>
      </div>
    );
  }
  return (
    <button
      type="button"
      data-tile
      title={name}
      {...button}
      className={cn(
        look,
        "hover:bg-(--wash-hover) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid active:bg-(--wash-press) aria-checked:bg-(--wash-on)",
      )}
    >
      {inside}
    </button>
  );
}

/** A tile that is ticked and unticked. Nothing is added before the window's button is pressed. */
export function TickTile({
  ticked,
  onTick,
  ...tile
}: Omit<TileProps, "mark"> & { ticked: boolean; onTick: () => void }) {
  return (
    <Tile
      {...tile}
      role="checkbox"
      aria-checked={ticked}
      aria-label={tile.name}
      mark={ticked ? "tick" : "untick"}
      onClick={onTick}
    />
  );
}

// ---------------------------------------------------------------- the window

/** The arrow keys go from the field to the tiles and between them, in whatever shape they are. */
function walk(event: KeyboardEvent<HTMLElement>) {
  const step = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[
    event.key
  ];
  const from = document.activeElement;
  if (!step || !(from instanceof HTMLElement)) return;
  const [dx = 0, dy = 0] = step;
  const typing = from instanceof HTMLInputElement;
  if ((typing && dy !== 1) || from.closest("[role=radiogroup]")) return;
  const all = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-tile]")];
  const here = from.getBoundingClientRect();
  const next = typing
    ? all[0]
    : all
        .map((element) => {
          const box = element.getBoundingClientRect();
          const x = box.left + box.width / 2 - (here.left + here.width / 2);
          const y = box.top + box.height / 2 - (here.top + here.height / 2);
          return { element, along: x * dx + y * dy, across: Math.abs(x * dy) + Math.abs(y * dx) };
        })
        .filter(({ along, across }) => along > 4 && (dx === 0 || across < 8))
        .toSorted((a, b) => a.along + a.across * 2 - (b.along + b.across * 2))[0]?.element;
  const field = event.currentTarget.querySelector<HTMLElement>("input");
  const target = next ?? (dy === -1 && from.matches("[data-tile]") ? field : undefined);
  if (!target) return;
  event.preventDefault();
  target.focus();
  target.scrollIntoView({ block: "nearest" });
}

/**
 * What a list in a window has to keep: what is searched for, and where someone was in it before a
 * form took its place.
 */
export function useShelf(start = "") {
  const frame = useRef<HTMLDivElement>(null);
  const place = useRef<Place>(null);
  const [query, setQuery] = useState(start);
  return {
    frame,
    query,
    typed: query.trim(),
    search: setQuery,
    /** Remembers the place before a form is shown. `focus` finds what gets the focus afterwards. */
    leave: (focus: string) => {
      const top = frame.current?.querySelector("[data-scroll]")?.scrollTop ?? 0;
      place.current = { top, focus };
    },
    /** Something else is to have the focus, because the form made it. */
    lead: (focus: string) => {
      place.current = { top: place.current?.top ?? 0, focus };
    },
    /** False for a form that was opened by its address, without a list before it. */
    left: () => place.current !== null,
    /** The list is there again. */
    arrive: (scroller: HTMLElement) => {
      if (!place.current) return;
      const { top, focus } = place.current;
      place.current = null;
      scroller.scrollTop = top;
      const target = frame.current?.querySelector<HTMLElement>(focus);
      (target ?? frame.current)?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "nearest" });
    },
  };
}

type Place = { top: number; focus: string };
export type Shelf = ReturnType<typeof useShelf>;

/** The search of a list, and beside it the way to add what is not in the list. */
export function SearchField({
  label,
  shelf,
  other,
  short,
  onOther,
}: {
  label: string;
  shelf: Shelf;
  other: string;
  /** `other` where there is little room. */
  short: string;
  onOther: () => void;
}) {
  const phone = useDevice() === "phone";
  return (
    <div className="flex items-center gap-(--space-2)">
      <InputGroup className="h-(--ctl-lg) flex-1">
        <InputGroupAddon>
          <Search />
        </InputGroupAddon>
        <InputGroupInput
          type="search"
          aria-label={label}
          placeholder={label}
          value={shelf.query}
          onChange={(event) => shelf.search(event.target.value)}
          autoFocus={!phone}
          autoComplete="off"
          spellCheck={false}
          className="[&::-webkit-search-cancel-button]:hidden"
        />
      </InputGroup>
      <Button
        variant="outline"
        data-add
        aria-label={other}
        onClick={onOther}
        className="h-(--ctl-lg)"
      >
        <Plus data-icon="inline-start" />
        {phone ? short : other}
      </Button>
    </div>
  );
}

/** A search that finds nothing ends in adding it. */
export function NotHere({
  title,
  text,
  action,
  onAdd,
}: {
  title: string;
  text: string;
  action: string;
  onAdd: () => void;
}) {
  return (
    <Empty className="h-full px-6 py-(--space-8)">
      <EmptyHeader>
        <EmptyTitle className="wrap-anywhere">{title}</EmptyTitle>
        <EmptyDescription>{text}</EmptyDescription>
      </EmptyHeader>
      <Button variant="outline" data-add onClick={onAdd} className="max-w-full">
        <Plus data-icon="inline-start" />
        <span className="truncate">{action}</span>
      </Button>
    </Empty>
  );
}

/** What a button adds: "3 apps", or "apps" while nothing is ticked. */
export const amount = (count: number, thing: string): string =>
  count === 0 ? `${thing}s` : `${String(count)} ${thing}${count === 1 ? "" : "s"}`;

/** Cancel, and the button that says how much it adds. */
export function Foot({
  count,
  thing,
  none,
  onAdd,
  main,
  children,
}: {
  count: number;
  thing: string;
  /** What the button says when nothing is ticked and that is an answer too. */
  none?: string | undefined;
  onAdd: () => void;
  main?: RefObject<HTMLButtonElement | null>;
  children?: ReactNode;
}) {
  return (
    <>
      {children}
      <span className="ml-auto flex gap-2 max-sm:w-full max-sm:*:flex-1">
        <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
        <Button
          ref={main}
          disabled={count === 0 && none === undefined}
          className="tabular-nums"
          onClick={onAdd}
        >
          {count === 0 && none ? none : `Add ${amount(count, thing)}`}
        </Button>
      </span>
    </>
  );
}

// ---------------------------------------------------------------- what is in the window

const EDGE = "px-(--space-5) max-sm:px-(--space-4)";

/**
 * What the window shows: a list of tiles, or a form in its place. A form has a Back arrow, and
 * whoever comes back finds the list as it was.
 */
export function ShelfPage({
  title,
  about,
  tabs,
  search,
  foot,
  shelf,
  back,
  onSubmit,
  children,
}: {
  title: string;
  about?: ReactNode;
  /** Stand on a line under the title. */
  tabs?: ReactNode;
  /** The search field, which does not scroll. */
  search?: ReactNode;
  foot?: ReactNode;
  /** A list goes back to the place it was left at. */
  shelf?: Shelf;
  back?: () => void;
  /** Makes it a form. */
  onSubmit?: () => void;
  children: ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const arrive = useEffectEvent(() => {
    if (scroller.current) shelf?.arrive(scroller.current);
  });
  useLayoutEffect(() => arrive(), []);
  const inside = (
    <>
      <div className={cn("flex shrink-0 flex-col pt-(--space-3) pb-(--space-3)", EDGE)}>
        <div className="flex min-h-(--ctl-sm) items-center gap-1">
          {back && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Back"
              title="Back"
              onClick={back}
              className="-ml-1.5 text-icon hover:text-foreground max-sm:-ml-3"
            >
              <ArrowLeft />
            </Button>
          )}
          <DialogTitle className="min-w-0 flex-1">{title}</DialogTitle>
          <DialogClose
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Close"
                title="Close  Esc"
                className="-mr-1.5 text-icon hover:text-foreground max-sm:-mr-3"
              />
            }
          >
            <X />
          </DialogClose>
        </div>
        {about !== undefined && <DialogDescription>{about}</DialogDescription>}
      </div>
      {tabs !== undefined && (
        <div className={cn("shrink-0 border-b border-hair", EDGE)}>{tabs}</div>
      )}
      {search !== undefined && (
        <div
          className={cn(
            "shrink-0",
            tabs === undefined ? "border-b border-hair pb-(--space-3)" : "pt-(--space-3)",
            EDGE,
          )}
        >
          {search}
        </div>
      )}
      <div
        ref={scroller}
        data-scroll
        className={cn(
          "min-h-0 flex-1 overflow-y-auto",
          EDGE,
          // Room for a tick that stands out of the first row, or for the ring of a field.
          search === undefined && tabs === undefined
            ? "-mt-1.5 pt-1.5 pb-(--space-4)"
            : "py-(--space-3)",
        )}
      >
        {children}
      </div>
      {foot !== undefined && (
        <div
          className={cn(
            "flex shrink-0 flex-wrap items-center gap-(--space-2) border-t border-hair py-(--space-3)",
            EDGE,
          )}
        >
          {foot}
        </div>
      )}
    </>
  );
  const box = "flex min-h-0 flex-1 flex-col";
  if (!onSubmit) return <div className={box}>{inside}</div>;
  return (
    <form
      noValidate
      className={box}
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      {inside}
    </form>
  );
}

// ---------------------------------------------------------------- the window

/**
 * Six logos wide, whatever it shows, and in the middle of the app. On a phone it is a sheet from
 * below. There is only ever this one: a form takes the place of the list in it.
 */
export function ShelfWindow({
  holds,
  close,
  frame,
  initialFocus,
  children,
}: {
  /**
   * A "list" is searched and has tabs, so its window keeps one height and nothing in it jumps. A
   * "form" that takes its place is as high as it has to be, except on a phone. "few" are as high as
   * they have to be everywhere.
   */
  holds: "list" | "form" | "few";
  close: () => void;
  frame?: RefObject<HTMLDivElement | null>;
  /** Missing for the first field. */
  initialFocus?: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const phone = useDevice() === "phone";
  const own = useRef<HTMLDivElement>(null);
  const popup = frame ?? own;
  const change = (open: boolean) => !open && close();
  // A question about what is ticked stands over the window, which stays in view.
  const stays = "data-nested-dialog-open:visible";
  if (phone) {
    return (
      <Sheet open onOpenChange={change}>
        <SheetContent
          side="bottom"
          ref={popup}
          showCloseButton={false}
          // Not the search field, which would open the keyboard over what there is to see.
          initialFocus={popup}
          onKeyDown={walk}
          className={cn(
            "gap-0 rounded-t-xl p-0 outline-none data-[side=bottom]:max-h-[92dvh]",
            stays,
            holds !== "few" && "data-[side=bottom]:h-[92dvh]",
          )}
        >
          {children}
        </SheetContent>
      </Sheet>
    );
  }
  return (
    <Dialog open onOpenChange={change}>
      <DialogContent
        ref={popup}
        showCloseButton={false}
        onKeyDown={walk}
        {...(initialFocus ? { initialFocus } : {})}
        style={
          {
            // The grid reaches 8px further out than the text, and the window has two hairlines.
            width: "calc(6 * var(--shelf-cell) + 5 * var(--shelf-gap) + 2 * var(--space-5) - 14px)",
          } as CSSProperties
        }
        className={cn(
          "flex max-h-[calc(100dvh-2rem)] max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[calc(100%-2rem)]",
          stays,
          holds === "list" && "h-(--shelf-tall)",
        )}
      >
        {children}
      </DialogContent>
    </Dialog>
  );
}

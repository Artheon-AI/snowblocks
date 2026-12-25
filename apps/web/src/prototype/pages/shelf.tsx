// PROTOTYPE ONLY. The one kind of window in which blocks and apps are picked: a title, a grid of
// logos and a line of buttons. Get started opens two of them (choose-blocks.tsx) and the plus in
// the rail a third (add-window.tsx). What they measure is in section 6b of theme.css.
import { Check, Plus, Search } from "lucide-react";
import {
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";

import { cn } from "@/lib/utils";

import { useDevice } from "../nav";
import { useTweak } from "../tweaks";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "../ui/sheet";

// ---------------------------------------------------------------- the grid

/** Small logos have their name beside them, so fewer of them fill a row. */
export const useSmall = (): boolean => useTweak("logos") === "small";

/** The apps make a full rectangle at either amount: 7 by 5 or 6 by 4, and 5 by 7 or 4 by 6. */
export function useAppColumns(count: number): number {
  const phone = useDevice() === "phone";
  const small = useSmall();
  if (phone) return small ? 3 : 4;
  return (count > 30 ? 7 : 6) - (small ? 2 : 0);
}

export const GRID =
  "grid grid-cols-[repeat(var(--cols),minmax(0,1fr))] gap-(--shelf-gap) -mx-2 min-w-0";
export const columns = (count: number) => ({ "--cols": count }) as CSSProperties;

export type Mark = "tick" | "untick" | "add" | "here" | "fresh";

/**
 * On the corner of a logo, away from the name. A square one is a tick, which nothing happens
 * to yet. A round one is what is there already. The two that offer something show under the
 * pointer only.
 */
function CornerMark({ mark }: { mark: Mark }) {
  const Icon = mark === "add" ? Plus : Check;
  return (
    <span
      aria-hidden
      className={cn(
        "absolute -top-(--shelf-out) -right-(--shelf-out) grid size-(--shelf-mark) place-items-center shadow-[0_0_0_2px_var(--popover)] [&_svg]:size-[78%]! [&_svg]:[stroke-width:2.5]",
        mark === "tick" && "rounded-(--r-md) bg-acc-fill text-on-acc",
        mark === "untick" &&
          "rounded-(--r-md) border border-hair-3 bg-popover text-transparent opacity-0 group-hover/tile:opacity-100",
        mark === "add" &&
          "rounded-full bg-foreground text-popover opacity-0 group-hover/tile:opacity-100 group-focus-visible/tile:opacity-100",
        mark === "here" && "rounded-full bg-text-3 text-popover",
        mark === "fresh" && "rounded-full bg-mark-green text-popover",
      )}
    >
      <Icon />
    </span>
  );
}

type TileProps = {
  name: string;
  /** The line under the name. */
  second?: ReactNode;
  icon: ReactNode;
  mark: Mark;
  /** The second line is a few words on what it does, and may take two lines. */
  words?: boolean;
  /** The name stands beside the logo and the words under it, whatever the size of the logos. */
  row?: boolean;
} & Omit<ComponentProps<"button">, "name">;

/** One thing to pick. What is there already is not a button any more. */
export function Tile({ name, second, icon, mark, words, row, className, ...button }: TileProps) {
  const look = cn(
    "group/tile relative flex w-full min-w-0 gap-(--shelf-stack) rounded-xl px-0.5 py-(--shelf-y) outline-none",
    row
      ? "items-start gap-3 pl-2 text-left"
      : "flex-col items-center text-center group-data-[logos=small]/shelf:flex-row group-data-[logos=small]/shelf:pl-2 group-data-[logos=small]/shelf:text-left group-data-[logos=small]/shelf:items-center",
    words && "group-data-[logos=small]/shelf:items-start",
    className,
  );
  const inside = (
    <>
      <span className="relative shrink-0">
        {icon}
        <CornerMark mark={mark} />
      </span>
      <span className={cn("flex min-w-0 flex-col", row ? "flex-1" : "max-w-full")}>
        <span className="truncate font-medium">{name}</span>
        {second !== undefined && (
          <span className={cn("text-xs text-text-2", words ? "text-balance" : "truncate")}>
            {second}
          </span>
        )}
      </span>
    </>
  );
  if (mark === "here") {
    return (
      <div className={look} title={name}>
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

/** What is searched for, and the height the window keeps while it is, so that it never jumps. */
export function useFind(start = "") {
  const frame = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState(start);
  const [height, setHeight] = useState<number>();
  const typed = query.trim();
  return {
    frame,
    query,
    typed,
    height,
    search: (next: string) => {
      if (next.trim() && !typed) setHeight(frame.current?.offsetHeight);
      if (!next.trim()) setHeight(undefined);
      setQuery(next);
    },
  };
}

export type Find = ReturnType<typeof useFind>;

export function SearchField({ label, find }: { label: string; find: Find }) {
  const phone = useDevice() === "phone";
  return (
    <InputGroup className="h-(--ctl-lg)">
      <InputGroupAddon>
        <Search />
      </InputGroupAddon>
      <InputGroupInput
        type="search"
        aria-label={label}
        placeholder={label}
        value={find.query}
        onChange={(event) => find.search(event.target.value)}
        autoFocus={!phone}
        autoComplete="off"
        spellCheck={false}
        className="[&::-webkit-search-cancel-button]:hidden"
      />
    </InputGroup>
  );
}

/** A search for an app that is not here ends in adding it. */
export function NotHere({ typed, onAdd }: { typed: string; onAdd: () => void }) {
  return (
    <Empty className="h-full px-6 py-(--space-8)">
      <EmptyHeader>
        <EmptyTitle className="wrap-anywhere">No app called “{typed}” here</EmptyTitle>
        <EmptyDescription>Add it yourself. All it takes is its address.</EmptyDescription>
      </EmptyHeader>
      <Button variant="outline" onClick={onAdd} className="max-w-full">
        <Plus data-icon="inline-start" />
        <span className="truncate">Add {typed}</span>
      </Button>
    </Empty>
  );
}

/**
 * The window is as wide as its columns, so a smaller logo makes a smaller window. On a phone it
 * is a sheet from below.
 */
export function ShelfWindow({
  title,
  about,
  cell,
  cols,
  beside,
  search,
  tall = false,
  hangs = false,
  foot,
  close,
  frame,
  height,
  initialFocus,
  children,
}: {
  title: string;
  about?: ReactNode;
  /** What a cell of the grid holds, which sets its width: `app`, a block's `name`, or `words`. */
  cell: "app" | "name" | "words";
  cols: number;
  /** The width of whatever stands beside the grid. */
  beside?: string | undefined;
  /** The search field, and whatever stands under it and does not scroll. */
  search?: ReactNode;
  /** On a phone it takes most of the screen, however little is in it. */
  tall?: boolean;
  /** Its top stays where it is while its height changes, so that tabs never move away. */
  hangs?: boolean;
  foot?: ReactNode;
  close: () => void;
  frame?: RefObject<HTMLDivElement | null>;
  height?: number | undefined;
  /** Missing for the first field. */
  initialFocus?: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const phone = useDevice() === "phone";
  const logos = useTweak("logos");
  const own = useRef<HTMLDivElement>(null);
  const popup = frame ?? own;
  const change = (open: boolean) => !open && close();
  const body = (
    <>
      {search !== undefined && (
        <div className="shrink-0 border-b border-hair px-(--space-5) pb-(--space-3) max-sm:px-(--space-4)">
          {search}
        </div>
      )}
      <div
        className={cn(
          "min-h-0 flex-1 overflow-y-auto px-(--space-5) max-sm:px-(--space-4)",
          // Room for a tick that stands out of the first row.
          search === undefined ? "-mt-1.5 pt-1.5 pb-(--space-3)" : "py-(--space-3)",
        )}
      >
        {children}
      </div>
      {foot !== undefined && (
        <div className="flex shrink-0 flex-wrap items-center gap-(--space-2) border-t border-hair px-(--space-5) py-(--space-3) max-sm:px-(--space-4)">
          {foot}
        </div>
      )}
    </>
  );
  if (phone) {
    return (
      <Sheet open onOpenChange={change}>
        <SheetContent
          side="bottom"
          ref={popup}
          // Not the field, which would open the keyboard over what there is to see.
          initialFocus={popup}
          onKeyDown={walk}
          data-logos={logos}
          data-cell={cell}
          className={cn(
            "group/shelf gap-0 rounded-t-xl p-0 outline-none data-[side=bottom]:max-h-[92dvh]",
            tall && "data-[side=bottom]:h-[92dvh]",
          )}
        >
          <SheetHeader className="pr-12 pb-(--space-3)">
            <SheetTitle>{title}</SheetTitle>
            {about !== undefined && (
              <SheetDescription className="text-pretty">{about}</SheetDescription>
            )}
          </SheetHeader>
          {body}
        </SheetContent>
      </Sheet>
    );
  }
  return (
    <Dialog open onOpenChange={change}>
      <DialogContent
        ref={popup}
        onKeyDown={walk}
        {...(initialFocus ? { initialFocus } : {})}
        data-logos={logos}
        data-cell={cell}
        style={
          {
            "--cols": cols,
            // The grid reaches 8px further out than the text, and the window has two hairlines.
            width: `calc(var(--cols) * var(--shelf-${cell}) + (var(--cols) - 1) * var(--shelf-gap) + 2 * var(--space-5) - 14px + ${beside ?? "0px"})`,
            ...(height !== undefined && { [hangs ? "minHeight" : "height"]: height }),
            ...(hangs && {
              "--hang": "max(1.5rem, calc(50dvh - 26rem))",
              top: "var(--hang)",
              maxHeight: "calc(100dvh - var(--hang) - 1.5rem)",
            }),
          } as CSSProperties
        }
        className={cn(
          "group/shelf flex max-h-[calc(100dvh-3rem)] max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[calc(100%-2rem)]",
          hangs && "translate-y-0",
        )}
      >
        <DialogHeader className="px-(--space-5) pt-(--space-5) pb-(--space-3)">
          <DialogTitle className="pr-7">{title}</DialogTitle>
          {about !== undefined && <DialogDescription>{about}</DialogDescription>}
        </DialogHeader>
        {body}
      </DialogContent>
    </Dialog>
  );
}

import { Menu } from "@base-ui/react/menu";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, EyeOff, ListFilter } from "lucide-react";
import {
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

import { MenuItem, MenuRule, menuSurface } from "@/components/menu";
import { useSource } from "@/features/records/source";
import { cn } from "@/lib/utils";
import { fittingWidth, sortWords, type Shown, type TableLayout } from "./layout";

/**
 * The names of the columns. A press opens what can be done with one, dragging moves it, and its
 * edge changes the width.
 */
export function Headings({
  kind,
  columns,
  sort,
  arrange,
  pull,
  opened,
  filter,
  lead,
  style,
}: {
  kind: string;
  columns: Shown[];
  sort: TableLayout["sort"];
  arrange: (change: TableLayout) => void;
  /** Its edge is on its way. Without a column it was let go. */
  pull: (column?: Shown) => void;
  /** Whether a menu is open. */
  opened: (is: boolean) => void;
  /** A new condition about this field. */
  filter: (field: string) => void;
  /** Stands before the names. */
  lead?: ReactNode;
  style: CSSProperties;
}) {
  const row = useRef<HTMLDivElement>(null);
  /** The one that Tab goes to. The arrows go on to the others. */
  const [current, setCurrent] = useState(0);
  /** The gap in which the one that is being dragged would land. */
  const [gap, setGap] = useState<number>();
  const headings = () => [...row.current!.querySelectorAll<HTMLElement>("[data-column]")];
  /** The gap that is nearest to the pointer. The name stays first. */
  function gapAt(x: number) {
    const boxes = headings().map((one) => one.getBoundingClientRect());
    const edges = [...boxes.map(({ left }) => left), boxes.at(-1)!.right];
    // The names lie over the first columns.
    const near = edges.map((edge, at) => (at ? Math.abs(edge - x) : Infinity));
    return near.indexOf(Math.min(...near));
  }
  function move(from: number, to: number) {
    const next = columns.toSpliced(from, 1);
    arrange({ columns: next.toSpliced(to, 0, columns[from]!) });
  }
  const resize = (name: string, width: number) =>
    arrange({
      columns: columns.map((one) =>
        one.name === name ? { name, width: fittingWidth(width) } : one,
      ),
    });
  function keydown(event: KeyboardEvent, at: number) {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!by || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    const { name, width } = columns[at]!;
    if (event.shiftKey) return resize(name, width + by * 16);
    const next = Math.max(0, Math.min(columns.length - 1, at + by));
    setCurrent(next);
    headings()[next]!.querySelector("button")!.focus();
  }
  return (
    <div
      ref={row}
      role="row"
      aria-rowindex={1}
      style={style}
      className="sticky top-0 z-20 grid h-(--line-h) grid-cols-(--cols) border-b border-hair bg-panel text-xs font-medium text-text-2"
    >
      {lead}
      {columns.map((column, at) => (
        <Heading
          key={column.name}
          {...{ kind, column, sort, opened, pull, filter }}
          place={at}
          hasLead={!!lead}
          count={columns.length}
          line={gap === at ? "before" : gap === columns.length && at === gap - 1 ? "after" : ""}
          isStop={at === Math.min(current, columns.length - 1)}
          sortBy={(descending, field) =>
            // By name is how it is without an order.
            arrange({ sort: field === "name" && !descending ? undefined : { field, descending } })
          }
          drag={(x, isOver) => {
            setGap(isOver || x === undefined ? undefined : gapAt(x));
            if (!isOver || x === undefined) return;
            const to = gapAt(x);
            move(at, to > at ? to - 1 : to);
          }}
          move={(by) => move(at, at + by)}
          resize={(width) => resize(column.name, width)}
          hide={() => {
            arrange({ columns: columns.toSpliced(at, 1) });
            // The keyboard goes on with the one beside it.
            setTimeout(() => headings()[at - 1]?.querySelector("button")?.focus());
          }}
          onKeyDown={(event) => keydown(event, at)}
        />
      ))}
    </div>
  );
}

function Heading({
  kind,
  column: { name, width },
  place,
  count,
  sort,
  line,
  isStop,
  sortBy,
  drag,
  move,
  resize,
  hide,
  pull,
  opened,
  filter,
  hasLead,
  onKeyDown,
}: {
  kind: string;
  column: Shown;
  place: number;
  count: number;
  sort: TableLayout["sort"];
  /** At which edge of it another one would land. */
  line: "before" | "after" | "";
  isStop: boolean;
  sortBy: (descending: boolean, field: string) => void;
  /** Where the pointer drags it, and whether it was let go there. Nowhere if they gave up. */
  drag: (x: number | undefined, isOver?: boolean) => void;
  move: (by: 1 | -1) => void;
  resize: (width: number) => void;
  hide: () => void;
  pull: (column?: Shown) => void;
  opened: (is: boolean) => void;
  filter: (field: string) => void;
  hasLead: boolean;
  onKeyDown: (event: KeyboardEvent) => void;
}) {
  const { records } = useSource();
  const { label, is, by, asks } = records.column({ kind, column: name })!;
  const [isOpen, setOpen] = useState(false);
  const isName = place === 0;
  const isSorted = (sort?.field ?? "name") === by;
  const [up, down] = sortWords(is);
  const press = useRef({ x: 0, isMoved: false, wasOpen: false });
  const pulled = useRef({ x: 0, width: 0 });
  const isFiltering = useRef(false);
  const change = (open: boolean) => {
    if (open) isFiltering.current = false;
    setOpen(open);
    opened(open);
  };
  const isHeld = ({ currentTarget, pointerId }: PointerEvent) =>
    currentTarget.hasPointerCapture(pointerId);
  const Arrow = sort?.descending ? ArrowDown : ArrowUp;
  return (
    <div
      role="columnheader"
      data-column=""
      aria-colindex={place + (hasLead ? 2 : 1)}
      aria-sort={isSorted ? (sort?.descending ? "descending" : "ascending") : undefined}
      className={cn(
        "group/head relative flex min-w-0 border-r border-hair",
        isName && "left-(--lead) z-10 bg-panel sm:sticky",
        line &&
          "before:absolute before:inset-y-0 before:z-20 before:w-0.5 before:bg-ring before:content-['']",
        line === "before" && "before:-left-0.5",
        line === "after" && "before:right-0",
      )}
    >
      <Menu.Root
        open={isOpen}
        onOpenChange={(open, { reason }) => {
          // A press can also be the beginning of a drag, so it opens once it is over.
          if (!open || reason !== "trigger-press") change(open);
        }}
      >
        <Menu.Trigger
          tabIndex={isStop ? 0 : -1}
          onKeyDown={onKeyDown}
          onPointerDown={(event) => {
            press.current = { x: event.clientX, isMoved: false, wasOpen: isOpen };
            if (event.button || isName || event.pointerType === "touch") return;
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            const { x, isMoved } = press.current;
            if (!isHeld(event) || (!isMoved && Math.abs(event.clientX - x) < 5)) return;
            press.current.isMoved = true;
            drag(event.clientX);
          }}
          onPointerUp={(event) => {
            if (press.current.isMoved) drag(event.clientX, true);
          }}
          onPointerCancel={() => drag(undefined)}
          onClick={() => {
            if (!press.current.isMoved) change(!press.current.wasOpen);
            press.current = { x: 0, isMoved: false, wasOpen: false };
          }}
          className="flex w-full min-w-0 items-center gap-1 px-(--space-3) text-left -outline-offset-2 hover:bg-(--wash-hover) hover:text-foreground aria-expanded:bg-(--wash-on) aria-expanded:text-foreground"
        >
          <span className="truncate">{label}</span>
          {isSorted && <Arrow aria-hidden className="size-3 shrink-0" />}
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner align="start" sideOffset={4} collisionPadding={8} className="z-50">
            <Menu.Popup
              className={menuSurface}
              // The filter asks for its value then.
              finalFocus={() => !isFiltering.current}
            >
              <MenuItem onClick={() => sortBy(false, by)}>
                <ArrowUp aria-hidden /> {up}
              </MenuItem>
              <MenuItem onClick={() => sortBy(true, by)}>
                <ArrowDown aria-hidden /> {down}
              </MenuItem>
              <MenuRule />
              <MenuItem
                onClick={() => {
                  isFiltering.current = true;
                  filter(asks);
                }}
              >
                <ListFilter aria-hidden /> Filter
              </MenuItem>
              {!isName && (
                <>
                  <MenuItem disabled={place === 1} onClick={() => move(-1)}>
                    <ArrowLeft aria-hidden /> Move left
                  </MenuItem>
                  <MenuItem disabled={place === count - 1} onClick={() => move(1)}>
                    <ArrowRight aria-hidden /> Move right
                  </MenuItem>
                  <MenuItem onClick={hide}>
                    <EyeOff aria-hidden /> Hide
                  </MenuItem>
                </>
              )}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      {/* With the keyboard it is Shift and an arrow on the heading. */}
      <span
        aria-hidden
        onPointerDown={(event) => {
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          pulled.current = { x: event.clientX, width };
        }}
        onPointerMove={(event) => {
          if (isHeld(event))
            pull({
              name,
              width: fittingWidth(pulled.current.width + event.clientX - pulled.current.x),
            });
        }}
        onPointerUp={(event) => {
          pull();
          const by = event.clientX - pulled.current.x;
          if (by) resize(pulled.current.width + by);
        }}
        onPointerCancel={() => pull()}
        className="absolute inset-y-0 -right-1 z-10 w-2 cursor-col-resize touch-none after:absolute after:inset-y-1.5 after:left-1/2 after:w-0.5 after:bg-hair-3 after:opacity-0 group-hover/head:after:opacity-100"
      />
    </div>
  );
}

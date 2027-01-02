import { Menu } from "@base-ui/react/menu";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  EyeOff,
  ListFilter,
  PencilLine,
  Trash2,
} from "lucide-react";
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

import { MenuItem, MenuRule, menuSurface } from "@/components/menu";
import { Popover } from "@/components/ui/popover";
import { SayDeleted } from "@/features/records/fields/deleted";
import { DeleteField } from "@/features/records/fields/delete-field";
import { FieldPopover, mayClose } from "@/features/records/fields/field-form";
import { useSource } from "@/features/records/source";
import { cn } from "@/lib/utils";
import type { Field } from "@/sync/records/types";
import { useFields } from "@/sync/records/use-records";
import { canAsk } from "./chip";
import { AddColumn } from "./columns";
import { fittingWidth, isCounted, sortWords, type Shown, type Sort } from "./layout";

/** No column gets wider by itself, however long a text in it is. */
const WIDEST_FIT = 480;

/**
 * The names of the columns. A press opens what can be done with one, dragging moves it, and its
 * edge changes the width.
 */
export function Headings({
  kind,
  columns,
  widthOf,
  sort,
  arrange,
  pull,
  opened,
  filter,
  lead,
}: ComponentProps<typeof AddColumn> & {
  /** In the order that they count. */
  sort: Sort[];
  /** Its edge is on its way. Without a column it was let go. */
  pull: (column?: Shown) => void;
  /** Whether a menu is open. */
  opened: (is: boolean) => void;
  /** A new condition about this cell. */
  filter: (name: string) => void;
  /** Stands before the names. */
  lead?: ReactNode;
}) {
  const row = useRef<HTMLDivElement>(null);
  /** The one that Tab goes to. The arrows go on to the others. */
  const [current, setCurrent] = useState(0);
  /** The gap in which the one that is being dragged would land. */
  const [gap, setGap] = useState<number>();
  /** A field that they change or delete. Its column can go meanwhile, and what they do stays. */
  const [acting, act] = useState<Acting>();
  /** The column whose menu is open. It can go meanwhile, and then somebody has to hear why. */
  const [menuOf, setMenuOf] = useState<string>();
  const [lost, setLost] = useState<string>();
  const isLost = menuOf !== undefined && !columns.some(({ name }) => name === menuOf);
  if (isLost) {
    setLost(menuOf);
    setMenuOf(undefined);
  }
  const onLost = useEffectEvent(() => opened(false));
  useEffect(() => {
    if (lost) onLost();
  }, [lost]);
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
  function keydown(event: KeyboardEvent, at: number) {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!by || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    const next = Math.max(0, Math.min(columns.length - 1, at + by));
    setCurrent(next);
    headings()[next]!.querySelector("button")!.focus();
  }
  return (
    <div
      ref={row}
      role="row"
      aria-rowindex={1}
      className="sticky top-0 z-20 grid h-(--th-h) shrink-0 grid-cols-(--cols) border-b border-hair bg-panel text-xs text-text-2"
    >
      {lead}
      {columns.map((column, at) => (
        <Heading
          key={column.name}
          {...{ kind, column, sort, pull, filter }}
          place={at}
          hasLead={!!lead}
          count={columns.length}
          line={gap === at ? "before" : gap === columns.length && at === gap - 1 ? "after" : ""}
          isStop={at === Math.min(current, columns.length - 1)}
          sortBy={(descending, field) => arrange({ sort: [{ field, descending }] })}
          drag={(x, isOver) => {
            setGap(isOver || x === undefined ? undefined : gapAt(x));
            if (!isOver || x === undefined) return;
            const to = gapAt(x);
            move(at, to > at ? to - 1 : to);
          }}
          move={(by) => move(at, at + by)}
          resize={(width) =>
            arrange({
              columns: columns.with(at, { name: column.name, width: fittingWidth(width) }),
            })
          }
          hide={() => {
            arrange({ columns: columns.toSpliced(at, 1) });
            // The keyboard goes on with the one beside it.
            setTimeout(() => headings()[at - 1]?.querySelector("button")?.focus());
          }}
          onKeyDown={(event) => keydown(event, at)}
          act={act}
          opened={(is) => {
            setMenuOf(is ? column.name : undefined);
            setLost(undefined);
            opened(is);
          }}
        />
      ))}
      {lost && <SayDeleted {...{ kind }} column={lost} />}
      {acting && (
        <ActOnField
          {...acting}
          close={() => act(undefined)}
          finalFocus={() =>
            acting.heading.isConnected
              ? acting.heading.querySelector("button")
              : (headings()[0]?.querySelector("button") ?? true)
          }
        />
      )}
      <AddColumn {...{ kind, columns, widthOf, arrange }} />
    </div>
  );
}

type Acting = { does: "edit" | "delete"; kind: string; field: Field; heading: HTMLElement };
function ActOnField({
  does,
  kind,
  field,
  heading,
  close,
  finalFocus,
}: Acting & { close: () => void; finalFocus: () => HTMLElement | true | null }) {
  const { records } = useSource();
  const now = useFields(records, kind).fields?.find(({ id }) => id === field.id) ?? field;
  /** Where its heading stood last, for a window whose column is gone. */
  const [anchor] = useState(() => {
    let last = heading.getBoundingClientRect();
    const read = () => (heading.isConnected ? (last = heading.getBoundingClientRect()) : last);
    return { getBoundingClientRect: read };
  });
  if (does === "delete") return <DeleteField {...{ kind, close, finalFocus }} field={now} />;
  return (
    <Popover open onOpenChange={(open, how) => !open && mayClose(how) && close()}>
      <FieldPopover {...{ kind, anchor, finalFocus }} field={now} done={close} cancel={close} />
    </Popover>
  );
}

/** As wide as the widest value in sight. */
function fitOf(heading: HTMLElement) {
  const at = heading.getAttribute("aria-colindex")!;
  const cells = heading
    .closest("[role=grid]")!
    .querySelectorAll<HTMLElement>(`[data-row] > [aria-colindex="${at}"]`);
  const wide = [...cells].map((cell) => {
    // Of the texts and the marks beside them, because what is around them is as wide as the column.
    const parts: DOMRect[] = [];
    const texts = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const range = document.createRange();
      range.selectNode(texts.currentNode);
      parts.push(range.getBoundingClientRect());
    }
    if (!parts.length) return 0;
    for (const mark of cell.querySelectorAll("[aria-hidden], img"))
      if (!mark.closest("button")) parts.push(mark.getBoundingClientRect());
    const seen = parts.filter(({ width }) => width);
    return Math.max(...seen.map(({ right }) => right)) - Math.min(...seen.map(({ left }) => left));
  });
  const name = heading.querySelector("span")!.scrollWidth + 8;
  return Math.min(WIDEST_FIT, Math.ceil(Math.max(name, ...wide)) + 18);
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
  act,
}: {
  kind: string;
  column: Shown;
  place: number;
  count: number;
  sort: Sort[];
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
  filter: (name: string) => void;
  hasLead: boolean;
  onKeyDown: (event: KeyboardEvent) => void;
  act: (on: Acting) => void;
}) {
  const { records, canEdit } = useSource();
  /** A field of the team, which its people change from here. */
  const { via } = records.column({ kind, column: name })!;
  const from = via ?? { kind, column: name };
  const own = canEdit
    ? records.fields(from.kind)?.find((one) => one.own_type && one.field === from.column)
    : undefined;
  const heading = useRef<HTMLDivElement>(null);
  const { label, is, by } = records.column({ kind, column: name })!;
  const [isOpen, setOpen] = useState(false);
  const isName = place === 0;
  const sorted = sort.find(({ field }) => field === by);
  const [up, down] = sortWords(is);
  const press = useRef({ x: 0, isMoved: false, wasOpen: false });
  const pulled = useRef({ x: 0, width: 0 });
  /** What they chose asks for something itself, and has the keyboard then. */
  const isFiltering = useRef(false);
  const change = (open: boolean) => {
    if (open) isFiltering.current = false;
    setOpen(open);
    opened(open);
  };
  const isHeld = ({ currentTarget, pointerId }: PointerEvent) =>
    currentTarget.hasPointerCapture(pointerId);
  const actOn = (does: Acting["does"]) => {
    isFiltering.current = true;
    act({ does, kind: from.kind, field: own!, heading: heading.current! });
  };
  const Arrow = sorted?.descending ? ArrowDown : ArrowUp;
  return (
    <div
      ref={heading}
      role="columnheader"
      data-column=""
      aria-colindex={place + (hasLead ? 2 : 1)}
      // Only the first one of several can say so here. The line below the table names them all.
      aria-sort={
        sorted && sorted === sort[0] ? (sorted.descending ? "descending" : "ascending") : undefined
      }
      className={cn(
        "group/head relative flex min-w-0",
        isName && "sticky left-(--lead) z-10 border-r border-hair bg-panel",
        line &&
          "before:absolute before:inset-y-0 before:z-20 before:w-0.5 before:bg-ring before:content-['']",
        line === "before" && "before:-left-px",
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
          onContextMenu={(event) => {
            event.preventDefault();
            change(true);
          }}
          className={cn(
            "flex w-full min-w-0 cursor-pointer items-center gap-1 px-2 text-left -outline-offset-2 hover:bg-(--wash-hover) hover:text-foreground aria-expanded:bg-(--wash-on) aria-expanded:text-foreground",
            isName && !hasLead && "pl-(--space-4)",
            isCounted(is) && "justify-end",
          )}
        >
          <span className="truncate">{label}</span>
          {sorted && <Arrow aria-hidden className="size-3 shrink-0" />}
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner align="start" sideOffset={4} collisionPadding={8} className="z-50">
            <Menu.Popup
              className={cn(menuSurface, "w-52")}
              // The filter asks for its value then.
              finalFocus={() => !isFiltering.current}
            >
              <MenuItem onClick={() => sortBy(false, by)}>
                <ArrowUp aria-hidden /> {up}
              </MenuItem>
              <MenuItem onClick={() => sortBy(true, by)}>
                <ArrowDown aria-hidden /> {down}
              </MenuItem>
              {(!via || canAsk(records, kind)(name)) && (
                <>
                  <MenuRule />
                  <MenuItem
                    onClick={() => {
                      isFiltering.current = true;
                      filter(name);
                    }}
                  >
                    <ListFilter aria-hidden /> Filter
                  </MenuItem>
                </>
              )}
              {!isName && (
                <>
                  <MenuRule />
                  <MenuItem disabled={place === 1} onClick={() => move(-1)}>
                    <ArrowLeft aria-hidden /> Move left
                  </MenuItem>
                  <MenuItem disabled={place === count - 1} onClick={() => move(1)}>
                    <ArrowRight aria-hidden /> Move right
                  </MenuItem>
                  <MenuItem onClick={hide}>
                    <EyeOff aria-hidden /> Hide
                  </MenuItem>
                  {own && (
                    <>
                      <MenuRule />
                      <MenuItem onClick={() => actOn("edit")}>
                        <PencilLine aria-hidden /> Edit field
                      </MenuItem>
                      <MenuItem tone="danger" onClick={() => actOn("delete")}>
                        <Trash2 aria-hidden /> Delete field
                      </MenuItem>
                    </>
                  )}
                </>
              )}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      <span
        role="separator"
        aria-orientation="vertical"
        aria-label={`Width of ${label}`}
        aria-valuenow={width}
        tabIndex={isStop ? 0 : -1}
        title="Drag to resize, double-click to fit"
        onDoubleClick={(event) => resize(fitOf(event.currentTarget.parentElement!))}
        onKeyDown={(event) => {
          const step = { ArrowLeft: -16, ArrowRight: 16 }[event.key];
          if (!step) return;
          event.preventDefault();
          event.stopPropagation();
          resize(width + step);
        }}
        onPointerDown={(event) => {
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          // The name can be wider than it asks for, and is dragged from what it is.
          pulled.current = {
            x: event.clientX,
            width: event.currentTarget.parentElement!.offsetWidth,
          };
        }}
        onPointerMove={(event) => {
          if (!isHeld(event)) return;
          const by = event.clientX - pulled.current.x;
          if (by) pull({ name, width: fittingWidth(pulled.current.width + by) });
        }}
        onPointerUp={(event) => {
          pull();
          const by = event.clientX - pulled.current.x;
          if (Math.abs(by) > 1) resize(pulled.current.width + by);
        }}
        onPointerCancel={() => pull()}
        className="absolute inset-y-0 -right-1 z-10 w-2 cursor-col-resize touch-none outline-none after:absolute after:inset-y-1.5 after:left-1/2 after:w-px after:bg-hair-3 after:opacity-0 group-hover/head:after:opacity-100 focus-visible:after:w-0.5 focus-visible:after:bg-ring focus-visible:after:opacity-100"
      />
    </div>
  );
}

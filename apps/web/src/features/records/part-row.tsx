import { Menu } from "@base-ui/react/menu";
import { ChevronDown } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

import { MenuItem, menuSurface } from "@/components/menu";
import { cn } from "@/lib/utils";

export type Part = { name: string; count?: ReactNode; shows: ReactNode };

const look =
  "relative flex shrink-0 items-center gap-1.5 whitespace-nowrap text-text-2 -outline-offset-2 hover:text-foreground";

/**
 * The names of the parts of a record, of which one is open. Those that do not fit are behind "4 more",
 * and the open one is always in the row. Arrow keys lead from one to the next, through all of them.
 */
export function PartRow({
  id,
  label,
  parts,
  open,
  choose,
  className,
}: {
  /** Names the place that shows the open one. */
  id: string;
  label: string;
  parts: Part[];
  open: string;
  choose: (name: string) => void;
  className: string;
}) {
  const row = useRef<HTMLDivElement>(null);
  const all = useRef<HTMLDivElement>(null);
  const fit = useFit(row, all, parts);
  const at = parts.findIndex(({ name }) => name === open);
  // The open one has the last place in the row if it would be behind the button.
  const shown = at < fit ? parts.slice(0, fit) : [...parts.slice(0, fit - 1), parts[at]!];
  const rest = parts.filter((part) => !shown.includes(part));
  const openTab = () => row.current!.querySelector<HTMLElement>("[aria-selected=true]");
  // One that comes into the row with an arrow gets the keyboard once it is there.
  const isWanted = useRef(false);
  useEffect(() => {
    if (isWanted.current) openTab()?.focus();
    isWanted.current = false;
  }, [open]);
  const wasChosen = useRef(false);
  return (
    <div
      ref={row}
      className={cn(
        "sticky top-0 z-10 flex h-[calc(var(--ctl-lg)+4px)] shrink-0 items-stretch gap-(--space-4) overflow-hidden border-b border-hair bg-panel max-sm:h-12",
        className,
      )}
    >
      <div
        role="tablist"
        aria-label={label}
        onKeyDown={(event) => {
          const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
          const next = by && parts[at + by];
          if (!next) return;
          event.preventDefault();
          isWanted.current = true;
          choose(next.name);
        }}
        className="contents"
      >
        {shown.map(({ name, count }) => (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={name === open}
            aria-controls={id}
            tabIndex={name === open ? 0 : -1}
            onClick={() => choose(name)}
            className={cn(
              look,
              name === open &&
                "font-medium text-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-foreground",
            )}
          >
            {name}
            {count}
          </button>
        ))}
      </div>
      {rest.length > 0 && (
        <Menu.Root onOpenChange={(isOpen) => isOpen && (wasChosen.current = false)}>
          <Menu.Trigger
            aria-label={`${String(rest.length)} more tabs`}
            className={cn(look, "gap-1 aria-expanded:text-foreground")}
          >
            <More count={rest.length} />
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Positioner align="end" sideOffset={4} collisionPadding={8} className="z-50">
              <Menu.Popup
                // Whoever chose one goes on from it.
                finalFocus={() => (wasChosen.current ? openTab() : true)}
                className={cn(menuSurface, "w-44 outline-none")}
              >
                {rest.map(({ name, count }) => (
                  <MenuItem
                    key={name}
                    onClick={() => {
                      wasChosen.current = true;
                      choose(name);
                    }}
                  >
                    <span className="flex-1">{name}</span>
                    {count}
                  </MenuItem>
                ))}
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
      )}
      {/* All of them, and the button last, in a row that nobody sees. It says how wide each is. */}
      <div
        ref={all}
        aria-hidden
        className="pointer-events-none invisible absolute flex h-0 w-max overflow-hidden"
      >
        {parts.map(({ name, count }) => (
          // As wide as when it is open, so that opening one takes no other out of the row.
          <span key={name} className={cn(look, "font-medium")}>
            {name}
            {count}
          </span>
        ))}
        <span className={cn(look, "gap-1")}>
          <More count={parts.length} />
        </span>
      </div>
    </div>
  );
}
const More = ({ count }: { count: number }) => (
  <>
    <span className="tabular-nums">{count} more</span>
    <ChevronDown aria-hidden className="size-3.5 text-icon" />
  </>
);

/** How many of the parts fit into the row, with the button beside them if there are more. */
function useFit(
  row: RefObject<HTMLElement | null>,
  all: RefObject<HTMLElement | null>,
  parts: Part[],
) {
  const [fit, setFit] = useState(parts.length);
  const names = parts.map(({ name }) => name).join();
  useLayoutEffect(() => {
    const [own, probe] = [row.current!, all.current!];
    const measure = () => {
      const { paddingLeft, paddingRight, columnGap } = getComputedStyle(own);
      const gap = parseFloat(columnGap);
      const room = own.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
      const widths = [...probe.children].map((one) => one.getBoundingClientRect().width);
      const more = widths.pop()!;
      const until = (count: number) =>
        widths.slice(0, count).reduce((sum, width) => sum + width + gap, 0);
      let count = widths.length;
      if (until(count) - gap > room) while (count > 1 && until(count) + more > room) count -= 1;
      setFit(count);
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(own);
    // A number can come later, or change.
    watch.observe(probe);
    return () => watch.disconnect();
  }, [row, all, names]);
  return fit;
}

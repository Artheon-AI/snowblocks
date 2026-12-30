import { Menu } from "@base-ui/react/menu";
import { Check, ChevronDown, Kanban, Table2 } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { MenuItem, menuSurface } from "@/components/menu";
import { buttonVariants } from "@/components/ui/button";
import { asList } from "@/lib/press-outside";
import { cn } from "@/lib/utils";
import type { View } from "./deal-views";

type Props = {
  /** By what each is called in the address, in their order. */
  views: Record<string, View>;
  chosen: string;
  /** Whether this person looks at it as a board. */
  isBoard: (view: string) => boolean;
  open: (view: string, separate: boolean) => void;
};

/** The ways to look at the records of a page, as a row of tabs over the table. */
export function ViewTabs({ views, chosen, isBoard, open }: Props) {
  const strip = useRef<HTMLElement>(null);
  /** What is out of sight at either end. */
  const [more, setMore] = useState({ before: false, after: false });
  useEffect(() => {
    strip.current
      ?.querySelector("[aria-current=true]")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [chosen]);
  useLayoutEffect(() => {
    const element = strip.current!;
    const measure = () => {
      const before = element.scrollLeft > 1;
      const after = element.scrollLeft + element.clientWidth < element.scrollWidth - 1;
      setMore((now) => (now.before === before && now.after === after ? now : { before, after }));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    element.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", measure);
    };
  }, []);
  return (
    <div className="flex h-(--strip-h) shrink-0 items-stretch gap-(--space-2) border-b border-hair pr-(--space-3) max-sm:h-11 [&:has(+[data-nothing])]:hidden">
      <nav
        ref={strip}
        aria-label="Views"
        onKeyDown={(event) => {
          const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
          if (!by) return;
          event.preventDefault();
          const tabs = [...event.currentTarget.querySelectorAll("button")];
          tabs[tabs.indexOf(event.target as HTMLButtonElement) + by]?.focus();
        }}
        className={cn(
          "no-scrollbar flex min-w-0 items-stretch gap-4 overflow-x-auto pr-0.5 pl-(--space-4)",
          more.before && "mask-l-from-[calc(100%-2.5rem)]",
          more.after && "mask-r-from-[calc(100%-2.5rem)]",
        )}
      >
        {Object.entries(views).map(([key, { name }]) => (
          <button
            key={key}
            type="button"
            title={name}
            aria-current={key === chosen ? "true" : undefined}
            onClick={(event) => open(key, event.metaKey || event.ctrlKey)}
            className="relative flex h-full max-w-56 min-w-0 shrink-0 cursor-pointer scroll-mx-10 items-center rounded-sm text-text-2 -outline-offset-2 hover:text-foreground aria-current:font-medium aria-current:text-foreground aria-current:after:absolute aria-current:after:inset-x-0 aria-current:after:bottom-0 aria-current:after:h-0.5 aria-current:after:bg-foreground"
          >
            <span className="truncate">{name}</span>
          </button>
        ))}
      </nav>
      {(more.before || more.after) && <AllViews {...{ views, chosen, isBoard, open }} />}
    </div>
  );
}

/** Every one by its name, where there are more than fit beside each other. */
function AllViews({ views, chosen, isBoard, open }: Props) {
  const label = `All ${String(Object.keys(views).length)} views`;
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger
        aria-label={label}
        title={label}
        className={cn(
          buttonVariants({ variant: "tool", size: "icon-xs" }),
          "my-auto max-sm:size-11",
        )}
      >
        <ChevronDown aria-hidden />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={4} collisionPadding={8} className="z-50">
          <Menu.Popup ref={asList} className={cn(menuSurface, "w-72 outline-none")}>
            {Object.entries(views).map(([key, { name }]) => (
              <MenuItem
                key={key}
                aria-current={key === chosen ? "true" : undefined}
                onClick={(event) => open(key, event.metaKey || event.ctrlKey)}
              >
                {isBoard(key) ? <Kanban aria-hidden /> : <Table2 aria-hidden />}
                <span className="truncate">{name}</span>
                {key === chosen && <Check aria-hidden className="ml-auto" />}
              </MenuItem>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

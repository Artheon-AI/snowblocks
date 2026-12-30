import { Fragment, useRef, type ReactNode } from "react";

import { Edge } from "@/components/edge";
import { listWidths } from "@/features/tabs/model";
import type { Navigation } from "@/features/tabs/use-navigation";
import { useWidth } from "@/lib/narrow";
import { places, sectionOf, type Section } from "./places";

const row =
  "flex h-11 w-full min-w-0 items-center gap-2 rounded-lg px-2 text-left text-text-2 hover:bg-(--wash-hover) hover:text-foreground aria-[current=page]:bg-(--wash-on) aria-[current=page]:font-medium aria-[current=page]:text-foreground sm:h-(--row-h) [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-icon hover:[&>svg]:text-foreground aria-[current=page]:[&>svg]:text-foreground";

/** The pages of one section, beside the page that is open. */
export function PageList({
  nav,
  pick,
  section: { title, pages, below = [] },
  head,
  countOf,
  children,
}: {
  nav: Navigation;
  pick: Navigation["go"];
  section: Section;
  /** Stands at the top instead of the title, such as a menu about all of it. */
  head?: ReactNode;
  /** How much is on a page, at the end of its line. */
  countOf?: (place: Section["pages"][number]) => ReactNode;
  /** What else belongs at the end of the list. */
  children?: ReactNode;
}) {
  return (
    <nav aria-label={title + " pages"} className="min-w-0 flex-1 overflow-y-auto bg-panel">
      {head ? (
        <div className="flex h-(--head-h) items-center justify-between gap-1 border-b border-hair px-2">
          {head}
        </div>
      ) : (
        <h2 className="flex h-(--head-h) items-center border-b border-hair px-(--space-4) text-base font-semibold">
          {title}
        </h2>
      )}
      <div className="flex flex-col gap-px px-2 pt-(--space-2) pb-3">
        {[...pages, ...below].map((place) => {
          const { title, icon: Icon } = places[place];
          return (
            <Fragment key={place}>
              {place === below[0] && <Rule />}
              <button
                type="button"
                aria-current={sectionOf(nav.tab.place)?.page === place ? "page" : undefined}
                onClick={(event) => pick(place, event.metaKey || event.ctrlKey)}
                className={row}
              >
                <Icon aria-hidden />
                <span className="truncate">{title}</span>
                {countOf?.(place)}
              </button>
            </Fragment>
          );
        })}
        {children}
      </div>
    </nav>
  );
}
const Rule = () => (
  <span aria-hidden className="mx-(--space-2) my-(--space-1-5) h-px shrink-0 bg-hair" />
);
/** Puts Get started back in the rail and opens it. */
export function ShowStart({ show }: { show: () => void }) {
  const { icon: Icon, title } = places.start;
  return (
    <>
      <Rule />
      <button type="button" onClick={show} className={row}>
        <Icon aria-hidden />
        <span className="truncate">Show {title}</span>
      </button>
    </>
  );
}
/** The list with the edge that changes its width. Until someone does, the look decides. */
export function PageListColumn({ nav, children }: { nav: Navigation; children: ReactNode }) {
  const column = useRef<HTMLDivElement>(null);
  const width = useWidth(column, nav.width ?? 240);
  return (
    <div className="hidden sm:flex">
      <div
        ref={column}
        className="flex w-(--list-w) border-r border-hair"
        style={{ width: nav.width }}
      >
        {children}
      </div>
      <Edge
        label="Resize the page list"
        of="left"
        {...{ width, ...listWidths }}
        resize={nav.resize}
      />
    </div>
  );
}

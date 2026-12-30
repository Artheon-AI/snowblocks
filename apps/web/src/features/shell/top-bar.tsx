import { ArrowLeft, ArrowRight, GalleryVerticalEnd, Menu, Search } from "lucide-react";
import type { MouseEventHandler, ReactNode, Ref, RefObject } from "react";

import type { WorkspaceBlocks } from "@/features/blocks/use-blocks";
import type { Navigation } from "@/features/tabs/use-navigation";
import WorkspaceSwitcher, { type Switcher } from "@/features/workspace/workspace-switcher";
import { useDesktop } from "@/lib/desktop";
import { continueHere, letGo } from "@/lib/focus";
import { useNarrow } from "@/lib/narrow";
import { changesIn, recordIn } from "@/lib/place";
import { cn } from "@/lib/utils";
import { CrmIcon, placeLook } from "./place-look";
import { crm, sectionOf } from "./places";

function Tool({
  label,
  slim,
  ...props
}: {
  label: string;
  /** The two that stand together for a mouse. */
  slim?: boolean;
  children: ReactNode;
  disabled?: boolean;
  onClick: MouseEventHandler<HTMLButtonElement>;
  ref?: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      className={cn(
        "press grid h-11 shrink-0 place-items-center rounded-lg text-icon hover:bg-(--wash-on) hover:text-foreground disabled:opacity-40 [&_svg]:size-[1.125rem]",
        slim ? "w-8" : "w-11",
      )}
      {...props}
    />
  );
}

/** What the page is about. In a narrow window it also has the way to everything else. */
export function TopBar({
  nav,
  blocks,
  switcher,
  missing,
  menu,
  openMenu,
  openTabs,
  search,
  end,
}: {
  nav: Navigation;
  blocks: WorkspaceBlocks["blocks"];
  switcher: Switcher;
  /** Nothing is at this address, so there is nothing to name. */
  missing: boolean;
  menu: RefObject<HTMLButtonElement | null>;
  openMenu: () => void;
  openTabs: () => void;
  search: () => void;
  /** Where the page puts what belongs to all of it. */
  end: Ref<HTMLDivElement>;
}) {
  const narrow = useNarrow();
  const desktop = useDesktop();
  const { place, back, forward } = nav.tab;
  const section = missing ? undefined : sectionOf(place);
  /** One record, or one change, which belongs to the page with all of them. */
  const isRecord = !!section && !!recordIn(place);
  const isOne = isRecord || (!!section && !!changesIn(place));
  // On a wider window the rail and the tabs say which page it is.
  const title = missing
    ? undefined
    : (narrow && place !== "home") || isOne
      ? placeLook(place, blocks, nav.names).title
      : section?.title;
  return (
    <header
      // There the bar with the tabs is gone, and this one moves the window.
      data-tauri-drag-region={narrow && desktop ? "deep" : undefined}
      className={cn(
        "flex h-(--head-h) shrink-0 items-center border-b border-hair px-(--space-2) max-sm:px-1",
        narrow && desktop && "title-bar",
      )}
    >
      {narrow &&
        (isRecord ? (
          <Tool
            label="Back"
            onClick={(event) => {
              letGo(event);
              nav.leave(section.page!);
            }}
          >
            <ArrowLeft />
          </Tool>
        ) : (
          <Tool ref={menu} label="Open navigation" onClick={openMenu}>
            <Menu />
          </Tool>
        ))}
      {/* A browser has its own. */}
      {narrow && desktop && !isRecord && (
        <>
          <Tool
            slim
            label="Back"
            disabled={!back.length}
            onClick={(event) => {
              letGo(event);
              nav.step("back");
            }}
          >
            <ArrowLeft />
          </Tool>
          <Tool
            slim
            label="Forward"
            disabled={!forward.length}
            onClick={(event) => {
              letGo(event);
              nav.step("forward");
            }}
          >
            <ArrowRight />
          </Tool>
        </>
      )}
      {section?.section === crm && (
        <span className="ml-(--space-2) flex shrink-0 items-center text-icon">
          <CrmIcon />
        </span>
      )}
      {section?.section === crm && !narrow && (
        <>
          <span className="shrink-0 pl-(--space-2) text-text-2">{crm.title}</span>
          <Slash />
          {isOne && <Above {...section} go={nav.go} />}
        </>
      )}
      <h1
        ref={continueHere}
        tabIndex={-1}
        data-holds=""
        aria-label={title === undefined ? switcher.current.name : undefined}
        className={cn(
          "min-w-0 outline-none",
          title !== undefined && "truncate px-(--space-2) font-semibold max-sm:text-base",
          title !== undefined && section?.section !== crm && "text-base",
          section?.section === crm && !narrow && "pl-0",
        )}
      >
        {title ?? <WorkspaceSwitcher {...switcher} />}
      </h1>
      <div ref={end} className="ml-auto flex min-w-0 shrink-0 items-center pr-1 max-sm:pr-0" />
      {narrow && (
        <div className="flex shrink-0">
          {nav.tabs.length > 1 && (
            <Tool label="Open tabs" onClick={openTabs}>
              <GalleryVerticalEnd />
            </Tool>
          )}
          <Tool label="Search" onClick={search}>
            <Search />
          </Tool>
        </div>
      )}
    </header>
  );
}

const Slash = () => (
  <span aria-hidden className="shrink-0 px-(--space-2) text-hair-3">
    /
  </span>
);
/** The page that the open one belongs to, which leads back there. */
function Above({
  title,
  page,
  go,
}: NonNullable<ReturnType<typeof sectionOf>> & { go: Navigation["go"] }) {
  return (
    <>
      <button
        type="button"
        onClick={(event) => page && go(page, event.metaKey || event.ctrlKey)}
        className="shrink-0 rounded-sm text-text-2 hover:text-foreground"
      >
        {title}
      </button>
      <Slash />
    </>
  );
}

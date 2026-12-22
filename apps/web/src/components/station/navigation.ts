import { uuid, type components } from "@snowblocks/api-client";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useLayoutEffect, useState } from "react";

type Actor = components["schemas"]["AccountContext"];
export type Place = "home" | "help" | "shortcuts" | `block-${string}`;
export type Theme = "light" | "dark" | "system";
type Tab = { id: string; place: Place; back: Place[]; forward: Place[] };
type Layout = {
  tabs: Tab[];
  active: string;
  /** Places opened last, newest first. Their names are looked up when shown. */
  recent: Place[];
  width: number;
  theme: Theme;
};
const memory = new Map<string, Layout>();

function isPlace(value: unknown): value is Place {
  return (
    value === "home" ||
    value === "help" ||
    value === "shortcuts" ||
    (typeof value === "string" && value.startsWith("block-") && uuid.test(value.slice(6)))
  );
}
/** A block keeps its place when its name or destination changes. */
export const blockPlace = (id: string): Place => `block-${id}`;
export const blockIn = (place: Place) => (place.startsWith("block-") ? place.slice(6) : undefined);
function isTab(tab: Tab) {
  return (
    tab &&
    typeof tab.id === "string" &&
    isPlace(tab.place) &&
    [tab.back, tab.forward].every((list) => Array.isArray(list) && list.every(isPlace))
  );
}
function newTab(place: Place): Tab {
  return { id: crypto.randomUUID(), place, back: [], forward: [] };
}
function activeTab(layout: Layout) {
  return layout.tabs.find((tab) => tab.id === layout.active)!;
}
/** Home lists the recent places, so it is not one of them. */
function remember(layout: Layout): Layout {
  const { place } = activeTab(layout);
  if (place === "home" || layout.recent[0] === place) return layout;
  const others = layout.recent.filter((other) => other !== place);
  return { ...layout, recent: [place, ...others].slice(0, 6) };
}
function keyFor(actor: Actor, workspace: string) {
  return `snowblocks:layout:${actor.instance_id}:${actor.account_id}:${workspace}`;
}
function restore(key: string): Layout {
  const live = memory.get(key);
  if (live) return live;
  try {
    const saved: Layout = JSON.parse(localStorage.getItem(key) ?? "null");
    if (
      saved &&
      Array.isArray(saved.tabs) &&
      saved.tabs.every(isTab) &&
      new Set(saved.tabs.map((tab) => tab.id)).size === saved.tabs.length &&
      activeTab(saved) &&
      Number.isInteger(saved.width) &&
      saved.width >= 192 &&
      saved.width <= 360 &&
      ["light", "dark", "system"].includes(saved.theme)
    )
      return {
        ...saved,
        // Layouts saved before there were recent places have none.
        recent: Array.isArray(saved.recent)
          ? [...new Set(saved.recent.filter(isPlace))].slice(0, 6)
          : [],
      };
  } catch {
    /* Storage may be disabled or damaged. */
  }
  const tab = newTab("home");
  return { tabs: [tab], active: tab.id, recent: [], width: 240, theme: "system" };
}
function searchFor(place: Place) {
  return place === "home" ? {} : { page: place };
}
export function resumeSearch(actor: Actor, workspace: string) {
  return searchFor(activeTab(restore(keyFor(actor, workspace))).place);
}
function updateTab(layout: Layout, tab: Tab) {
  return { ...layout, tabs: layout.tabs.map((item) => (item.id === tab.id ? tab : item)) };
}
function visit(layout: Layout, place: Place) {
  const tab = activeTab(layout);
  if (tab.place === place) return layout;
  return updateTab(layout, {
    ...tab,
    place,
    back: [tab.place, ...tab.back].slice(0, 100),
    forward: [],
  });
}

/** Forget places that no longer exist. The open tab stays, so its page can say so. */
function prune(layout: Layout, gone: (place: Place) => boolean) {
  const trail = (places: Place[], from: Place) =>
    places.filter((place, i) => {
      if (gone(place)) return false;
      // Two visits can meet once the place between them is gone.
      return place !== (places.slice(0, i).findLast((other) => !gone(other)) ?? from);
    });
  return {
    ...layout,
    recent: layout.recent.filter((place) => !gone(place)),
    tabs: layout.tabs
      .filter((tab) => tab.id === layout.active || !gone(tab.place))
      .map((tab) => ({
        ...tab,
        back: trail(tab.back, tab.place),
        forward: trail(tab.forward, tab.place),
      })),
  };
}

export function useNavigation(actor: Actor, workspace: string) {
  const key = keyFor(actor, workspace);
  const navigate = useNavigate();
  // The router publishes the next URL before it unmounts the previous workspace.
  // Never apply that destination to the workspace we are leaving.
  const route = useLocation({
    select: (location) =>
      location.pathname === `/instances/${actor.instance_id}/workspaces/${workspace}`
        ? (new URLSearchParams(location.searchStr).get("page") ?? "home")
        : null,
  });
  const linked = route ?? "home";
  const [previous, setPrevious] = useState(linked);
  const [layout, setLayout] = useState(() => {
    const saved = restore(key);
    return isPlace(linked) ? remember(visit(saved, linked)) : saved;
  });
  if (route !== null && previous !== linked) {
    setPrevious(linked);
    if (isPlace(linked)) setLayout(remember(visit(layout, linked)));
  }
  useLayoutEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(layout));
      memory.delete(key);
    } catch {
      memory.set(key, layout);
    }
  }, [key, layout]);
  const tab = activeTab(layout);
  function commit(next: Layout) {
    setLayout(remember(next));
    const place = activeTab(next).place;
    if (place !== linked) void navigate({ to: ".", search: searchFor(place) });
  }
  function go(place: Place, separate = false) {
    if (!separate) return commit(visit(layout, place));
    const added = newTab(place);
    commit({ ...layout, tabs: [...layout.tabs, added], active: added.id });
  }
  function step(direction: "back" | "forward") {
    const [place, ...remaining] = tab[direction];
    if (!place) return;
    const other = direction === "back" ? "forward" : "back";
    commit(
      updateTab(layout, {
        ...tab,
        place,
        [direction]: remaining,
        [other]: [tab.place, ...tab[other]],
      }),
    );
  }
  function close(id: string) {
    if (layout.tabs.length === 1) return;
    const index = layout.tabs.findIndex((item) => item.id === id);
    const tabs = layout.tabs.filter((item) => item.id !== id);
    const active = tab.id === id ? tabs[Math.min(index, tabs.length - 1)]!.id : tab.id;
    commit({ ...layout, tabs, active });
  }
  /** Drop references to blocks this workspace no longer has. */
  function forgetBlocks(missing: (id: string) => boolean) {
    const gone = (place: Place) => {
      const id = blockIn(place);
      return id !== undefined && missing(id);
    };
    const held = [
      ...layout.recent,
      ...layout.tabs.flatMap((item) => [
        ...(item.id === layout.active ? [] : [item.place]),
        ...item.back,
        ...item.forward,
      ]),
    ];
    if (held.some(gone)) setLayout(prune(layout, gone));
  }
  return {
    ...layout,
    tab,
    forgetBlocks,
    unavailable: !isPlace(linked),
    go,
    step,
    close,
    activate: (active: string) => commit({ ...layout, active }),
    resize: (width: number) =>
      setLayout({ ...layout, width: Math.max(192, Math.min(360, Math.round(width))) }),
    setTheme: (theme: Theme) => setLayout({ ...layout, theme }),
  };
}
export type Navigation = ReturnType<typeof useNavigation>;

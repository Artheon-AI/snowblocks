import type { components } from "@snowblocks/api-client";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import type { WorkspaceBlocks } from "@/features/blocks/use-blocks";
import type { TableLayout } from "@/features/records/table/layout";
import { read, subscribe, write } from "@/lib/browser-store";
import { blockIn, isPlace, pageOf, readPeek, recordIn, type Place } from "@/lib/place";
import {
  activeTab,
  arrive,
  closePeek,
  lastOf,
  move,
  newTab,
  positionOf,
  searchFor,
  swap,
  updateTab,
  visit,
  type Device,
  type Member,
  type Tabs,
} from "./model";
import { keyFor, parse, prune, readDevice, save, savedDevice, savedPlaces, start } from "./storage";
import { useNames } from "./use-names";

type Actor = components["schemas"]["AccountContext"];

export function useNavigation(
  actor: Actor,
  member: Member,
  list: WorkspaceBlocks,
  /** The places saved here before the instance was asked for the list this page opened with. */
  before: Place[] | undefined,
) {
  const key = keyFor(actor, member);
  const navigate = useNavigate();
  // The router publishes the next URL before it unmounts the previous workspace.
  // Never apply that destination to the workspace we are leaving.
  const location = useLocation({
    select: (next) =>
      next.pathname === `/instances/${actor.instance_id}/workspaces/${member.workspace_id}`
        ? next
        : null,
  });
  const search = location && new URLSearchParams(location.searchStr);
  const linked = search && (search.get("page") ?? "home");
  const { __TSR_key: entry, position: stands, resumed = false } = location?.state ?? {};
  const position = stands?.member === member.membership_id ? stands : undefined;
  // Whoever is sent back to where a membership that ended was, came back as somebody new.
  const outdated = resumed && !position;
  const place = outdated ? "home" : isPlace(linked) ? linked : undefined;
  const [previous, setPrevious] = useState(entry);
  /** Where the address leads, with the record beside it. */
  const at = place && {
    place,
    peek: outdated ? undefined : readPeek(place, search?.get("peek")),
  };
  const [known, setLayout] = useState(() => start(key, at, position));
  // Another window saved these meanwhile. Only news or a later list can rule them out.
  const [newer, setNewer] = useState(() =>
    before ? savedPlaces(actor, member).filter((other) => !before.includes(other)) : [],
  );
  if (list.checking && newer.length) setNewer([]);
  const text = useSyncExternalStore(subscribe, () => read("localStorage", key));
  const device = useMemo(() => readDevice(parse(text)), [text]);
  let layout = known;
  if (location && previous !== entry) {
    setPrevious(entry);
    if (at) layout = arrive(layout, at, position);
  }
  const names = useNames(list.records, [
    ...layout.tabs.flatMap(({ place, peek }) => [place, ...(peek ? [peek] : [])]),
    ...device.recent,
  ]);
  /** The server has no such record, or not for them. */
  const isMissing = (other: Place) => names.has(other) && names.get(other) === undefined;
  const gone = (other: Place) => {
    if (recordIn(other)) return isMissing(other);
    const id = blockIn(other);
    return id !== undefined && (newer.includes(other) ? list.removed(id) : list.gone(id));
  };
  if (!list.checking) layout = prune(layout, gone, !resumed);
  if (layout !== known) setLayout(layout);
  const tab = activeTab(layout);

  const latest = useRef<{ commit: typeof commit; layout: Tabs }>(undefined);
  // The new entry says which tab and step it stands for, so that the browser's
  // own Back and Forward find them again. The router ignores a repeated one.
  function commit(next: Tabs, replace = false) {
    // A reply can arrive after the person has left this workspace.
    if (!location || !latest.current) return;
    setLayout(next);
    const at = activeTab(next);
    const state = { position: positionOf(at, member) };
    void navigate({ to: ".", search: searchFor(at), state, replace });
  }
  useLayoutEffect(() => {
    latest.current = { commit, layout };
    return () => {
      latest.current = undefined;
    };
  });
  // An address that was typed or followed now stands for the tab it opened in.
  // So does one that returned here, once the list says which tabs are left.
  const checked = !!list.blocks && !list.failed && !list.checking;
  const unclaimed = !!place && (!position || (resumed && checked));
  useEffect(() => {
    if (unclaimed) latest.current?.commit(latest.current.layout, true);
  }, [unclaimed, entry]);

  useLayoutEffect(() => {
    write("sessionStorage", key, JSON.stringify(layout));
    const used = () => save(key, layout);
    if (document.hasFocus()) used();
    window.addEventListener("focus", used);
    return () => window.removeEventListener("focus", used);
  }, [key, layout]);

  // A place is recent once it was opened and is known to exist. Home lists the
  // recent places, so it is not one of them, and Get started has a tile while it is offered.
  const block = blockIn(tab.place);
  const exists =
    !!place &&
    tab.place !== "home" &&
    tab.place !== "start" &&
    (!block || !!list.blocks?.some((item) => item.block_id === block)) &&
    (!recordIn(tab.place) || names.get(tab.place) !== undefined);
  const peeked = tab.peek && names.get(tab.peek) !== undefined ? tab.peek : undefined;
  /** The step whose page is recent already. */
  const noted = useRef<string>(undefined);
  useEffect(() => {
    const note = (at: Place) => {
      // The tabs of a page are one place.
      const place = pageOf(at);
      const { recent: before, visited } = savedDevice(key);
      const recent = [place, ...before.filter((other) => other !== place)].slice(0, 6);
      // Of a record only its place is kept, which goes once the record is erased.
      const isOwn = !recordIn(place) && !blockIn(place);
      const times = { ...visited, ...(isOwn && { [place]: Date.now() }) };
      const known = recent.flatMap((one) => (times[one] ? [[one, times[one]] as const] : []));
      save(key, { recent, visited: Object.fromEntries(known) });
    };
    const isPassed = noted.current === tab.step;
    if (exists && !isPassed) {
      note(tab.place);
      noted.current = tab.step;
    }
    const late = peeked ?? (exists && isPassed ? tab.place : undefined);
    if (!late) return;
    // Whoever goes through a list with the keys did not open each record.
    const timer = setTimeout(() => note(late), 1000);
    return () => clearTimeout(timer);
  }, [key, exists, tab.id, tab.step, tab.place, peeked]);

  // Another window can add a block and open it while this one still has an
  // older list. Only a list requested after a place was saved can rule it out,
  // or the news that the block was removed.
  const held = useRef(before ?? []);
  useLayoutEffect(() => {
    if (list.checking) held.current = savedDevice(key).recent;
  }, [key, list.checking]);
  useLayoutEffect(() => {
    if (list.checking) return;
    const { recent } = savedDevice(key);
    const kept = recent.filter((other) => {
      const id = blockIn(other);
      return !(
        isMissing(other) ||
        (id && list.removed(id)) ||
        (held.current.includes(other) && gone(other))
      );
    });
    if (kept.length < recent.length) save(key, { recent: kept });
  });

  /** Gives the tab as it is then. */
  function show(to: Tabs, replace = false) {
    if (to !== layout) commit(to, replace);
    return activeTab(to);
  }
  /** `page` leads to the tab of a page that they had open last here. */
  function go(page: Place, separate = false) {
    const to = lastOf(tab, page);
    const added = separate && newTab(to);
    const next = added
      ? { tabs: [...layout.tabs, added], active: added.id }
      : visit(layout, { place: to, isOpened: true });
    // Also to the page of now, because the address can say something that is nowhere.
    commit(next);
    return activeTab(next);
  }
  /** Open a record beside a page, or show it instead of the one that is beside it already. */
  function beside(to: Place, over = tab.place) {
    if (over === tab.place && tab.peek) return show(swap(layout, { peek: to }), true);
    return show(visit(layout, { place: over, peek: to }));
  }
  function step(direction: "back" | "forward") {
    if (tab[direction].length) commit(updateTab(layout, move(tab, direction, 1)));
  }
  function close(id: string) {
    if (layout.tabs.length === 1) return;
    const index = layout.tabs.findIndex((item) => item.id === id);
    const tabs = layout.tabs.filter((item) => item.id !== id);
    const active = tab.id === id ? tabs[Math.min(index, tabs.length - 1)]!.id : tab.id;
    commit({ tabs, active });
  }
  return {
    ...layout,
    ...device,
    /** Under which this browser keeps all of this. */
    key,
    tab,
    /** Nothing is at this address. That is the answer too for what somebody may not see. */
    unavailable: (linked !== null && !place) || isMissing(tab.place),
    /** What the records are called that have a tab or are recent. One that is gone has no name. */
    names,
    go,
    beside,
    /** Go on to another page as the same stop, so that the way back leaves out this one. */
    pass: (to: Place) => show(swap(layout, { place: to }), true),
    /** The page stays, without the record beside it. `isGone` if the record went, and not they. */
    closePeek: (isGone = false) => void show(closePeek(layout), isGone),
    step,
    /** Back to where they opened this page, or to this one if it was opened by its address. */
    leave: (home: Place) => (tab.isOpened && tab.back.length ? step("back") : void go(home)),
    close,
    activate: (active: string) => commit({ ...layout, active }),
    /** Without a width the look decides again. */
    resize: (width?: number) => {
      // 240 stands for a width nobody chose, see `readDevice`.
      save(key, { width: width === 240 ? 241 : width });
    },
    /** The same for a record beside a page. */
    resizeBeside: (besideWidth?: number) => save(key, { besideWidth }),
    /** Keep what they changed of the table of this kind. */
    arrange: (kind: string, change: TableLayout) => {
      const { tables } = savedDevice(key);
      save(key, { tables: { ...tables, [kind]: { ...tables[kind], ...change } } });
    },
    showFolders: (ids: string[], open: boolean) => {
      const others = savedDevice(key).folders.filter((id) => !ids.includes(id));
      save(key, { folders: open ? [...others, ...ids] : others });
    },
    note: (known: Pick<Device, "start" | "role">) => save(key, known),
  };
}
export type Navigation = ReturnType<typeof useNavigation>;

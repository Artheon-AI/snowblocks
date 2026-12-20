// PROTOTYPE ONLY. Where the person is, what the workspace contains, and the moves every shell
// shares. Shells call these and never write to the store themselves.
import { useMemo, useSyncExternalStore } from "react";

import {
  ACTIVITY,
  blocksFor,
  findRecord,
  INBOX,
  INSTANCES,
  PINNED,
  RESUME,
  SIMULATED_ARRIVAL,
  WORKSPACES,
  type ActivityItem,
  type Block,
  type InboxItem,
  type Instance,
  type RecordItem,
  type ResumeItem,
  type Workspace,
} from "./data";
import { store, useProto, viewKey, type OpenIn, type ProtoState, type Tab } from "./state";
import { getTweak } from "./tweaks";
import { useTweak } from "./tweaks";

// ---------------------------------------------------------------- places

export type Place =
  | { kind: "home" }
  | { kind: "start" }
  | { kind: "inbox"; item?: string }
  | { kind: "block"; block: string; section?: string; record?: string };

/**
 * `at` grammar:
 *   home
 *   start            the "Get started" page of first-run onboarding
 *   inbox            inbox/<itemId>
 *   b/<block>        b/<block>/<section>        b/<block>/<section>/<type:id>  (record as a page)
 */
export function parseAt(at: string): Place {
  const [head, a, b, c] = at.split("/");
  if (head === "inbox") return a ? { kind: "inbox", item: a } : { kind: "inbox" };
  if (head === "start") return { kind: "start" };
  if (head === "b" && a) {
    return {
      kind: "block",
      block: a,
      ...(b ? { section: b } : {}),
      ...(c ? { record: c } : {}),
    };
  }
  return { kind: "home" };
}

export function usePlace(): Place {
  const at = useProto((s) => s.at);
  return useMemo(() => parseAt(at), [at]);
}

// ---------------------------------------------------------------- workspace and blocks

export function workspaceOf(id: string): Workspace {
  return WORKSPACES.find((workspace) => workspace.id === id) ?? (WORKSPACES[0] as Workspace);
}

export function instanceOf(id: string): Instance {
  return INSTANCES.find((instance) => instance.id === id) ?? (INSTANCES[0] as Instance);
}

export function useWorkspace(): { workspace: Workspace; instance: Instance } {
  const ws = useProto((s) => s.ws);
  return useMemo(() => {
    const workspace = workspaceOf(ws);
    return { workspace, instance: instanceOf(workspace.instance) };
  }, [ws]);
}

function currentBlocks(s: ProtoState): Block[] {
  return blocksFor(s.ws, s.tweaks.scenario ?? "mix", s.addedBlocks[s.ws]);
}

/** Blocks of the current workspace under the current scenario, in navigation order. */
export function useBlocks(): Block[] {
  const ws = useProto((s) => s.ws);
  const scenario = useTweak("scenario");
  const added = useProto((s) => s.addedBlocks[s.ws]);
  return useMemo(() => blocksFor(ws, scenario, added), [ws, scenario, added]);
}

/** Blocks by navigation group, keeping first-seen order. */
export function groupBlocks(blocks: Block[]): { group: string; blocks: Block[] }[] {
  const groups: { group: string; blocks: Block[] }[] = [];
  for (const block of blocks) {
    const existing = groups.find((entry) => entry.group === block.group);
    if (existing) existing.blocks.push(block);
    else groups.push({ group: block.group, blocks: [block] });
  }
  return groups;
}

/** Title and context of a place, for tabs, breadcrumbs and the palette. */
export function describeAt(
  ws: string,
  at: string,
  blocks: Block[],
): { title: string; context: string; block?: Block } {
  const place = parseAt(at);
  if (place.kind === "home") return { title: "Home", context: workspaceOf(ws).name };
  if (place.kind === "inbox") return { title: "Inbox", context: workspaceOf(ws).name };
  if (place.kind === "start") return { title: "Get started", context: workspaceOf(ws).name };
  const block = blocks.find((entry) => entry.id === place.block);
  if (!block) return { title: place.block, context: workspaceOf(ws).name };
  const section = block.sections.find((entry) => entry.id === place.section);
  if (place.record) {
    const record = findRecord(ws, place.record);
    return {
      title: record?.title ?? place.record,
      context: `${block.name}${section ? `, ${section.name}` : ""}`,
      block,
    };
  }
  return section
    ? { title: section.name, context: block.name, block }
    : { title: block.name, context: workspaceOf(ws).name, block };
}

// ---------------------------------------------------------------- tabs

function tabKey(at: string): string {
  const place = parseAt(at);
  return place.kind === "block" ? `b/${place.block}` : place.kind;
}

let tabCounter = 0;
const newTabId = () => `t${String(++tabCounter)}`;

function seedTabs(s: ProtoState): { tabs: Tab[]; active: string } {
  const existing = s.tabs[s.ws];
  if (existing && existing.length > 0) {
    return { tabs: existing, active: s.activeTab[s.ws] ?? (existing[0] as Tab).id };
  }
  const blocks = currentBlocks(s);
  const starts = ["home", ...blocks.slice(0, 2).map((block) => defaultAt(s, block))];
  const ats = starts.some((at) => tabKey(at) === tabKey(s.at)) ? starts : [...starts, s.at];
  // Seeded ids are positional so they stay the same until the first real change is stored.
  const tabs = ats.map((at, index) => ({
    id: `seed${String(index)}`,
    at: tabKey(at) === tabKey(s.at) ? s.at : at,
  }));
  const active = tabs.find((tab) => tab.at === s.at) ?? (tabs[0] as Tab);
  return { tabs, active: active.id };
}

/** Workspace-wide tabs for the current workspace. */
export function useTabs(): { tabs: Tab[]; active: string } {
  // Read as text so the list is the same object until its content changes.
  const json = useProto((s) => JSON.stringify(seedTabs(s)));
  return useMemo(() => JSON.parse(json) as { tabs: Tab[]; active: string }, [json]);
}

function withTabs(s: ProtoState, at: string, newTab: boolean): Partial<ProtoState> {
  const seeded = seedTabs(s);
  let tabs = seeded.tabs;
  let active = seeded.active;
  if (newTab) {
    const tab = { id: newTabId(), at };
    tabs = [...tabs, tab];
    active = tab.id;
  } else {
    tabs = tabs.map((tab) => (tab.id === active ? { ...tab, at } : tab));
  }
  return { tabs: { ...s.tabs, [s.ws]: tabs }, activeTab: { ...s.activeTab, [s.ws]: active } };
}

export function activateTab(id: string): void {
  store.set((s) => {
    const { tabs } = seedTabs(s);
    const tab = tabs.find((entry) => entry.id === id);
    if (!tab) return {};
    return {
      tabs: { ...s.tabs, [s.ws]: tabs },
      activeTab: { ...s.activeTab, [s.ws]: id },
      at: tab.at,
      peek: null,
      peekBack: [],
      peekAhead: [],
      settings: null,
    };
  });
}

export function closeTab(id: string): void {
  store.set((s) => {
    const seeded = seedTabs(s);
    if (seeded.tabs.length <= 1) return {};
    const index = seeded.tabs.findIndex((tab) => tab.id === id);
    const tabs = seeded.tabs.filter((tab) => tab.id !== id);
    const next = seeded.active === id ? (tabs[Math.max(0, index - 1)] as Tab) : null;
    return {
      tabs: { ...s.tabs, [s.ws]: tabs },
      ...(next
        ? { activeTab: { ...s.activeTab, [s.ws]: next.id }, at: next.at, peek: null }
        : { activeTab: { ...s.activeTab, [s.ws]: seeded.active } }),
    };
  });
}

/** Open a place in a new tab (a new tab at Home when no place is given). */
export function openTab(at = "home"): void {
  go(at, { newTab: true });
}

// ---------------------------------------------------------------- moves

function defaultAt(s: ProtoState, block: Block): string {
  const remembered = s.lastSection[`${s.ws}:${block.id}`];
  const section = remembered ?? block.sections[0]?.id;
  return section ? `b/${block.id}/${section}` : `b/${block.id}`;
}

type GoOptions = { newTab?: boolean; peek?: string | null };

/** Go to a place in the current workspace. */
export function go(at: string, options: GoOptions = {}): void {
  store.set((s) => {
    const place = parseAt(at);
    const lastSection =
      place.kind === "block" && place.section
        ? { ...s.lastSection, [`${s.ws}:${place.block}`]: place.section }
        : s.lastSection;
    return {
      at,
      peek: options.peek ?? null,
      peekMode: "peek",
      peekBack: [],
      peekAhead: [],
      settings: null,
      overlay: null,
      lastSection,
      lastAt: { ...s.lastAt, [s.ws]: at },
      ...withTabs(s, at, options.newTab ?? false),
    };
  });
}

/** Hand an external block to the browser (or its phone app). */
export function handOff(block: Block): void {
  store.set((s) => ({ handoff: { block: block.id, n: (s.handoff?.n ?? 0) + 1 }, overlay: null }));
}

/**
 * Open a block where the person last was in it. An external block is selected like any other and
 * shows its Open button, unless the person has set external blocks to open at once.
 */
export function openBlock(block: Block, options: GoOptions = {}): void {
  if (block.kind === "external") {
    if (store.get().externalDirect) handOff(block);
    else go(`b/${block.id}`, options);
    return;
  }
  go(defaultAt(store.get(), block), options);
}

/** The default belongs to the source view. Switching one peek leaves it alone. */
export function useViewDefault(): OpenIn {
  return useProto((s) => s.viewDefaults[viewKey(s)] ?? "peek");
}

export function setViewDefault(mode: OpenIn): void {
  store.set((s) => ({ viewDefaults: { ...s.viewDefaults, [viewKey(s)]: mode } }));
}

export function switchPeek(mode: OpenIn | "tab"): void {
  const { ws, peek } = store.get();
  const record = peek && findRecord(ws, peek);
  if (!record) return;
  if (mode === "page" || mode === "tab") go(recordAt(record), { newTab: mode === "tab" });
  else store.set({ peekMode: mode });
}

function recordAt(record: RecordItem): string {
  const base = record.section ? `b/${record.block}/${record.section}` : `b/${record.block}`;
  return `${base}/${record.ref}`;
}

/**
 * Open a record the way the person has chosen: side peek, centre peek or full page.
 * A link followed from an open record stays in the same form: a peek shows the linked record
 * and remembers where it came from, a page goes to the linked record's page.
 * `force: "page"` is for explicit "Open as a page" and "Open in CRM" buttons.
 * `reveal` is for search: a peek opens over the record's own list, not over wherever you were.
 */
export function openRecord(
  ref: string,
  options: { force?: "page" | "peek"; reveal?: boolean } = {},
): void {
  const s = store.get();
  const record = findRecord(s.ws, ref);
  if (!record) return;
  const block = currentBlocks(s).find((entry) => entry.id === record.block);
  // Records that only exist in an external app, or in a block this workspace lacks, can only peek.
  const peekOnly = !block || block.kind === "external";
  const mode = options.force ?? (s.peek ? s.peekMode : (s.viewDefaults[viewKey(s)] ?? "peek"));
  const asPage = !peekOnly && mode === "page";
  if (asPage) {
    go(recordAt(record));
    return;
  }
  if (options.reveal && !peekOnly) {
    go(record.section ? `b/${record.block}/${record.section}` : `b/${record.block}`, { peek: ref });
    return;
  }
  if (s.peek === ref) return;
  store.set({
    peek: ref,
    peekMode: mode === "modal" ? "modal" : "peek",
    peekBack: s.peek ? [...s.peekBack, s.peek] : [],
    peekAhead: [],
  });
}

export function closePeek(): void {
  store.set({ peek: null, peekBack: [], peekAhead: [] });
}

/** Step through the records seen in the open peek. */
export function peekStep(step: -1 | 1): void {
  store.set((s) => {
    if (!s.peek) return {};
    if (step === -1) {
      const previous = s.peekBack.at(-1);
      if (!previous) return {};
      return {
        peek: previous,
        peekBack: s.peekBack.slice(0, -1),
        peekAhead: [s.peek, ...s.peekAhead],
      };
    }
    const next = s.peekAhead[0];
    if (!next) return {};
    return { peek: next, peekBack: [...s.peekBack, s.peek], peekAhead: s.peekAhead.slice(1) };
  });
}

/** Back and Forward through this tab's history, as a browser does it. */
export function historyStep(step: -1 | 1): void {
  store.step(step);
}

export function useHistory(): { canBack: boolean; canForward: boolean } {
  const index = useProto((s) => s.histIndex);
  const length = useProto((s) => s.histLength);
  return { canBack: index > 0, canForward: index < length - 1 };
}

/** Switch workspace and resume where the person left off there. */
export function switchWorkspace(id: string): void {
  const s = store.get();
  if (id === s.ws) {
    store.set({ overlay: null });
    return;
  }
  const target = workspaceOf(id);
  if (instanceOf(target.instance).status === "signed-out") {
    store.set({ overlay: `sign-in:${target.instance}` });
    return;
  }
  const at = s.lastAt[id] ?? "home";
  store.set({
    ws: id,
    at,
    peek: null,
    peekBack: [],
    peekAhead: [],
    settings: null,
    overlay: null,
    lastAt: { ...s.lastAt, [s.ws]: s.at },
  });
  store.set((next) => withTabs(next, at, false));
}

/** Open settings at "scope/page", for example "workspace/members". */
export function openSettings(path = "you/profile"): void {
  store.set({ settings: path, overlay: null });
}

export function closeSettings(): void {
  store.set({ settings: null });
}

/** Settings open in a window over the app. A phone has no room for one, so there they are a page. */
export function useSettingsForm(): "closed" | "window" | "page" {
  const open = useProto((s) => s.settings !== null);
  const phone = useDevice() === "phone";
  if (!open) return "closed";
  return phone ? "page" : "window";
}

export function setExternalDirect(on: boolean): void {
  store.set({ externalDirect: on });
}

/**
 * Discord's ⌘⌥↑/↓ (the next block in the rail) and ⌥↑/↓ (the next page in the block).
 * Blocks follow the workspace's own order here, not the person's arrangement of the rail.
 */
export function stepBlock(by: -1 | 1): void {
  const s = store.get();
  const blocks = currentBlocks(s).filter((block) => block.kind !== "external");
  if (blocks.length === 0) return;
  const place = parseAt(s.at);
  const index = place.kind === "block" ? blocks.findIndex((b) => b.id === place.block) : -1;
  const next =
    index === -1
      ? blocks[by === 1 ? 0 : blocks.length - 1]
      : blocks[(index + by + blocks.length) % blocks.length];
  if (next) openBlock(next);
}

export function stepPage(by: -1 | 1): void {
  const s = store.get();
  const place = parseAt(s.at);
  if (place.kind !== "block") return;
  const block = currentBlocks(s).find((entry) => entry.id === place.block);
  if (!block || block.sections.length === 0) return;
  const index = Math.max(
    0,
    block.sections.findIndex((section) => section.id === place.section),
  );
  const next = block.sections[(index + by + block.sections.length) % block.sections.length];
  if (next) go(`b/${block.id}/${next.id}`);
}

/** "palette" | "catalogue" | "setup" | "invite" | "new-workspace" | "sign-in:<instance>" */
let searchSeed = "";

/** Home's search field on screen, when search is to open over it ("search-from-home"). */
export type SearchOrigin = {
  top: number;
  left: number;
  width: number;
  height: number;
  pill: boolean;
};
let searchOrigin: SearchOrigin | null = null;

function homeField(): SearchOrigin | null {
  if (getTweak("search-from-home") !== "unfold") return null;
  const field = document.querySelector<HTMLElement>("[data-home-search]");
  if (!field || window.innerWidth < 640) return null;
  const rect = field.getBoundingClientRect();
  if (rect.top < 0 || rect.bottom > window.innerHeight) return null;
  return {
    top: rect.top,
    left: rect.left,
    width: rect.width,
    height: rect.height,
    pill: field.dataset.homeSearch === "pill",
  };
}

/** `seed` is what the palette's field starts with. */
export function openOverlay(name: string, seed = ""): void {
  searchSeed = seed;
  searchOrigin = name === "palette" ? homeField() : null;
  store.set({ overlay: name });
}

/** Where the open search window grew from, or null when it opened as the usual window. */
export function getSearchOrigin(): SearchOrigin | null {
  return searchOrigin;
}

/** Open ⌘K's window. `query` carries across what was typed elsewhere, as in Home's field. */
export function openSearch(query = ""): void {
  openOverlay("palette", query);
}

export function takeSearchSeed(): string {
  return searchSeed;
}

export function closeOverlay(): void {
  store.set({ overlay: null });
}

export function addBlock(id: string): void {
  store.set((s) => {
    const added = s.addedBlocks[s.ws] ?? [];
    return added.includes(id) ? {} : { addedBlocks: { ...s.addedBlocks, [s.ws]: [...added, id] } };
  });
}

// ---------------------------------------------------------------- inbox, activity, resume

export type InboxView = InboxItem & { resolved?: string };

export function useInbox(): {
  items: InboxView[];
  needsYou: InboxView[];
  rest: InboxView[];
  unread: number;
} {
  const ws = useProto((s) => s.ws);
  const read = useProto((s) => s.inboxRead);
  const resolved = useProto((s) => s.inboxResolved);
  const arrivals = useProto((s) => s.simulatedArrivals);
  const blocks = useBlocks();
  return useMemo(() => {
    const installed = new Set([...blocks.map((block) => block.id), "shell"]);
    const source = [...(arrivals > 0 ? [SIMULATED_ARRIVAL] : []), ...INBOX];
    const items: InboxView[] = source
      .filter((item) => item.ws === ws && installed.has(item.block))
      .map((item) => ({
        ...item,
        unread: item.unread && !read.includes(item.id),
        ...(resolved[item.id] ? { resolved: resolved[item.id] as string } : {}),
      }));
    const needsYou = items.filter((item) => item.needsYou && !item.resolved);
    const rest = items.filter((item) => !item.needsYou || item.resolved);
    return { items, needsYou, rest, unread: items.filter((item) => item.unread).length };
  }, [ws, read, resolved, arrivals, blocks]);
}

export function markRead(id: string): void {
  store.set((s) => (s.inboxRead.includes(id) ? {} : { inboxRead: [...s.inboxRead, id] }));
}

/** Answer a "needs you" item. `how` is shown afterwards, for example "Approved by you". */
export function resolveInbox(id: string, how: string): void {
  store.set((s) => ({
    inboxResolved: { ...s.inboxResolved, [id]: how },
    inboxRead: s.inboxRead.includes(id) ? s.inboxRead : [...s.inboxRead, id],
  }));
}

function useInstalled<T extends { ws: string }>(source: T[], blockOf: (item: T) => string): T[] {
  const ws = useProto((s) => s.ws);
  const blocks = useBlocks();
  return useMemo(() => {
    const installed = new Set(blocks.map((block) => block.id));
    return source.filter((item) => item.ws === ws && installed.has(blockOf(item)));
  }, [source, blockOf, ws, blocks]);
}

const activityBlock = (item: ActivityItem) => item.block;
const resumeBlock = (item: ResumeItem) => {
  const place = parseAt(item.at);
  return place.kind === "block" ? place.block : "";
};

export function useActivity(): ActivityItem[] {
  return useInstalled(ACTIVITY, activityBlock);
}

/** Interrupted work in the current workspace, newest first. */
export function useResume(): ResumeItem[] {
  return useInstalled(RESUME, resumeBlock);
}

export function usePinned(): { at: string; peek?: string; label: string; block: string }[] {
  const ws = useProto((s) => s.ws);
  const blocks = useBlocks();
  return useMemo(
    () => (PINNED[ws] ?? []).filter((pin) => blocks.some((block) => block.id === pin.block)),
    [ws, blocks],
  );
}

/** Has the person's agent changed this record in this session (simulation)? */
export function useAgentTouched(ref: string): boolean {
  return useProto((s) => s.agentTouched.includes(ref));
}

export function simulateAgentEdit(ref: string): void {
  store.set((s) =>
    s.agentTouched.includes(ref) ? {} : { agentTouched: [...s.agentTouched, ref] },
  );
}

export function simulateArrival(): void {
  store.set((s) => ({ simulatedArrivals: s.simulatedArrivals + 1 }));
}

type Device = "desktop" | "tablet" | "phone";

// The width the app really has. A narrow window gets the phone form even when the device tweak
// says desktop, and the tablet form in between, so shrinking a window never clips a page.
const fitFor = (width: number): Device =>
  width < 700 ? "phone" : width < 900 ? "tablet" : "desktop";
let fit: Device = fitFor(window.innerWidth);
const fitListeners = new Set<() => void>();
const subscribeFit = (listener: () => void) => {
  fitListeners.add(listener);
  return () => fitListeners.delete(listener);
};

/** Called by the app's outermost element so `useDevice` follows the room it has. */
export function observeSurface(element: HTMLElement): () => void {
  const measure = () => {
    const next = fitFor(element.clientWidth);
    if (next === fit) return;
    fit = next;
    for (const listener of fitListeners) listener();
  };
  measure();
  const observer = new ResizeObserver(measure);
  observer.observe(element);
  return () => observer.disconnect();
}

/** "desktop" | "tablet" | "phone". Shells draw their phone form when this is "phone". */
export function useDevice(): Device {
  const device = useTweak("device");
  const room = useSyncExternalStore(subscribeFit, () => fit);
  if (device === "phone") return "phone";
  if (device === "tablet") return room === "phone" ? "phone" : "tablet";
  return room;
}

export function useOnline(): boolean {
  return useTweak("conn") !== "lost";
}

// PROTOTYPE ONLY. Where the person is, what the workspace contains, and the moves every shell
// shares. Shells call these and never write to the store themselves.
import { Blocks } from "lucide-react";
import { useMemo, useSyncExternalStore } from "react";

import { appOf, type App } from "./apps";
import { agentEdit } from "./blocks/crm/agent";
import { useCrmInbox } from "./blocks/crm/connect/inbox";
import { useCrmVersion } from "./blocks/crm/model";
import {
  blocksFor,
  CUSTOM_BLOCKS,
  findRecord,
  hostIn,
  INBOX,
  INSTANCES,
  NATIVE_BLOCKS,
  SIMULATED_ARRIVAL,
  WORKSPACES,
  type Block,
  type InboxItem,
  type Instance,
  type RecordItem,
  type Role,
  type Workspace,
} from "./data";
import { glyphIcon } from "./shared/glyphs";
import {
  LOGO,
  store,
  useProto,
  viewKey,
  type AddedBlock,
  type BlockDetails,
  type OpenIn,
  type ProtoState,
  type Tab,
} from "./state";
import { useTweak } from "./tweaks";

// ---------------------------------------------------------------- places

export type Place =
  | { kind: "home" }
  | { kind: "start" }
  | { kind: "help"; page: HelpPage }
  | { kind: "inbox"; item?: string }
  | { kind: "block"; block: string; section?: string; record?: string };

export type HelpPage = "around" | "shortcuts" | "new";
/** The pages of Help, in the order of its list. */
export const HELP_PAGES: { id: HelpPage; at: string; title: string }[] = [
  { id: "around", at: "help", title: "Getting around" },
  { id: "shortcuts", at: "help/shortcuts", title: "Keyboard shortcuts" },
  { id: "new", at: "help/new", title: "What’s new" },
];

/**
 * `at` grammar:
 *   home
 *   start            the "Get started" page of first-run onboarding
 *   help             help/shortcuts  help/new
 *   inbox            inbox/<itemId>
 *   b/<block>        b/<block>/<section>        b/<block>/<section>/<type:id>  (record as a page)
 */
export function parseAt(at: string): Place {
  const [head, a, b, c] = at.split("/");
  if (head === "inbox") return a ? { kind: "inbox", item: a } : { kind: "inbox" };
  if (head === "start") return { kind: "start" };
  if (head === "help") {
    return { kind: "help", page: HELP_PAGES.find((page) => page.at === at)?.id ?? "around" };
  }
  if (head === "b" && a) {
    return {
      kind: "block",
      block: a,
      // Contacts were called People once, and old links say so.
      ...(b ? { section: a === "crm" && b === "people" ? "contacts" : b } : {}),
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

// ---------------------------------------------------------------- your role

/** Your role in a workspace. The "You are" tweak only takes something away from an Owner. */
export function roleIn(s: Pick<ProtoState, "tweaks">, workspace: Workspace): Role {
  const as = s.tweaks.role;
  const picked = as === "admin" ? "Admin" : as === "editor" ? "Editor" : "Viewer";
  return as === undefined || as === "owner" || as === "handed" || workspace.role !== "Owner"
    ? workspace.role
    : picked;
}
export const useRole = (): Role => useProto((s) => roleIn(s, workspaceOf(s.ws)));

/** A Viewer reads all of it and changes nothing but how it is shown to them. */
export const looksOnly = (): boolean =>
  roleIn(store.get(), workspaceOf(store.get().ws)) === "Viewer";

/** The Owner and Admins manage the workspace's blocks, its team and its name. */
export const manages = (role: Role): boolean => role === "Owner" || role === "Admin";
export const useManages = (): boolean => manages(useRole());

/** The instance administrator, who is the Owner here. Being an Admin of a workspace is not it. */
export const useAdministrator = (): boolean => useRole() === "Owner";

// ---------------------------------------------------------------- blocks

/** The whole address an external block opens. */
export const addressOf = (block: Block): string => block.external?.url ?? "";

export const detailsOf = (block: Block): BlockDetails => ({
  name: block.name,
  address: addressOf(block),
  hue: block.hue,
  glyph: block.glyph === undefined && block.app ? LOGO : (block.glyph ?? null),
});

function dressed(block: Block, details: BlockDetails): Block {
  const { name, address, hue, glyph } = details;
  const { icon: _icon, glyph: _glyph, ...rest } = block;
  const icon = glyphIcon(glyph);
  return {
    ...rest,
    name,
    hue,
    ...(glyph === LOGO ? {} : { glyph }),
    ...(icon ? { icon } : {}),
    ...(block.external ? { external: { host: hostIn(address), url: address } } : {}),
  };
}

type BlockSource = Pick<
  ProtoState,
  "ws" | "tweaks" | "addedBlocks" | "blockEdits" | "removedBlocks"
>;
type RailSource = Pick<ProtoState, "ws" | "tweaks" | "offRail">;

// The "Your rail" state starts with a block taken off, or with one of your own. Whatever happens
// to the rail after that is stored like anything else.
const showsRail = (s: Pick<ProtoState, "ws" | "tweaks">, what: "off" | "own") =>
  s.ws === "labs" &&
  s.tweaks.scenario !== "first" &&
  (s.tweaks.rail === what || s.tweaks.rail === "both");
/** A personal block has an id of its own, so it can stand beside the workspace's for one app. */
const personalId = (app: string) => `my-${app}`;
/** One app can be there several times, each with its own name and address. */
function freeId(blocks: Block[], id: string): string {
  let free = id;
  for (let n = 2; blocks.some((block) => block.id === free); n += 1) free = `${id}-${String(n)}`;
  return free;
}
const NONE: never[] = [];
const OFF: string[] = ["content"];
const OWN: AddedBlock[] = [{ id: personalId("gmail"), app: "gmail", personal: true }];
/** Gmail for yourself, and then an Admin added it for everyone. */
const TWICE: AddedBlock[] = [...OWN, { id: "gmail", app: "gmail" }];
const addedIn = (s: Pick<ProtoState, "ws" | "tweaks" | "addedBlocks">): AddedBlock[] =>
  s.addedBlocks[s.ws] ??
  (showsRail(s, "own") ? OWN : s.ws === "labs" && s.tweaks.rail === "twice" ? TWICE : NONE);
const offIn = (s: RailSource): string[] => s.offRail[s.ws] ?? (showsRail(s, "off") ? OFF : NONE);

/** For the panel: the rail as one of its states has it, without what was done to it since. */
export function showRail(state: string): void {
  store.set((s) => {
    const { [s.ws]: _off, ...offRail } = s.offRail;
    const { [s.ws]: _added, ...addedBlocks } = s.addedBlocks;
    const { [s.ws]: _removed, ...removedBlocks } = s.removedBlocks;
    const { rail: _rail, ...tweaks } = s.tweaks;
    return {
      offRail,
      addedBlocks,
      removedBlocks,
      tweaks: state === "plain" ? tweaks : { ...tweaks, rail: state },
    };
  });
}

/** A custom block that was added from its repository is called what that is called. */
export function nameIn(repository: string): string {
  const words = (repository.split("/").at(-1) ?? "").replaceAll(/[-_]+/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function fromRepository(id: string, repository: string): Block {
  return {
    id,
    name: nameIn(repository),
    kind: "custom",
    icon: Blocks,
    hue: 0,
    about: `Installed from ${repository}.`,
    sections: [],
    author: `Installed from ${repository}`,
  };
}

function made({ id, app: appId, details, personal, repository }: AddedBlock): Block | undefined {
  const app = appOf(appId);
  const known = NATIVE_BLOCKS[id] ?? CUSTOM_BLOCKS[id];
  if (known) return known;
  if (repository) return fromRepository(id, repository);
  const address = details?.address ?? app?.url;
  if (address === undefined) return undefined;
  const block: Block = {
    id,
    name: app?.name ?? details?.name ?? "",
    kind: "external",
    hue: 0,
    ...(app ? { app: app.id } : {}),
    ...(personal ? { personal } : {}),
    about: app ? `${app.about}.` : "",
    sections: [],
    external: { host: hostIn(address), url: address },
  };
  return details ? dressed(block, details) : block;
}

/**
 * Every block this member has: those of the workspace, then their own. Its scenario decides what
 * is there, and what was added, changed and removed here comes on top.
 */
export function blocksOf(s: BlockSource): Block[] {
  const base = blocksFor(s.ws, s.tweaks.scenario ?? "mix");
  const gone = s.removedBlocks[s.ws] ?? [];
  const added = addedIn(s)
    .filter(({ id }) => gone.includes(id) || !base.some((block) => block.id === id))
    .flatMap((entry) => made(entry) ?? []);
  return [...base.filter((block) => !gone.includes(block.id)), ...added].map((block) => {
    const edit = s.blockEdits[`${s.ws}:${block.id}`];
    return edit ? dressed(block, edit) : block;
  });
}

/** Everything this member can open here, on their rail or not, in navigation order. */
export function useBlocks(): Block[] {
  const ws = useProto((s) => s.ws);
  const tweaks = useProto((s) => s.tweaks);
  const addedBlocks = useProto((s) => s.addedBlocks);
  const blockEdits = useProto((s) => s.blockEdits);
  const removedBlocks = useProto((s) => s.removedBlocks);
  // The CRM's pages carry its lists and counts.
  const crm = useCrmVersion();
  return useMemo(
    () => blocksOf({ ws, tweaks, addedBlocks, blockEdits, removedBlocks }),
    // oxlint-disable-next-line react/exhaustive-deps
    [ws, tweaks, addedBlocks, blockEdits, removedBlocks, crm],
  );
}

/** Records of other blocks by their refs, without those of a block that this workspace leaves out. */
export function useLinked(refs: (string | undefined)[]): RecordItem[] {
  const ws = useProto((s) => s.ws);
  const blocks = useBlocks();
  return refs.flatMap((ref) => {
    const record = ref && findRecord(ws, ref);
    return record && blocks.some((block) => block.id === record.block) ? [record] : [];
  });
}

/** The same blocks, split into those on this member's rail and those they took off it. */
export function useRailBlocks(): { on: Block[]; off: Block[] } {
  const blocks = useBlocks();
  const gone = useProto(offIn);
  return useMemo(
    () => ({
      on: blocks.filter((block) => !gone.includes(block.id)),
      off: blocks.filter((block) => gone.includes(block.id)),
    }),
    [blocks, gone],
  );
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
  if (place.kind === "help") {
    const page = HELP_PAGES.find((entry) => entry.id === place.page);
    return { title: page?.title ?? "Help", context: "Help" };
  }
  const block = blocks.find((entry) => entry.id === place.block);
  if (!block) return { title: "Block unavailable", context: workspaceOf(ws).name };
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
  const blocks = blocksOf(s);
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
 * `newTab` is for a link clicked with `⌘`.
 * `reveal` is for search: a peek opens over the record's own list, not over wherever you were.
 */
export function openRecord(
  ref: string,
  options: { force?: "page" | "peek"; reveal?: boolean; newTab?: boolean } = {},
): void {
  const s = store.get();
  const record = findRecord(s.ws, ref);
  if (!record) return;
  const block = blocksOf(s).find((entry) => entry.id === record.block);
  // A record of a block this workspace lacks can only peek.
  const peekOnly = !block;
  const mode = options.force ?? (s.peek ? s.peekMode : (s.viewDefaults[viewKey(s)] ?? "peek"));
  const asPage = !peekOnly && (mode === "page" || options.newTab);
  if (asPage) {
    go(recordAt(record), { newTab: options.newTab ?? false });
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

/** Where Settings open: at the native block somebody is in, or at their account. */
function settingsHere(): string {
  const s = store.get();
  const place = parseAt(s.at);
  const block =
    place.kind === "block" ? blocksOf(s).find((entry) => entry.id === place.block) : undefined;
  return block?.kind === "native" ? `blocks/${block.id}` : "you/account";
}

/** Open settings at "scope/page", for example "workspace/blocks" or "blocks/crm". */
export function openSettings(path = settingsHere()): void {
  store.set({ settings: path, overlay: null });
}

export function closeSettings(): void {
  store.set({ settings: null });
}

export function setExternalDirect(on: boolean): void {
  store.set({ externalDirect: on });
}

/**
 * ⌘⌥↑/↓ (the next block in the rail) and ⌥↑/↓ (the next page in the block).
 * Blocks follow the workspace's own order here, not the person's arrangement of the rail.
 */
export function stepBlock(by: -1 | 1): void {
  const s = store.get();
  const off = offIn(s);
  const blocks = blocksOf(s).filter(
    (block) => block.kind !== "external" && !off.includes(block.id),
  );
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
  const block = blocksOf(s).find((entry) => entry.id === place.block);
  if (!block || block.sections.length === 0) return;
  const index = Math.max(
    0,
    block.sections.findIndex((section) => section.id === place.section),
  );
  const next = block.sections[(index + by + block.sections.length) % block.sections.length];
  if (next) go(`b/${block.id}/${next.id}`);
}

/**
 * What lies over the app: "palette", "add" (the plus), "choose-blocks" and "choose-apps" (the
 * windows of Get started), "edit-block:<id>", "remove-block:<id>",
 * "share-block:<id>", "setup", "end-setup", "invite", "new-workspace", "move-server",
 * "sign-in:<instance>", and the screens before the app as "entry/<screen>".
 *
 * What the plus shows comes after it: a tab as "add/native", "add/external" or "add/custom", a form
 * as "add/own", "add/app:<app>" or "add/repository", and "add:<search>" starts with something typed.
 * "choose-apps" has the first two forms as well.
 */
let searchSeed = "";

/** `seed` is what the palette's field starts with. */
export function openOverlay(name: string, seed = ""): void {
  searchSeed = seed;
  store.set({ overlay: name });
}

/** Open ⌘K's window. `query` carries across what was typed elsewhere. */
export function openSearch(query = ""): void {
  openOverlay("palette", query);
}

export function takeSearchSeed(): string {
  return searchSeed;
}

export function closeOverlay(): void {
  store.set({ overlay: null });
}

function add(entry: AddedBlock): string {
  store.set((s) => ({
    // What was removed and comes back is added like anything else, at the end.
    addedBlocks: {
      ...s.addedBlocks,
      [s.ws]: [...addedIn(s).filter(({ id }) => id !== entry.id), entry],
    },
    offRail: { ...s.offRail, [s.ws]: offIn(s).filter((id) => id !== entry.id) },
  }));
  return entry.id;
}

/** Give the workspace a block that is built for Snowblocks. */
export const addBlock = (id: string): string => add({ id });

/** What a known app is added as when nothing else is said. */
export const asItComes = (app: App, address = app.url ?? ""): BlockDetails => ({
  name: app.name,
  address,
  hue: 0,
  glyph: LOGO,
});

/**
 * Add a known app as an external block, for everyone or for this member alone. Whoever has it can
 * add it again, which makes another block with `details` of its own.
 */
export function addApp(app: App, personal: boolean, details = asItComes(app)): string {
  return add({
    id: freeId(blocksOf(store.get()), personal ? personalId(app.id) : app.id),
    app: app.id,
    details,
    ...(personal ? { personal } : {}),
  });
}

/** The part of a repository's link that names it, such as "github.com/acme/deal-room". */
export function repositoryIn(link: string): string | undefined {
  const url = URL.parse(link.trim());
  const path = url?.pathname.replace(/\/+$/, "").replace(/\.git$/, "") ?? "";
  return url?.protocol === "https:" && !url.username && /^\/[^/]+(\/[^/]+)+$/.test(path)
    ? `${url.host}${path}`
    : undefined;
}

/** Add a custom block that is not in the list. */
export function addRepository(repository: string): string {
  const name = repository.split("/").at(-1) ?? "block";
  return add({ id: freeId(blocksOf(store.get()), `repo-${name}`), repository });
}

/** Add any other app by its address. */
export function addOwnApp(details: BlockDetails, personal: boolean): string {
  const id = `own-${crypto.randomUUID().slice(0, 8)}`;
  return add({ id, details, ...(personal ? { personal } : {}) });
}

export function editBlock(id: string, details: BlockDetails): void {
  store.set((s) => ({ blockEdits: { ...s.blockEdits, [`${s.ws}:${id}`]: details } }));
}

/** Whether everyone has the same app at the same address. Then there is nothing to share. */
export const everyoneHas = (block: Block, blocks: Block[]): boolean =>
  block.app !== undefined &&
  blocks.some(
    (entry) => entry.app === block.app && !entry.personal && addressOf(entry) === addressOf(block),
  );

/** Give a personal block to the whole workspace. There is no way back. */
export function shareBlock(id: string): void {
  store.set((s) => ({
    addedBlocks: {
      ...s.addedBlocks,
      [s.ws]: addedIn(s).map(({ personal, ...entry }) =>
        personal && entry.id !== id ? { ...entry, personal } : entry,
      ),
    },
  }));
}

/** Take a block away: for everyone, or a personal one for its member. */
export function removeBlock(id: string): void {
  if (id === "crm") return;
  store.set((s) => {
    const { [`${s.ws}:${id}`]: _edit, ...blockEdits } = s.blockEdits;
    return {
      addedBlocks: { ...s.addedBlocks, [s.ws]: addedIn(s).filter((entry) => entry.id !== id) },
      removedBlocks: { ...s.removedBlocks, [s.ws]: [...(s.removedBlocks[s.ws] ?? []), id] },
      offRail: { ...s.offRail, [s.ws]: offIn(s).filter((entry) => entry !== id) },
      blockEdits,
    };
  });
}

/** Whoever is on the page of a block that was just removed goes Home. */
export function leaveBlock(id: string): void {
  const place = parseAt(store.get().at);
  if (place.kind === "block" && place.block === id) go("home");
  else closeOverlay();
}

/** Take a workspace block off this member's own rail. It stays off until they put it back. */
export function takeOffRail(id: string): void {
  if (id === "crm") return;
  store.set((s) => ({ offRail: { ...s.offRail, [s.ws]: [...offIn(s), id] } }));
}

/** Put back every workspace block this member took off. */
export function restoreRail(): void {
  store.set((s) => ({ offRail: { ...s.offRail, [s.ws]: [] } }));
}

export function putOnRail(id: string): void {
  store.set((s) => ({
    offRail: { ...s.offRail, [s.ws]: offIn(s).filter((entry) => entry !== id) },
  }));
}

// ---------------------------------------------------------------- inbox, activity, resume

export type InboxView = InboxItem & { resolved?: string };

/** The CRM's own among the others, by the time they came. */
const withCrm = (own: InboxItem[]): InboxItem[] => {
  const all = [...own.filter((item) => item.needsYou), ...INBOX];
  for (const item of own) {
    if (item.needsYou) continue;
    const next = all.findIndex(
      (one) => one.ws === item.ws && !one.needsYou && (one.day !== "Today" || one.when < item.when),
    );
    all.splice(next === -1 ? all.length : next, 0, item);
  }
  return all;
};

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
  const fromCrm = useCrmInbox();
  const blocks = useBlocks();
  return useMemo(() => {
    const installed = new Set([...blocks.map((block) => block.id), "shell"]);
    const source = [...(arrivals > 0 ? [SIMULATED_ARRIVAL] : []), ...withCrm(fromCrm)];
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
  }, [ws, read, resolved, arrivals, blocks, fromCrm]);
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
/** An answer taken back: the question stands again. */
export function reopenInbox(id: string): void {
  store.set((s) => {
    const { [id]: _answer, ...inboxResolved } = s.inboxResolved;
    return { inboxResolved };
  });
}

/** Has the person's agent changed this record in this session (simulation)? */
export function useAgentTouched(ref: string): boolean {
  return useProto((s) => s.agentTouched.includes(ref));
}

export function simulateAgentEdit(ref: string): void {
  // The CRM keeps its records itself, so there the change is a real one.
  if (/^(company|person|deal):/.test(ref)) return agentEdit(ref);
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
  width < 640 ? "phone" : width < 900 ? "tablet" : "desktop";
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

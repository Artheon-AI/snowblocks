// PROTOTYPE ONLY. One in-memory store for the whole prototype, mirrored to the URL so every
// combination of shell, tweaks and place is shareable and survives a reload.
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type Dispatch,
  type SetStateAction,
} from "react";

import type { Role } from "./data";

export const SHELL_IDS = ["rail"] as const;
export type ShellId = (typeof SHELL_IDS)[number];

export type Tab = { id: string; at: string };

/** One thing in the block rail: a block, or a folder of blocks (see shells/rail-model.ts). */
export type RailEntry =
  | { kind: "block"; id: string }
  | {
      kind: "folder";
      id: string;
      name: string;
      open: boolean;
      blocks: string[];
      /** Folder colour as a hue. Unset means the neutral default. */
      hue?: number | undefined;
    };

/** First-run onboarding ("Get started"). See pages/start-model.ts. */
export type StartState = {
  /** Workspace name typed on the first screen, or null while that screen is still showing. */
  named: string | null;
  /** Ids of the steps the person has completed. */
  done: string[];
  /** How the person put the checklist away, or null while it is still showing. */
  closed: "finished" | "skipped" | null;
  /** Brought back from Help after it was put away. */
  reopened: boolean;
};

/** What the form for an external block holds, see pages/block-forms.tsx. */
export type BlockDetails = {
  name: string;
  /** The whole address, such as "https://crm.example.com". */
  address: string;
  hue: number;
  /** An icon by name, LOGO for that of a known app, or null for the first letter. */
  glyph: string | null;
};
/** Picks the app's own logo instead of an icon from shared/glyphs.ts. */
export const LOGO = "logo";

/** A block that was added here. A native one needs no more than its id. */
export type AddedBlock = {
  id: string;
  /** The app it opens, when it is one Snowblocks knows. See apps.ts. */
  app?: string;
  /** What an external block is called and where it opens. */
  details?: BlockDetails;
  /** The repository a custom block was added from. */
  repository?: string;
  /** Added by this member for themselves. */
  personal?: true;
};

/** Somebody in a workspace. `person` is their username. */
export type Member = { person: string; role: Role };
export type Invitation = {
  id: string;
  role: Role;
  by: string;
  state: "open" | "accepted" | "expired" | "revoked";
  /** The day it works until, or who accepted it. */
  detail: string;
};

export type ProtoState = {
  shell: ShellId;
  /** Current workspace id. */
  ws: string;
  /** Current place inside the workspace, see `parseAt` in nav.ts. */
  at: string;
  /** The record in the side view, beside the current place, as "type:id". */
  peek: string | null;
  /** Open settings page as "scope/page", or null when settings is closed. */
  settings: string | null;
  /** Shell-level overlay, see openOverlay in nav.ts. */
  overlay: string | null;
  /** Tweak values that differ from their defaults, by tweak id. */
  tweaks: Record<string, string>;

  // ---- memory only (not in the URL) ----
  /** Where the person was in each workspace, to resume on return. */
  lastAt: Record<string, string>;
  /** Last section visited in each block, keyed "ws:block". */
  lastSection: Record<string, string>;
  /** Where the person stands in this tab's history, for the Back and Forward buttons. */
  histIndex: number;
  histLength: number;
  /** Back or Forward led here, so the page stands as it was left. See `hold`. */
  returned: boolean;
  /** First-run onboarding, by workspace id ("<id>:first" in the first-visit scenario). */
  start: Record<string, StartState>;
  /** Workspace-wide tabs, by workspace id. */
  tabs: Record<string, Tab[]>;
  activeTab: Record<string, string>;
  /** Inbox items read or resolved in this session. */
  inboxRead: string[];
  inboxResolved: Record<string, string>;
  /** How many simulated "needs you" items have arrived. */
  simulatedArrivals: number;
  /** Records the personal agent has changed in this session (simulation). */
  agentTouched: string[];
  /** The external block that was last handed to the browser, for the hand-off notice. */
  handoff: { block: string; n: number } | null;
  /** By workspace id: what was added here in the order it was, changed, and removed. */
  addedBlocks: Record<string, AddedBlock[]>;
  blockEdits: Record<string, BlockDetails>;
  removedBlocks: Record<string, string[]>;
  /** Workspace blocks this member took off their own rail, by workspace id. */
  offRail: Record<string, string[]>;
  /** Who is in a workspace and who is invited, once that was changed here. See pages/people.ts. */
  members: Record<string, Member[]>;
  /** Workspaces somebody renamed. */
  names: Record<string, string>;
  invitations: Record<string, Invitation[]>;
  /** The states panel is open. */
  panel: boolean;
  /** The rail as the person arranged it, keyed "ws|scenario". Unset means the default. */
  railOrder: Record<string, RailEntry[]>;
  /** Width of the page list in px, once its edge was dragged. Until then the look decides. */
  listWidth: number | null;
  /** Width of the side view in px, once its edge was dragged. This machine remembers it. */
  besideWidth: number | null;
  /** The person's setting: a click on an external block opens the app at once. */
  externalDirect: boolean;
};

const URL_KEYS = ["shell", "ws", "at", "peek", "set", "o"] as const;
/** Parts an old address may still have. They mean nothing now, and its record opens all the same. */
const OLD_KEYS = ["pm", "record"];

const BESIDE_WIDTH = "snowblocks-prototype-beside";
/** The browser may keep nothing, and then the width lasts as long as the page. */
function rememberedWidth(): number | null {
  try {
    return Number(window.localStorage.getItem(BESIDE_WIDTH)) || null;
  } catch {
    return null;
  }
}
function rememberWidth(width: number | null): void {
  try {
    if (width === null) window.localStorage.removeItem(BESIDE_WIDTH);
    else window.localStorage.setItem(BESIDE_WIDTH, String(width));
  } catch {
    // Nothing is lost but the width.
  }
}

function initialState(): ProtoState {
  return {
    shell: "rail",
    ws: "labs",
    at: "home",
    peek: null,
    settings: null,
    overlay: null,
    tweaks: {},
    lastAt: { advisory: "b/crm/companies" },
    lastSection: {},
    histIndex: 0,
    histLength: 1,
    returned: false,
    start: {},
    tabs: {},
    activeTab: {},
    inboxRead: [],
    inboxResolved: {},
    simulatedArrivals: 0,
    agentTouched: [],
    handoff: null,
    addedBlocks: {},
    blockEdits: {},
    removedBlocks: {},
    offRail: {},
    members: {},
    names: {},
    invitations: {},
    panel: false,
    railOrder: {},
    listWidth: null,
    besideWidth: rememberedWidth(),
    externalDirect: false,
  };
}

function readUrl(base: ProtoState): ProtoState {
  const q = new URLSearchParams(window.location.search);
  const tweaks: Record<string, string> = {};
  q.forEach((value, key) => {
    if (![...URL_KEYS, ...OLD_KEYS, "embed"].includes(key)) tweaks[key] = value;
  });
  const shell = q.get("shell");
  const ws = q.get("ws") ?? base.ws;
  const at = q.get("at") ?? base.at;
  return {
    ...base,
    // A link straight to Get started skips the screen that names the workspace.
    start:
      at === "start" && q.get("scenario") === "first" && !base.start[`${ws}:first`]
        ? {
            ...base.start,
            [`${ws}:first`]: { named: "", done: [], closed: null, reopened: false },
          }
        : base.start,
    shell: (SHELL_IDS as readonly string[]).includes(shell ?? "") ? (shell as ShellId) : base.shell,
    ws,
    at,
    peek: q.get("peek"),
    settings: q.get("set"),
    overlay: q.get("o"),
    tweaks,
  };
}

function toSearch(s: ProtoState): string {
  const q = new URLSearchParams();
  q.set("shell", s.shell);
  q.set("ws", s.ws);
  q.set("at", s.at);
  if (s.peek) q.set("peek", s.peek);
  if (s.settings) q.set("set", s.settings);
  if (s.overlay && s.overlay !== "palette") q.set("o", s.overlay);
  for (const [key, value] of Object.entries(s.tweaks)) q.set(key, value);
  return `?${q.toString().replaceAll("%2F", "/").replaceAll("%3A", ":")}`;
}

const showsRecord = (s: Pick<ProtoState, "at" | "peek">): boolean =>
  s.peek !== null || (s.at.startsWith("b/") && s.at.split("/").length > 3);

type Listener = () => void;
export type ProtoStore = {
  get: () => ProtoState;
  set: (
    update: Partial<ProtoState> | ((s: ProtoState) => Partial<ProtoState>),
    how?: {
      /** The next one of a row takes the place of this one, so Back still leads to the row. */
      replace?: boolean;
      /** The place was opened from the one before it, so Escape leads back there. */
      opened?: boolean;
    },
  ) => void;
  subscribe: (listener: Listener) => () => void;
  /** Move through the history of the window that owns the store. */
  step: (by: number) => void;
  /** How many steps lead back to the place this one was opened from, or 0. */
  wayBack: () => number;
  /** What a page wants to find again after Back is read here as somebody leaves it. */
  hold: (key: string, read: () => unknown) => () => void;
  /** What `hold` read when this place was left, once Back or Forward leads to it again. */
  recall: (key: string) => unknown;
};
/** What an entry of the history says besides its address. */
type Entry = { i: number; tab?: string | undefined; back?: number };

function createStore(): ProtoStore {
  let state = readUrl(initialState());
  const listeners = new Set<Listener>();
  // Each history entry carries its position, so Back and Forward know whether they can move.
  const entryOf = (value: unknown): Entry => {
    const entry = value as Entry | null;
    return typeof entry?.i === "number" ? entry : { i: 0 };
  };
  let here = entryOf(window.history.state);
  let index = here.i;
  let length = index + 1;
  state = { ...state, histIndex: index, histLength: length };
  // The router patches the history instance; go through the prototype so it stays out of this.
  const push = (url: string, next: Omit<Entry, "i">) => {
    leave();
    index += 1;
    length = index + 1;
    for (const at of left.keys()) if (at >= index) left.delete(at);
    here = { ...next, i: index };
    History.prototype.pushState.call(window.history, here, "", url);
  };
  const replace = (url: string, next: Partial<Entry> = {}) => {
    here = { ...here, ...next, i: index };
    History.prototype.replaceState.call(window.history, here, "", url);
  };

  // Each entry also has how its page was left: how far it was scrolled, what was ticked.
  const holders = new Map<string, () => unknown>();
  const left = new Map<number, Map<string, unknown>>();
  const leave = () => {
    const now = new Map<string, unknown>();
    for (const [key, read] of holders) now.set(key, read());
    left.set(index, now);
  };

  const notify = () => {
    for (const listener of listeners) {
      try {
        listener();
      } catch {
        listeners.delete(listener);
      }
    }
  };

  window.addEventListener("popstate", (event) => {
    leave();
    here = entryOf(event.state);
    index = here.i;
    length = Math.max(length, index + 1);
    state = { ...readUrl(state), histIndex: index, histLength: length, returned: true };
    // The tab it was open in comes to the front, and shows it again.
    const tabs = state.tabs[state.ws];
    if (tabs) {
      const tab = tabs.find(({ id }) => id === here.tab)?.id ?? state.activeTab[state.ws];
      state.tabs = {
        ...state.tabs,
        [state.ws]: tabs.map((one) => (one.id === tab ? { ...one, at: state.at } : one)),
      };
      if (tab) state.activeTab = { ...state.activeTab, [state.ws]: tab };
    }
    notify();
  });

  return {
    get: () => state,
    set: (update, how = {}) => {
      const patch = typeof update === "function" ? update(state) : update;
      const previous = state;
      state = { ...state, ...patch };
      if (state.besideWidth !== previous.besideWidth) rememberWidth(state.besideWidth);
      // The tab of a record stays from one record to the next, and goes once none is open.
      if (state.tweaks.crmTab && showsRecord(previous) && !showsRecord(state)) {
        const { crmTab: _tab, ...tweaks } = state.tweaks;
        state.tweaks = tweaks;
      }
      const search = toSearch(state);
      if (search !== window.location.search) {
        const moved =
          previous.ws !== state.ws ||
          previous.at !== state.at ||
          previous.settings !== state.settings ||
          previous.peek !== state.peek;
        const url = `${window.location.pathname}${search}`;
        const tab = state.activeTab[state.ws];
        const same = previous.ws === state.ws && previous.at === state.at;
        if (!moved) replace(url);
        else if (how.replace) replace(url, { tab });
        else {
          // The place somebody leaves is the one that says in which tab it was.
          const last =
            previous.activeTab[previous.ws] ??
            state.tabs[previous.ws]?.find((one) => one.at === previous.at)?.id ??
            tab;
          replace(window.location.href, { tab: last });
          push(url, {
            tab,
            // The side view and the settings stand over the place, which keeps its way back.
            back: how.opened ? 1 : same && last === tab && here.back ? here.back + 1 : 0,
          });
        }
        state = { ...state, histIndex: index, histLength: length };
        if (moved) state.returned = false;
      }
      notify();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    step: (by) => window.history.go(by),
    wayBack: () => here.back ?? 0,
    hold: (key, read) => {
      holders.set(key, read);
      return () => {
        if (holders.get(key) === read) holders.delete(key);
      };
    },
    recall: (key) => (state.returned ? left.get(index)?.get(key) : undefined),
  };
}

declare global {
  interface Window {
    __snowblocksProto?: ProtoStore;
  }
}

/** True inside the device frame: the page is drawn in an iframe and shares the outer store. */
export const isEmbedded = (() => {
  try {
    return window.parent !== window && Boolean(window.parent.__snowblocksProto);
  } catch {
    return false;
  }
})();

export const store: ProtoStore = isEmbedded
  ? (window.parent.__snowblocksProto as ProtoStore)
  : (window.__snowblocksProto ??= createStore());

/** Keeps what `value` is until somebody comes back to this page with Back, Forward or Escape. */
export function useHeldState<T>(
  key: string,
  first: T | (() => T),
): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    const held = store.recall(key) as { value: T } | undefined;
    return held ? held.value : first instanceof Function ? first() : first;
  });
  useHold(key, value);
  return [value, setValue];
}
export function useHold(key: string, value: unknown): void {
  const latest = useRef(value);
  useLayoutEffect(() => {
    latest.current = value;
  });
  useEffect(() => store.hold(key, () => ({ value: latest.current })), [key]);
}

/** Read from the store. Select a primitive or a value that is stable between updates. */
export function useProto<T>(select: (s: ProtoState) => T): T {
  return useSyncExternalStore(store.subscribe, () => select(store.get()));
}

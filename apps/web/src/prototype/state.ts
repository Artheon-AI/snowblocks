// PROTOTYPE ONLY. One in-memory store for the whole prototype, mirrored to the URL so every
// combination of shell, tweaks and place is shareable and survives a reload.
import { useSyncExternalStore } from "react";

export const SHELL_IDS = [
  "sidebar",
  "rail",
  "tabbed",
  "topbar",
  "launcher",
  "queue",
  "dock",
] as const;
export type ShellId = (typeof SHELL_IDS)[number];

export type Tab = { id: string; at: string };
export type TrailEntry = { ws: string; at: string; label: string };

export type ProtoState = {
  shell: ShellId;
  /** Current workspace id. */
  ws: string;
  /** Current place inside the workspace, see `parseAt` in nav.ts. */
  at: string;
  /** Record shown over the current place (side peek or dialog), as "type:id". */
  peek: string | null;
  /** Open settings page as "scope/page", or null when settings is closed. */
  settings: string | null;
  /** Shell-level overlay: "palette" | "catalogue" | "setup" | "invite" | "new-workspace". */
  overlay: string | null;
  /** Tweak values that differ from their defaults, by tweak id. */
  tweaks: Record<string, string>;

  // ---- memory only (not in the URL) ----
  /** Where the person was in each workspace, to resume on return. */
  lastAt: Record<string, string>;
  /** Last section visited in each block, keyed "ws:block". */
  lastSection: Record<string, string>;
  /** Places to go back to after following a link into another block. */
  trail: TrailEntry[];
  /** Workspace-wide tabs, by workspace id. */
  tabs: Record<string, Tab[]>;
  activeTab: Record<string, string>;
  /** Records open as tabs inside a block, keyed "ws:block". */
  blockTabs: Record<string, string[]>;
  /** Inbox items read or resolved in this session. */
  inboxRead: string[];
  inboxResolved: Record<string, string>;
  /** How many simulated "needs you" items have arrived. */
  simulatedArrivals: number;
  /** Records the personal agent has changed in this session (simulation). */
  agentTouched: string[];
  /** The external block that was last handed to the browser, for the hand-off notice. */
  handoff: { block: string; n: number } | null;
  /** Blocks added during setup or from the catalogue, by workspace id. */
  addedBlocks: Record<string, string[]>;
  /** Tweaks panel open. */
  panel: boolean;
  /** Tabs shell: second pane. */
  splitAt: string | null;
};

const URL_KEYS = ["shell", "ws", "at", "peek", "set", "o"] as const;

function initialState(): ProtoState {
  return {
    shell: "sidebar",
    ws: "labs",
    at: "home",
    peek: null,
    settings: null,
    overlay: null,
    tweaks: {},
    lastAt: { advisory: "b/crm/companies" },
    lastSection: {},
    trail: [],
    tabs: {},
    activeTab: {},
    blockTabs: {},
    inboxRead: [],
    inboxResolved: {},
    simulatedArrivals: 0,
    agentTouched: [],
    handoff: null,
    addedBlocks: {},
    panel: false,
    splitAt: null,
  };
}

function readUrl(base: ProtoState): ProtoState {
  const q = new URLSearchParams(window.location.search);
  const tweaks: Record<string, string> = {};
  q.forEach((value, key) => {
    if (!(URL_KEYS as readonly string[]).includes(key) && key !== "embed") tweaks[key] = value;
  });
  const shell = q.get("shell");
  return {
    ...base,
    shell: (SHELL_IDS as readonly string[]).includes(shell ?? "") ? (shell as ShellId) : base.shell,
    ws: q.get("ws") ?? base.ws,
    at: q.get("at") ?? base.at,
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

type Listener = () => void;
export type ProtoStore = {
  get: () => ProtoState;
  set: (update: Partial<ProtoState> | ((s: ProtoState) => Partial<ProtoState>)) => void;
  subscribe: (listener: Listener) => () => void;
};

function createStore(): ProtoStore {
  let state = readUrl(initialState());
  const listeners = new Set<Listener>();
  // The router patches the history instance; go through the prototype so it stays out of this.
  const push = (url: string) => History.prototype.pushState.call(window.history, null, "", url);
  const replace = (url: string) =>
    History.prototype.replaceState.call(window.history, null, "", url);

  const notify = () => {
    for (const listener of listeners) {
      try {
        listener();
      } catch {
        listeners.delete(listener);
      }
    }
  };

  window.addEventListener("popstate", () => {
    state = readUrl(state);
    notify();
  });

  return {
    get: () => state,
    set: (update) => {
      const patch = typeof update === "function" ? update(state) : update;
      const previous = state;
      state = { ...state, ...patch };
      const search = toSearch(state);
      if (search !== window.location.search) {
        const moved =
          previous.ws !== state.ws ||
          previous.at !== state.at ||
          previous.settings !== state.settings;
        (moved ? push : replace)(`${window.location.pathname}${search}`);
      }
      notify();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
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

/** Read from the store. Select a primitive or a value that is stable between updates. */
export function useProto<T>(select: (s: ProtoState) => T): T {
  return useSyncExternalStore(store.subscribe, () => select(store.get()));
}

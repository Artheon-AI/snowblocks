// PROTOTYPE ONLY. One in-memory store for the whole prototype, mirrored to the URL so every
// combination of shell, tweaks and place is shareable and survives a reload.
import { useSyncExternalStore } from "react";

import type { Role } from "./data";

export const SHELL_IDS = ["rail"] as const;
export type ShellId = (typeof SHELL_IDS)[number];

export type OpenIn = "peek" | "modal" | "page";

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
  /** Record shown over the current place (side peek or centre peek), as "type:id". */
  peek: string | null;
  peekMode: "peek" | "modal";
  viewDefaults: Record<string, OpenIn>;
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
  /** Records seen earlier in the open peek, and those Back has stepped away from. */
  peekBack: string[];
  peekAhead: string[];
  /** Where the person stands in this tab's history, for the Back and Forward buttons. */
  histIndex: number;
  histLength: number;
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
  /** The person's setting: a click on an external block opens the app at once. */
  externalDirect: boolean;
};

const URL_KEYS = ["shell", "ws", "at", "peek", "pm", "record", "set", "o"] as const;

function initialState(): ProtoState {
  return {
    shell: "rail",
    ws: "labs",
    at: "home",
    peek: null,
    peekMode: "peek",
    viewDefaults: {},
    settings: null,
    overlay: null,
    tweaks: {},
    lastAt: { advisory: "b/crm/companies" },
    lastSection: {},
    peekBack: [],
    peekAhead: [],
    histIndex: 0,
    histLength: 1,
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
    externalDirect: false,
  };
}

export function viewKey(s: Pick<ProtoState, "ws" | "at">): string {
  return `${s.ws}:${s.at.split("/").slice(0, 3).join("/")}`;
}

function readUrl(base: ProtoState): ProtoState {
  const q = new URLSearchParams(window.location.search);
  const tweaks: Record<string, string> = {};
  q.forEach((value, key) => {
    if (!(URL_KEYS as readonly string[]).includes(key) && key !== "embed") tweaks[key] = value;
  });
  const shell = q.get("shell");
  const ws = q.get("ws") ?? base.ws;
  const at = q.get("at") ?? base.at;
  const record = q.get("record");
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
    viewDefaults:
      record === "page" || record === "modal"
        ? { ...base.viewDefaults, [viewKey({ ws, at })]: record }
        : base.viewDefaults,
    peekMode: q.get("pm") === "c" || (!q.has("pm") && record === "modal") ? "modal" : "peek",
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
  const mode = s.viewDefaults[viewKey(s)];
  if (mode && mode !== "peek") q.set("record", mode);
  if (s.peek) {
    q.set("peek", s.peek);
    q.set("pm", s.peekMode === "modal" ? "c" : "s");
  }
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
  set: (update: Partial<ProtoState> | ((s: ProtoState) => Partial<ProtoState>)) => void;
  subscribe: (listener: Listener) => () => void;
  /** Move through the history of the window that owns the store. */
  step: (by: number) => void;
};

function createStore(): ProtoStore {
  let state = readUrl(initialState());
  const listeners = new Set<Listener>();
  // Each history entry carries its position, so Back and Forward know whether they can move.
  const positionOf = (value: unknown): number => {
    const i = (value as { i?: unknown } | null)?.i;
    return typeof i === "number" ? i : 0;
  };
  let index = positionOf(window.history.state);
  let length = index + 1;
  state = { ...state, histIndex: index, histLength: length };
  // The router patches the history instance; go through the prototype so it stays out of this.
  const push = (url: string) => {
    index += 1;
    length = index + 1;
    History.prototype.pushState.call(window.history, { i: index }, "", url);
  };
  const replace = (url: string) =>
    History.prototype.replaceState.call(window.history, { i: index }, "", url);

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
    index = positionOf(event.state);
    length = Math.max(length, index + 1);
    state = {
      ...readUrl(state),
      histIndex: index,
      histLength: length,
      peekBack: [],
      peekAhead: [],
    };
    notify();
  });

  return {
    get: () => state,
    set: (update) => {
      const patch = typeof update === "function" ? update(state) : update;
      const previous = state;
      state = { ...state, ...patch };
      if (!state.peek) state.peekMode = "peek";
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
          previous.peek !== state.peek ||
          previous.peekMode !== state.peekMode;
        (moved ? push : replace)(`${window.location.pathname}${search}`);
        state = { ...state, histIndex: index, histLength: length };
      }
      notify();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    step: (by) => window.history.go(by),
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

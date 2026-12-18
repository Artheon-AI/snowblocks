// PROTOTYPE ONLY. Every choice the prototype lets you flip live. The first option is the default.
import { store, useProto, type ShellId } from "./state";

export type TweakOption = { value: string; label: string; hint?: string };
export type TweakDef = {
  id: string;
  label: string;
  /** One line on what this decides, shown under the label. */
  hint?: string;
  options: TweakOption[];
  group: "shell" | "navigation" | "pages" | "scenario" | "frame";
  /** Only meaningful in these shells. Omitted means every shell. */
  shells?: ShellId[];
  /** Hidden in these shells because the shell already decides it. */
  notIn?: ShellId[];
  /** Kept out of the tweaks panel: the app itself offers this choice to the person. */
  hidden?: boolean;
};

export type ShellMeta = {
  id: ShellId;
  name: string;
  /** Products that work this way. */
  like: string;
  /** The idea in one sentence. */
  idea: string;
};

export const SHELLS: ShellMeta[] = [
  {
    id: "sidebar",
    name: "Sidebar",
    like: "Linear, Attio",
    idea: "One sidebar holds the workspace, its blocks and their sections. Content sits beside it.",
  },
  {
    id: "rail",
    name: "Rail and panel",
    like: "Discord, Slack",
    idea: "A thin rail picks the block. A panel next to it lists what is inside.",
  },
  {
    id: "tabbed",
    name: "Tabbed",
    like: "Wavebox, Yoji, a browser",
    idea: "Everything you open is a tab. Tabs stay put while you move between blocks.",
  },
  {
    id: "grid",
    name: "Block grid",
    like: "the Sidebar shell, with a home-screen grid",
    idea: "The sidebar keeps its ordinary rows. Blocks sit under them as a grid of square tiles.",
  },
  {
    id: "shelf",
    name: "Shelf",
    like: "Arc favourites, a phone dock",
    idea: "A shelf of block tiles switches block. The rest of the sidebar belongs to the open block.",
  },
  {
    id: "tiles",
    name: "Live tiles",
    like: "phone widgets, a bento grid",
    idea: "Each block tile carries one number that matters, so the sidebar doubles as a status board.",
  },
  {
    id: "header",
    name: "Header and grid",
    like: "Slack and Notion on desktop",
    idea: "A header across the top holds workspace, history, search and tabs. The sidebar is only blocks.",
  },
];

const TILE_SHELLS: ShellId[] = ["grid", "shelf", "tiles", "header"];

export const TWEAKS: TweakDef[] = [
  // ---- This shell ----
  {
    id: "sb-sections",
    label: "Block pages",
    hint: "Where Companies, People, Deals live.",
    group: "shell",
    shells: ["sidebar"],
    options: [
      { value: "nested", label: "In the sidebar" },
      { value: "tabs", label: "Tabs above content" },
      { value: "panel", label: "Second column" },
    ],
  },
  {
    id: "sb-groups",
    label: "Blocks",
    group: "shell",
    shells: ["sidebar"],
    options: [
      { value: "grouped", label: "In groups" },
      { value: "flat", label: "One list" },
    ],
  },
  {
    id: "rail-panel",
    label: "Panel",
    group: "shell",
    shells: ["rail"],
    options: [
      { value: "pinned", label: "Always open" },
      { value: "hover", label: "Opens on hover" },
    ],
  },
  {
    id: "rail-labels",
    label: "Rail items",
    group: "shell",
    shells: ["rail"],
    options: [
      { value: "icons", label: "Icons" },
      { value: "labels", label: "Icons and labels" },
    ],
  },
  {
    id: "tab-unit",
    label: "A tab is",
    hint: "Any page, or one tab for each block.",
    group: "shell",
    shells: ["tabbed"],
    options: [
      { value: "page", label: "Any page" },
      { value: "block", label: "A block" },
    ],
  },
  {
    id: "tab-nav",
    label: "Navigation",
    group: "shell",
    shells: ["tabbed"],
    options: [
      { value: "sidebar", label: "Sidebar and tabs" },
      { value: "tabs", label: "Tabs only" },
    ],
  },
  {
    id: "tab-split",
    label: "Split view",
    hint: "One record stays open on the right.",
    group: "shell",
    shells: ["tabbed"],
    options: [
      { value: "off", label: "Off" },
      { value: "on", label: "Two panes" },
    ],
  },

  // ---- The four shells that show blocks as tiles ----
  {
    id: "tile-labels",
    label: "Tile labels",
    group: "shell",
    shells: TILE_SHELLS,
    options: [
      { value: "on", label: "Icon and name" },
      { value: "off", label: "Icon only" },
    ],
  },
  {
    id: "tile-look",
    label: "Tile look",
    group: "shell",
    shells: ["grid", "shelf", "header"],
    options: [
      { value: "soft", label: "Tinted icon" },
      { value: "card", label: "Outlined card" },
    ],
  },
  {
    id: "grid-cols",
    label: "Columns",
    group: "shell",
    shells: ["grid", "header"],
    options: [
      { value: "2", label: "Two" },
      { value: "3", label: "Three" },
    ],
  },
  {
    id: "grid-groups",
    label: "Grouping",
    hint: "How a dozen blocks stay findable.",
    group: "shell",
    shells: ["grid", "header"],
    options: [
      { value: "sections", label: "Sections" },
      { value: "none", label: "One grid" },
      { value: "dividers", label: "Dividers" },
      { value: "folders", label: "Folders" },
      { value: "pinned", label: "Favourites, then all" },
    ],
  },
  {
    id: "tile-pages",
    label: "Block pages",
    hint: "Where Companies, People, Deals live once a tile is open.",
    group: "shell",
    shells: ["grid", "tiles", "header"],
    options: [
      { value: "below", label: "Under the grid" },
      { value: "panel", label: "Second column" },
      { value: "tabs", label: "Tabs above content" },
      { value: "drill", label: "Sidebar drills in" },
      { value: "flyout", label: "Menu from the tile" },
    ],
  },
  {
    id: "shelf-side",
    label: "Shelf position",
    group: "shell",
    shells: ["shelf"],
    options: [
      { value: "top", label: "Top" },
      { value: "bottom", label: "Bottom" },
    ],
  },

  // ---- Navigation, shared by every shell ----
  {
    id: "tabs",
    label: "Tabs for open work",
    group: "navigation",
    notIn: ["tabbed"],
    options: [
      { value: "workspace", label: "Anything" },
      { value: "off", label: "None" },
    ],
  },
  {
    id: "history",
    label: "Back and forward",
    hint: "Like a browser or Notion: step through where you have been.",
    group: "navigation",
    options: [
      { value: "header", label: "Everywhere" },
      { value: "peek", label: "Only in the peek" },
      { value: "off", label: "None" },
    ],
  },
  {
    // Not a prototype choice: the person sets this themselves, on a peek or in Settings.
    id: "record",
    label: "A record opens in",
    group: "navigation",
    hidden: true,
    options: [
      { value: "peek", label: "Side peek" },
      { value: "modal", label: "Centre peek" },
      { value: "page", label: "Full page" },
    ],
  },

  // ---- Pages the shell owns ----
  {
    id: "home",
    label: "Home",
    group: "pages",
    options: [
      { value: "cards", label: "Block cards" },
      { value: "dashboard", label: "Numbers" },
      { value: "today", label: "Today" },
      { value: "recent", label: "Recents" },
      { value: "feed", label: "What changed" },
    ],
  },
  {
    id: "settings-nav",
    label: "Settings navigation",
    hint: "You, this workspace and the instance: how they share one place.",
    group: "pages",
    options: [
      { value: "grouped", label: "One list, grouped" },
      { value: "scopes", label: "Scope switch" },
      { value: "index", label: "Index of cards" },
      { value: "split", label: "Separate entries" },
    ],
  },
  {
    id: "settings-form",
    label: "Settings page layout",
    group: "pages",
    options: [
      { value: "rows", label: "Rows" },
      { value: "cards", label: "Cards" },
      { value: "split", label: "Label and field columns" },
    ],
  },
  {
    id: "onboarding",
    label: "Get started",
    hint: "Where the first-run checklist lives after the workspace is named.",
    group: "pages",
    options: [
      { value: "page", label: "Page above Home" },
      { value: "home", label: "Card on Home" },
      { value: "widget", label: "Card in the sidebar" },
      { value: "steps", label: "Guided steps first" },
    ],
  },

  // ---- Scenario ----
  {
    id: "scenario",
    label: "Workspace",
    group: "scenario",
    options: [
      { value: "mix", label: "Six months in" },
      { value: "native", label: "Native only" },
      { value: "external", label: "External only" },
      { value: "one", label: "One block" },
      { value: "first", label: "First visit" },
    ],
  },
  {
    id: "conn",
    label: "Connection",
    group: "scenario",
    options: [
      { value: "online", label: "Online" },
      { value: "lost", label: "Lost" },
    ],
  },

  // ---- Frame ----
  {
    id: "device",
    label: "Device",
    group: "frame",
    options: [
      { value: "desktop", label: "Desktop" },
      { value: "tablet", label: "Tablet" },
      { value: "phone", label: "Phone" },
    ],
  },
  {
    id: "theme",
    label: "Theme",
    group: "frame",
    options: [
      { value: "light", label: "Light" },
      { value: "dark", label: "Dark" },
    ],
  },
];

const BY_ID = new Map(TWEAKS.map((tweak) => [tweak.id, tweak]));

export function tweakDefault(id: string): string {
  return BY_ID.get(id)?.options[0]?.value ?? "";
}

/** Current value of a tweak. */
export function useTweak(id: string): string {
  return useProto((s) => s.tweaks[id] ?? tweakDefault(id));
}

export function getTweak(id: string): string {
  return store.get().tweaks[id] ?? tweakDefault(id);
}

export function setTweak(id: string, value: string): void {
  store.set((s) => {
    const tweaks = { ...s.tweaks };
    if (value === tweakDefault(id)) delete tweaks[id];
    else tweaks[id] = value;
    return { tweaks };
  });
}

/** Tweaks that apply to a shell, in panel order. */
export function tweaksFor(shell: ShellId): TweakDef[] {
  return TWEAKS.filter(
    (tweak) =>
      tweak.hidden !== true &&
      (tweak.shells === undefined || tweak.shells.includes(shell)) &&
      !(tweak.notIn ?? []).includes(shell),
  );
}

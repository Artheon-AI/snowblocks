// PROTOTYPE ONLY. Every choice the prototype lets you flip live. The first option is the default unless defaultValue is set.
import { store, useProto, type ShellId } from "./state";

export type TweakOption = { value: string; label: string; hint?: string };
export type TweakDef = {
  id: string;
  label: string;
  /** One line on what this decides, shown under the label. */
  hint?: string;
  options: TweakOption[];
  defaultValue?: string;
  group: "shell" | "navigation" | "pages" | "scenario" | "frame";
  /** Only meaningful in these shells. Omitted means every shell. */
  shells?: ShellId[];
};

export type ShellMeta = {
  id: ShellId;
  number: number;
  name: string;
  /** Products that work this way. */
  like: string;
  /** The idea in one sentence. */
  idea: string;
};

export const SHELLS: ShellMeta[] = [
  {
    id: "rail",
    number: 2,
    name: "Rail and panel",
    like: "Discord, Slack",
    idea: "Pick a block on the left. Its pages stay in the panel beside it.",
  },
  {
    id: "grid",
    number: 4,
    name: "Block grid",
    like: "a home-screen grid",
    idea: "The sidebar keeps its ordinary rows. Blocks sit under them as a grid of square tiles.",
  },
  {
    id: "shelf",
    number: 5,
    name: "Shelf",
    like: "Arc favourites, a phone dock",
    idea: "A shelf of block tiles switches block. The rest of the sidebar belongs to the open block.",
  },
  {
    id: "tiles",
    number: 6,
    name: "Live tiles",
    like: "phone widgets, a bento grid",
    idea: "Each block tile carries one number that matters, so the sidebar doubles as a status board.",
  },
];

const TILE_SHELLS: ShellId[] = ["grid", "shelf", "tiles"];

export const TWEAKS: TweakDef[] = [
  // ---- This shell ----
  {
    id: "rail-cols",
    label: "Columns",
    group: "shell",
    shells: ["rail"],
    defaultValue: "3",
    options: [
      { value: "1", label: "One" },
      { value: "2", label: "Two" },
      { value: "3", label: "Three" },
      { value: "4", label: "Four" },
    ],
  },
  {
    id: "rail-groups",
    label: "Grouping",
    group: "shell",
    shells: ["rail"],
    options: [
      { value: "none", label: "One grid" },
      { value: "sections", label: "Sections" },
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

  // ---- The three shells that show blocks as tiles ----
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
    shells: ["grid", "shelf"],
    options: [
      { value: "soft", label: "Tinted icon" },
      { value: "card", label: "Outlined card" },
    ],
  },
  {
    id: "grid-cols",
    label: "Columns",
    group: "shell",
    shells: ["grid"],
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
    shells: ["grid"],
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
    shells: ["grid", "tiles"],
    options: [
      { value: "below", label: "Under the grid" },
      { value: "inline", label: "Under the tile" },
      { value: "panel", label: "Second column" },
      { value: "tabs", label: "Tabs above content" },
      { value: "drill", label: "Sidebar drills in" },
      { value: "flyout", label: "Menu from the tile" },
    ],
  },
  {
    id: "live-shape",
    label: "Tile shape",
    hint: "Bento: a block that needs you gets a wide tile and a whole sentence.",
    group: "shell",
    shells: ["tiles"],
    options: [
      { value: "uniform", label: "Uniform squares" },
      { value: "bento", label: "Bento" },
    ],
  },
  {
    id: "live-says",
    label: "A tile says",
    group: "shell",
    shells: ["tiles"],
    options: [
      { value: "words", label: "Number and words" },
      { value: "number", label: "Number only" },
      { value: "trend", label: "With a trend" },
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
  {
    id: "shelf-fit",
    defaultValue: "all",
    label: "A full shelf",
    hint: "Every block splits the space evenly. Scroll blocks and pages separately.",
    group: "shell",
    shells: ["shelf"],
    options: [
      { value: "more", label: "Two rows, then More" },
      { value: "few", label: "One row, then More" },
      { value: "scroll", label: "One row that scrolls" },
      { value: "all", label: "Every block" },
    ],
  },
  {
    id: "shelf-cols",
    label: "Tiles in a row",
    group: "shell",
    shells: ["shelf"],
    options: [
      { value: "4", label: "Four" },
      { value: "5", label: "Five" },
      { value: "3", label: "Three" },
    ],
  },

  // ---- Navigation, shared by every shell ----
  {
    id: "page-icons",
    label: "Block page icons",
    hint: "Show an icon beside Companies, People, Deals and other pages.",
    group: "navigation",
    options: [
      { value: "on", label: "Show" },
      { value: "off", label: "Hide" },
    ],
  },
  {
    id: "tabs",
    label: "Tabs for open work",
    group: "navigation",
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
    defaultValue: "scopes",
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
  const tweak = BY_ID.get(id);
  return tweak?.defaultValue ?? tweak?.options[0]?.value ?? "";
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
  return TWEAKS.filter((tweak) => tweak.shells === undefined || tweak.shells.includes(shell));
}

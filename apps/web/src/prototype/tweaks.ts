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
    idea: "A thin rail picks the workspace or block. A panel next to it lists what is inside.",
  },
  {
    id: "tabbed",
    name: "Tabbed",
    like: "Wavebox, Yoji, a browser",
    idea: "Everything you open is a tab. Tabs stay put while you move between blocks.",
  },
  {
    id: "topbar",
    name: "Top bar",
    like: "HubSpot, HighLevel",
    idea: "Blocks run across the top. The whole width below belongs to the block.",
  },
  {
    id: "launcher",
    name: "Launcher",
    like: "Odoo, iPad home screen",
    idea: "Home is a grid of blocks. Inside a block the shell almost disappears.",
  },
  {
    id: "queue",
    name: "Queue first",
    like: "Superhuman, Linear Inbox",
    idea: "The day is one queue of things that need you. Blocks are where the queue takes you.",
  },
  {
    id: "dock",
    name: "Dock",
    like: "macOS Dock, Arc, Raycast",
    idea: "Content fills the window. A small floating dock and the keyboard do the navigating.",
  },
];

export const TWEAKS: TweakDef[] = [
  // ---- This shell ----
  {
    id: "sb-sections",
    label: "Block sections",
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
    id: "sb-frame",
    label: "Content frame",
    group: "shell",
    shells: ["sidebar"],
    options: [
      { value: "inset", label: "Inset panel" },
      { value: "flush", label: "Flush" },
      { value: "floating", label: "Floating sidebar" },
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
    id: "rail-shows",
    label: "The rail holds",
    hint: "Blocks like Slack, or workspaces like Discord.",
    group: "shell",
    shells: ["rail"],
    options: [
      { value: "blocks", label: "Blocks" },
      { value: "workspaces", label: "Workspaces" },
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
  {
    id: "top-sections",
    label: "Block sections",
    group: "shell",
    shells: ["topbar"],
    options: [
      { value: "row", label: "Second row" },
      { value: "menu", label: "Dropdown menus" },
      { value: "side", label: "Column in the page" },
    ],
  },
  {
    id: "top-blocks",
    label: "Blocks in the bar",
    hint: "A workspace can hold more blocks than the bar can.",
    group: "shell",
    shells: ["topbar"],
    options: [
      { value: "fit", label: "As many as fit, then More" },
      { value: "groups", label: "Groups as menus" },
    ],
  },
  {
    id: "top-width",
    label: "Content width",
    group: "shell",
    shells: ["topbar"],
    options: [
      { value: "full", label: "Full width" },
      { value: "center", label: "Centred" },
    ],
  },
  {
    id: "launch-home",
    label: "Launcher",
    group: "shell",
    shells: ["launcher"],
    options: [
      { value: "icons", label: "Icon grid" },
      { value: "cards", label: "Live cards" },
    ],
  },
  {
    id: "launch-switch",
    label: "Moving between blocks",
    group: "shell",
    shells: ["launcher"],
    options: [
      { value: "grid", label: "Grid button" },
      { value: "strip", label: "Strip of recent blocks" },
    ],
  },
  {
    id: "queue-panes",
    label: "Panes",
    group: "shell",
    shells: ["queue"],
    options: [
      { value: "three", label: "Queue, item, context" },
      { value: "two", label: "Queue and item" },
    ],
  },
  {
    id: "queue-order",
    label: "Queue order",
    group: "shell",
    shells: ["queue"],
    options: [
      { value: "priority", label: "What needs you first" },
      { value: "block", label: "Grouped by block" },
      { value: "time", label: "Newest first" },
    ],
  },
  {
    id: "dock-side",
    label: "Dock position",
    group: "shell",
    shells: ["dock"],
    options: [
      { value: "bottom", label: "Bottom" },
      { value: "left", label: "Left" },
    ],
  },
  {
    id: "dock-style",
    label: "Dock items",
    group: "shell",
    shells: ["dock"],
    options: [
      { value: "icons", label: "Icons" },
      { value: "labels", label: "Icons and labels" },
    ],
  },

  // ---- Navigation, shared by every shell ----
  {
    id: "ws-switch",
    label: "Workspace switcher",
    group: "navigation",
    options: [
      { value: "menu", label: "Menu" },
      { value: "rail", label: "Rail" },
      { value: "strip", label: "Strip on top" },
    ],
  },
  {
    id: "ws-cue",
    label: "Which workspace am I in",
    hint: "Two workspaces here both have a block called CRM.",
    group: "navigation",
    options: [
      { value: "avatar", label: "Avatar and name" },
      { value: "tint", label: "Tinted chrome" },
    ],
  },
  {
    id: "tabs",
    label: "Tabs for open work",
    group: "navigation",
    notIn: ["tabbed"],
    options: [
      { value: "off", label: "None" },
      { value: "block", label: "Records in a block" },
      { value: "workspace", label: "Anything" },
    ],
  },
  {
    id: "record",
    label: "A record opens as",
    group: "navigation",
    options: [
      { value: "peek", label: "Side peek" },
      { value: "page", label: "Full page" },
      { value: "modal", label: "Dialog" },
    ],
  },
  {
    id: "xlink",
    label: "A link into another block",
    hint: "For example a company in CRM opened from Leads.",
    group: "navigation",
    options: [
      { value: "peek", label: "Peek in place" },
      { value: "go", label: "Go to that block" },
    ],
  },
  {
    id: "aside",
    label: "Right dock",
    hint: "What people, the agent and automations did.",
    group: "navigation",
    options: [
      { value: "off", label: "Off" },
      { value: "activity", label: "Activity" },
    ],
  },

  // ---- Pages the shell owns ----
  {
    id: "home",
    label: "Home",
    group: "pages",
    options: [
      { value: "brief", label: "Briefing" },
      { value: "widgets", label: "Block cards" },
      { value: "timeline", label: "Timeline" },
    ],
  },
  {
    id: "inbox",
    label: "Inbox",
    group: "pages",
    options: [
      { value: "split", label: "List and detail" },
      { value: "drawer", label: "List with drawer" },
      { value: "focus", label: "One at a time" },
    ],
  },
  {
    id: "settings",
    label: "Settings",
    group: "pages",
    options: [
      { value: "mode", label: "Takes over" },
      { value: "page", label: "Page in the shell" },
      { value: "dialog", label: "Dialog" },
    ],
  },
  {
    id: "external",
    label: "An external block opens",
    hint: "Decided: outside. Inside is simulated for comparison.",
    group: "pages",
    options: [
      { value: "outside", label: "Outside" },
      { value: "inside", label: "Inside (simulated)" },
    ],
  },
  {
    id: "setup",
    label: "First-run setup",
    group: "pages",
    options: [
      { value: "wizard", label: "Wizard" },
      { value: "checklist", label: "Checklist" },
      { value: "onepage", label: "One page" },
      { value: "agent", label: "Agent first" },
      { value: "templates", label: "Templates" },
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
      (tweak.shells === undefined || tweak.shells.includes(shell)) &&
      !(tweak.notIn ?? []).includes(shell),
  );
}

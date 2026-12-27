// Prototype controls mirror each selection in the URL. The first option is the default unless defaultValue is set.
import { useSyncExternalStore } from "react";

import { store, useProto, type ShellId } from "./state";

export type TweakOption = {
  value: string;
  label: string;
  /** Where the option comes from or why it is here. Shown while it is selected. */
  hint?: string;
};
export type TweakGroup = "scenario" | "frame" | "crm";
export type TweakDef = {
  id: string;
  label: string;
  /** One line on what this decides, shown under the label. */
  hint?: string;
  options: TweakOption[];
  defaultValue?: string;
  group: TweakGroup;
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
    number: 1,
    name: "Rail and pages",
    like: "Discord",
    idea: "Blocks stand where Discord puts servers, a block's pages where it puts channels, and Home where it puts direct messages.",
  },
];

export const TWEAKS: TweakDef[] = [
  // ---- Scenario ----
  {
    id: "look",
    label: "Look",
    hint: "The same choice as in Settings, You. A phone always gets Default.",
    group: "scenario",
    options: [
      { value: "default", label: "Default" },
      { value: "compact", label: "Compact" },
    ],
  },
  {
    id: "scenario",
    label: "Workspace",
    group: "scenario",
    options: [
      { value: "mix", label: "Six months in" },
      { value: "native", label: "Native only" },
      { value: "suite", label: "All nine + apps" },
      { value: "external", label: "CRM + external" },
      { value: "one", label: "One block" },
      { value: "first", label: "First visit" },
    ],
  },
  {
    id: "rail",
    label: "Your rail",
    hint: "In Tidewater Labs. Content is the block that is taken off, and Gmail the personal one. Twice, everyone has Gmail too.",
    group: "scenario",
    options: [
      { value: "plain", label: "As it came" },
      { value: "off", label: "One taken off" },
      { value: "own", label: "One of your own" },
      { value: "both", label: "Both" },
      { value: "twice", label: "Gmail twice" },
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
  {
    id: "notice",
    label: "Notice",
    group: "scenario",
    options: [
      { value: "none", label: "Nothing" },
      { value: "refused", label: "Not saved" },
      { value: "unknown", label: "Not confirmed" },
      { value: "rail", label: "Rail" },
      { value: "restored", label: "Restored" },
      { value: "old", label: "Old server" },
      { value: "update", label: "Update available" },
    ],
  },
  {
    id: "host",
    label: "Window",
    hint: "The desktop app draws its own title bar, so the window's buttons come first in it.",
    group: "scenario",
    options: [
      { value: "browser", label: "Browser" },
      { value: "app", label: "Desktop app" },
    ],
  },

  // ---- CRM, shown while it or its settings are open ----
  {
    id: "crmData",
    label: "Records",
    group: "crm",
    options: [
      { value: "months", label: "Six months in" },
      { value: "imported", label: "Just imported" },
      { value: "empty", label: "Empty" },
    ],
  },
  {
    id: "crmRecord",
    label: "Record page",
    group: "crm",
    options: [
      { value: "left", label: "Details left" },
      { value: "right", label: "Details right" },
      { value: "middle", label: "Conversation in the middle" },
    ],
  },
  {
    id: "crmViews",
    label: "Saved views",
    group: "crm",
    options: [
      { value: "menu", label: "Menu beside the title" },
      { value: "tabs", label: "Tabs over the table" },
      { value: "pages", label: "In the page list" },
    ],
  },
  {
    id: "crmCard",
    label: "Deal card",
    group: "crm",
    options: [
      { value: "calm", label: "Calm" },
      { value: "full", label: "Full" },
    ],
  },
  {
    id: "crmMail",
    label: "Mailbox",
    group: "crm",
    options: [
      { value: "connected", label: "Connected" },
      { value: "lost", label: "Permission lost" },
      { value: "off", label: "Not connected" },
      { value: "unset", label: "Google app not set up" },
    ],
  },
  {
    id: "crmConnections",
    label: "Where connections are",
    group: "crm",
    options: [
      { value: "places", label: "You and Workspace" },
      { value: "page", label: "One page" },
      { value: "blocks", label: "In each block" },
    ],
  },
  {
    id: "crmSearch",
    label: "Search inside the CRM",
    group: "crm",
    options: [
      { value: "chip", label: "Chip in the field" },
      { value: "line", label: "Line of places under it" },
      { value: "switch", label: "Switch at the end" },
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
      { value: "system", label: "System" },
    ],
  },
  {
    id: "domain",
    label: "Address",
    group: "scenario",
    options: [
      { value: "own", label: "Own domain" },
      { value: "ip", label: "IP address" },
      { value: "local", label: "This machine" },
    ],
  },
  {
    id: "role",
    label: "You are",
    hint: "The Owner here also administers the instance. An Admin manages the workspace, and an Editor and a Viewer only use it. A new Owner was just handed it.",
    group: "scenario",
    options: [
      { value: "owner", label: "Owner" },
      { value: "admin", label: "Admin" },
      { value: "editor", label: "Editor" },
      { value: "viewer", label: "Viewer" },
      { value: "handed", label: "New Owner" },
    ],
  },
  {
    id: "pages",
    label: "Settings and Get started",
    hint: "Next is what the workspace polish builds. Later adds what waits for native blocks or V2.",
    group: "scenario",
    options: [
      { value: "next", label: "Next" },
      { value: "later", label: "Later too" },
    ],
  },
  {
    id: "version",
    label: "Version",
    hint: "What an administrator sees under Snowblocks instance.",
    group: "scenario",
    options: [
      { value: "current", label: "Up to date" },
      { value: "new", label: "Update available" },
      { value: "failed", label: "Update failed" },
      { value: "docker", label: "Docker Compose" },
    ],
  },
  {
    id: "login",
    label: "Sign-in (V2)",
    hint: "A code and Google come in V2. Until then there is only the password.",
    group: "scenario",
    options: [
      { value: "password", label: "Password" },
      { value: "code", label: "With a code" },
      { value: "google", label: "With Google" },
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

const darkSystem = matchMedia("(prefers-color-scheme: dark)");
const onSystemTheme = (changed: () => void) => {
  darkSystem.addEventListener("change", changed);
  return () => darkSystem.removeEventListener("change", changed);
};

/** Whether the app is dark now. "System" follows the machine. */
export function useDark(): boolean {
  const theme = useTweak("theme");
  const system = useSyncExternalStore(onSystemTheme, () => darkSystem.matches);
  return theme === "dark" || (theme === "system" && system);
}

/** Tweaks that apply to a shell, in panel order. */
export function tweaksFor(shell: ShellId): TweakDef[] {
  return TWEAKS.filter((tweak) => tweak.shells === undefined || tweak.shells.includes(shell));
}

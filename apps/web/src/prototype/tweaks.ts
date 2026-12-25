// PROTOTYPE ONLY. Four questions are open, and the group "decide" has a tweak for each. The shell
// and its design are decided, so everything else only changes what you look at: the workspace, the
// connection, the window, the device, and the two choices a person has in Settings, which are the
// theme and the look. Each is mirrored to the URL. The first option is the default unless
// defaultValue is set.
import { useSyncExternalStore } from "react";

import { store, useProto, type ShellId } from "./state";

export type TweakOption = {
  value: string;
  label: string;
  /** Where the option comes from or why it is here. Shown while it is selected. */
  hint?: string;
};
export type TweakGroup = "decide" | "scenario" | "frame";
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
  // ---- To decide ----
  {
    id: "logos",
    label: "Logo size",
    hint: "In all three windows. A smaller logo makes a smaller window.",
    group: "decide",
    options: [
      { value: "large", label: "Large", hint: "40px, as large as a tile in the rail." },
      { value: "medium", label: "Medium", hint: "32px, with the same columns closer together." },
      { value: "small", label: "Small", hint: "24px, with the name beside the logo." },
    ],
  },
  {
    id: "words",
    label: "Text under native blocks",
    hint: "In Choose your blocks, the first step of Get started.",
    group: "decide",
    options: [
      { value: "yes", label: "Yes", hint: "A few words on what each block does." },
      { value: "no", label: "No", hint: "The icon and the name say it alone." },
    ],
  },
  {
    id: "sections",
    label: "Sections in Add a block",
    hint: "For the Owner and Admins. An Editor and a Viewer add apps only, so they see no sections.",
    group: "decide",
    options: [
      { value: "headings", label: "Headings", hint: "Everything in one scroll." },
      { value: "tabs", label: "Tabs", hint: "One kind at a time. Search still finds them all." },
      {
        value: "beside",
        label: "Side by side",
        hint: "Blocks say what they do on the left. Apps are known by their logo, on the right.",
      },
    ],
  },
  {
    id: "apps",
    label: "Amount of apps",
    hint: "Search and Add your own app cover the rest.",
    group: "decide",
    options: [
      { value: "full", label: "Full, 35", hint: "Two to seven apps for every job." },
      { value: "medium", label: "Medium, 24", hint: "The well-known ones for every job." },
    ],
  },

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
      { value: "external", label: "External only" },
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
    label: "After a save went wrong",
    group: "scenario",
    options: [
      { value: "none", label: "Nothing" },
      { value: "refused", label: "Not saved" },
      { value: "unknown", label: "Not confirmed" },
      { value: "rail", label: "Rail" },
      { value: "restored", label: "Restored" },
      { value: "old", label: "Old server" },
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
    id: "login",
    label: "Sign-in",
    hint: "What the administrator turned on. The screens change with it.",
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

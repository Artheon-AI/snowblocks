// PROTOTYPE ONLY. The shell and its design are decided, except for the size of the rail, which is
// the one tweak in the "open" group. The rest is what to look at: the workspace, the connection,
// the window, the device and the theme. Each is mirrored to the URL. The first option is the default unless defaultValue is set.
import { store, useProto, type ShellId } from "./state";

export type TweakOption = {
  value: string;
  label: string;
  /** Where the option comes from or why it is here. Shown while it is selected. The smoke script
      measures the "Fits N blocks" of a rail size and fails when it is wrong. */
  hint?: string;
};
export type TweakGroup = "open" | "scenario" | "frame";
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
  // ---- Open: still to be decided. The measures are in theme.css, section 6b. ----
  {
    id: "rail",
    label: "Rail size",
    hint: "The counts are for a window 900px high, with no folders open. A phone keeps today's size.",
    group: "open",
    options: [
      {
        value: "today",
        label: "Today, 72",
        hint: "The size so far, and Discord's. Rail 72, tile 40, glyph 18, gap 8. Fits 13 blocks.",
      },
      {
        value: "trim",
        label: "Trim, 56",
        hint: "HighLevel's rail width and spacing with our painted tiles. Rail 56, tile 32, glyph 16, gap 4. Fits 19 blocks.",
      },
      {
        value: "square-48",
        label: "Square, 48",
        hint: "Rail as wide as the title bar is high, with both at 48. Tiles match the tabs at 32, and every margin is 8. Glyph 18, gap 8. Fits 17 blocks.",
      },
      {
        value: "square-40",
        label: "Square, 40",
        hint: "Rail as wide as today's title bar is high. Tiles match the tabs: 28 with the same corner. Rail 40, glyph 16, gap 4. Fits 22 blocks.",
      },
      {
        value: "small",
        label: "Small, 40",
        hint: "The smallest painted tile, with the sheet's 8 beside it. The bar is 40 too. Rail 40, tile 24, glyph 14, gap 4. Fits 25 blocks.",
      },
      {
        value: "icons",
        label: "Icons, 40",
        hint: "HighLevel's idea: coloured icons with no tile, and only the open block is painted. The bar is 40 too. Rail 40, row 28, glyph 18, no gap. Fits 25 blocks.",
      },
    ],
  },

  // ---- Scenario ----
  {
    id: "scenario",
    label: "Workspace",
    group: "scenario",
    options: [
      { value: "mix", label: "Six months in" },
      { value: "many", label: "Many blocks" },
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

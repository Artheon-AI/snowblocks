// PROTOTYPE ONLY. Every choice the prototype lets you flip live. The first option is the default unless defaultValue is set.
import { store, useProto, type ShellId } from "./state";

export type TweakOption = {
  value: string;
  label: string;
  /** Where the option comes from or why it is here. Shown while it is selected. */
  hint?: string;
};
export type TweakGroup = "home" | "scenario" | "frame";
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
  // ---- Home ----
  {
    id: "home-greeting",
    label: "The greeting",
    hint: "Home opens on one human line. Click the greeting in the prototype to see the next one.",
    group: "home",
    options: [
      {
        value: "rotating",
        label: "A new line each visit",
        hint: "Claude's home page: a small pool of lines for the hour and the weekday, some with your name and some without. It reads as a person, not a template.",
      },
      {
        value: "time",
        label: "By time of day",
        hint: "Notion's Home and most products: good morning, afternoon or evening, and your name.",
      },
      {
        value: "same",
        label: "Always the same",
        hint: "One line that never changes. Nothing to get wrong at 3 in the morning.",
      },
    ],
  },
  {
    id: "home-type",
    label: "How the greeting is set",
    group: "home",
    options: [
      {
        value: "large",
        label: "Large and light",
        hint: "Bigger and lighter: the one thing on the page that is allowed to be large.",
      },
      {
        value: "serif",
        label: "Large serif",
        hint: "Claude sets its greeting in a serif. It is the only serif in the product.",
      },
      {
        value: "plain",
        label: "Small and bold",
        hint: "The size of a page title, as in the last round.",
      },
    ],
  },
  {
    id: "home-blocks-many",
    label: "When there are many blocks",
    hint: "The rail already lists every block, so Home does not have to. Choose A lot of blocks under Workspace to see this on a wide screen.",
    group: "home",
    options: [
      {
        value: "two",
        label: "Two rows, then More",
        hint: "Google's shortcuts and a phone's home screen: the shelf stops at two rows. The last tile says how many are left and opens the rest in place.",
      },
      {
        value: "one",
        label: "One row, then More",
        hint: "A dock: one line under the recents. Home stays the same height whatever the workspace holds.",
      },
      {
        value: "all",
        label: "Every block",
        hint: "As in the last round: nothing is hidden, and the shelf grows with the workspace.",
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
      { value: "native", label: "Native only" },
      { value: "external", label: "External only" },
      { value: "many", label: "A lot of blocks" },
      { value: "one", label: "One block" },
      { value: "first", label: "First visit" },
    ],
  },
  {
    id: "time",
    label: "Time of day",
    hint: "Only the greeting follows it.",
    group: "scenario",
    options: [
      { value: "morning", label: "Morning" },
      { value: "afternoon", label: "Afternoon" },
      { value: "evening", label: "Evening" },
      { value: "night", label: "Night" },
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

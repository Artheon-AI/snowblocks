// PROTOTYPE ONLY. Every choice the prototype lets you flip live. The first option is the default unless defaultValue is set.
import { store, useProto, type ShellId } from "./state";

export type TweakOption = {
  value: string;
  label: string;
  /** Where the option comes from or why it is here. Shown while it is selected. */
  hint?: string;
};
export type TweakGroup = "home" | "phone" | "scenario" | "frame";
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
    id: "home-field",
    label: "The search field",
    hint: "Search stands where the agent's composer goes later.",
    group: "home",
    options: [
      { value: "pill", label: "A pill", hint: "Google's field: one line, fully rounded." },
      {
        value: "box",
        label: "A box",
        hint: "Claude's composer, one line tall: squarer and a little taller, the shape a composer can grow from.",
      },
    ],
  },
  {
    id: "search-from-home",
    label: "Clicking the field",
    hint: "Home's field keeps no results of its own. Search always opens in its window.",
    group: "home",
    options: [
      {
        value: "unfold",
        label: "It unfolds in place",
        hint: "Google's field and HubSpot's Find in HubSpot: the results grow out of the field you clicked. The window opens exactly over the field and its preview folds out to the right.",
      },
      {
        value: "window",
        label: "The usual window",
        hint: "Notion and Linear: the same window as ⌘K, in the same place, wherever you opened it from.",
      },
    ],
  },
  {
    id: "home-recents",
    label: "Recently visited",
    group: "home",
    options: [
      {
        value: "row",
        label: "One row of cards",
        hint: "Claude's recent artifacts: three cards and a link to the rest.",
      },
      { value: "grid", label: "Six cards", hint: "Notion's Home, as in the last round." },
      { value: "rows", label: "Rows", hint: "Linear: a plain list, one line each." },
    ],
  },
  {
    id: "home-blocks",
    label: "Your blocks on Home",
    hint: "The rail shows a block's name only on hover. Home can be where you read them.",
    group: "home",
    options: [
      {
        value: "named",
        label: "Icons with names",
        hint: "Google's shortcuts. A count marks a block that needs you.",
      },
      {
        value: "icons",
        label: "Icons only",
        hint: "A dock: the name shows on hover, as in the rail.",
      },
    ],
  },
  {
    id: "home-blocks-place",
    label: "Where the blocks sit",
    group: "home",
    options: [
      {
        value: "apart",
        label: "Apart, under a hairline",
        hint: "Centred under a rule with no label, so they read as a shelf and not as a third section.",
      },
      {
        value: "foot",
        label: "At the foot of the page",
        hint: "A dock at the bottom edge, as far from search as the page allows.",
      },
      {
        value: "under",
        label: "Under the recents",
        hint: "A labelled section in the same column, as in the last round.",
      },
    ],
  },
  {
    id: "home-place",
    label: "Where it sits",
    group: "home",
    options: [
      {
        value: "middle",
        label: "In the middle",
        hint: "Claude and Google: the page hangs a little above the centre.",
      },
      { value: "top", label: "Near the top", hint: "Notion: the page reads from the top." },
    ],
  },

  // ---- Phone ----
  {
    id: "phone-nav",
    label: "Getting around on a phone",
    hint: "Home and Inbox have no page list, so a drawer made one up for them. These forms do not need to.",
    group: "phone",
    options: [
      {
        value: "stack",
        label: "Rail beside the list",
        hint: "Discord's phone app: the rail stays on screen beside Home, Inbox and a block's pages. Picking a page slides it over the top, and Back returns to the rail.",
      },
      {
        value: "bar",
        label: "The same, with a bottom bar",
        hint: "Discord's phone app since 2023 adds a bottom bar (Home, Notifications, You) that hides inside a channel. Here it holds Home, Inbox, Search and You.",
      },
      {
        value: "drawer",
        label: "A drawer",
        hint: "Slack's and Linear's phone apps, and the last round: the page fills the screen and navigation slides in. On Home and Inbox the drawer is the rail alone.",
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

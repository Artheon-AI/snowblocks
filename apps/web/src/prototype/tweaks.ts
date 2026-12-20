// PROTOTYPE ONLY. Every choice the prototype lets you flip live. The first option is the default unless defaultValue is set.
import { store, useProto, type ShellId } from "./state";

export type TweakOption = {
  value: string;
  label: string;
  /** Where the option comes from or why it is here. Shown while it is selected. */
  hint?: string;
};
export type TweakGroup = "home" | "search" | "settings" | "scenario" | "frame";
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
    id: "home-hello",
    label: "Top of Home",
    hint: "Home is one quiet column. An agent is going to live here later.",
    group: "home",
    options: [
      { value: "greeting", label: "A greeting", hint: "Notion's Home opens on a greeting." },
      {
        value: "mark",
        label: "The workspace",
        hint: "Where Google's page has its logo: the workspace's mark and name.",
      },
      { value: "none", label: "Nothing", hint: "The page starts with what you can do on it." },
    ],
  },
  {
    id: "home-line",
    label: "Line under it",
    hint: "The sentence about what needs you is gone: the Inbox tile and the block icons carry those counts.",
    group: "home",
    options: [
      { value: "none", label: "Nothing" },
      { value: "date", label: "The date" },
      {
        value: "agent",
        label: "Your agent",
        hint: "Ours: with the account shrunk to an avatar, this is where you see that your agent is connected. It opens the agent's settings.",
      },
      {
        value: "keys",
        label: "A shortcut hint",
        hint: "Discord's quick switcher ends on a Protip. One hint for the keys worth knowing.",
      },
    ],
  },
  {
    id: "home-search",
    label: "Search on Home",
    hint: "The title bar already has a search button. A field here marks the spot the agent's composer takes later.",
    group: "home",
    options: [
      { value: "off", label: "None" },
      {
        value: "on",
        label: "A field",
        hint: "Google's page and Wavebox's Home: a field in the middle. Typing in it opens ⌘K with what you typed.",
      },
    ],
  },
  {
    id: "home-recents",
    label: "Recently visited",
    group: "home",
    options: [
      {
        value: "cards",
        label: "Cards",
        hint: "Notion's Home: a card for each thing you opened last.",
      },
      { value: "rows", label: "Rows", hint: "Linear: a plain list, one line each." },
      {
        value: "off",
        label: "None",
        hint: "With a search field this is Google's page: search and your blocks.",
      },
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
        hint: "Google's shortcuts and a phone's home screen. A count marks a block that needs you.",
      },
      {
        value: "icons",
        label: "Icons only",
        hint: "A dock: the name shows on hover, as in the rail.",
      },
      { value: "chips", label: "Chips", hint: "Ours: each block as a small pill with its name." },
      { value: "off", label: "None", hint: "The rail is two centimetres to the left." },
    ],
  },
  {
    id: "home-place",
    label: "Where it sits",
    group: "home",
    options: [
      { value: "top", label: "Near the top", hint: "Notion: the page reads from the top." },
      {
        value: "middle",
        label: "In the middle",
        hint: "Google: the page hangs a little above the centre.",
      },
    ],
  },
  {
    id: "home-tabs",
    label: "Numbers and activity",
    hint: "The dashboards the earlier rounds had on Home.",
    group: "home",
    options: [
      {
        value: "off",
        label: "Not on Home",
        hint: "Numbers stay inside the block they belong to.",
      },
      {
        value: "on",
        label: "Behind tabs",
        hint: "Discord's Friends tabs: Home opens on the quiet view, with Numbers and Activity one click away.",
      },
    ],
  },
  {
    id: "home-list",
    label: "Home's list",
    hint: "Discord gives direct messages a list of their own. Home has nothing to list yet.",
    group: "home",
    options: [
      { value: "off", label: "None", hint: "Home takes the full width." },
      {
        value: "sessions",
        label: "Agent sessions",
        hint: "A look ahead: once an agent lives on Home, its sessions sit where Discord lists conversations. Not in V1.",
      },
    ],
  },
  {
    id: "onboarding",
    label: "Get started",
    hint: "Where the first-run checklist lives after the workspace is named.",
    group: "home",
    options: [
      {
        value: "page",
        label: "Its own tile",
        hint: "A tile under Inbox until you finish or skip. HubSpot keeps its setup guide as a place of its own.",
      },
      {
        value: "home",
        label: "On Home",
        hint: "Attio and Notion: the checklist is Home until it is done.",
      },
      {
        value: "widget",
        label: "Card above your account",
        hint: "A small progress card above your account that follows you around. On Home and Inbox it is a tile above your avatar.",
      },
      {
        value: "steps",
        label: "Guided steps first",
        hint: "One step at a time straight after naming the workspace, then the tile.",
      },
    ],
  },

  // ---- Search and commands ----
  {
    id: "palette",
    label: "⌘K is",
    hint: "What opens on ⌘K and the search button. Each form follows one mapped product.",
    group: "search",
    options: [
      {
        value: "mixed",
        label: "One list of everything",
        hint: "Attio: one palette holds places, records and actions together. It lists everything before you type.",
      },
      {
        value: "switcher",
        label: "Quick switcher",
        hint: "Discord: for going places only. It opens on where you were and what needs you, ranks one flat list, and a first character narrows it: * blocks, # pages, @ records, ! workspaces.",
      },
      {
        value: "tabs",
        label: "Tabs by kind",
        hint: "n8n's command bar and HighLevel's global search: a tab for each kind under the field, with counts, and Tab moves between them.",
      },
      {
        value: "preview",
        label: "Search with a preview",
        hint: "Notion: a wide window with filter chips, two-line results and the highlighted one previewed beside the list. It finds things and runs no commands.",
      },
      {
        value: "context",
        label: "Commands for what is open",
        hint: "Linear: ⌘K acts on the record or page in front of you, and a command can ask a second question. Search becomes its own window on / and the search button.",
      },
    ],
  },
  {
    id: "palette-ask",
    label: "Asking your agent from search",
    hint: "V1 has no agent inside Snowblocks, so asking copies the question for your own agent.",
    group: "search",
    options: [
      {
        value: "off",
        label: "Not from here",
        hint: "HubSpot, HighLevel and Linear keep the assistant apart from search.",
      },
      {
        value: "row",
        label: "Tab hands the query over",
        hint: 'Attio: Tab sends what you typed to Ask Attio. Notion\'s field reads "Search or ask". With tabs by kind it becomes an Ask tab, as in n8n.',
      },
    ],
  },
  {
    id: "quick-create",
    label: "Creating a record",
    hint: 'Where "new company" or "new deal" starts when you are not in that block.',
    group: "search",
    options: [
      {
        value: "palette",
        label: "A command in ⌘K",
        hint: "Attio and Linear: creating is a command like any other.",
      },
      {
        value: "button",
        label: "A button beside search",
        hint: "HighLevel's lightning button and HubSpot's + sit beside search and create a record without opening its block. Desktop only.",
      },
    ],
  },

  // ---- Settings ----
  {
    id: "settings-nav",
    defaultValue: "scopes",
    label: "Settings navigation",
    hint: "You, this workspace and the instance: how they share one window.",
    group: "settings",
    options: [
      { value: "grouped", label: "One list, grouped" },
      {
        value: "scopes",
        label: "Scope switch",
        hint: "Discord keeps User Settings and Server Settings apart. You enter the scope you came from.",
      },
      { value: "index", label: "Index of cards" },
      { value: "split", label: "Separate entries" },
    ],
  },
  {
    id: "settings-form",
    label: "Settings page layout",
    group: "settings",
    options: [
      { value: "rows", label: "Rows" },
      { value: "cards", label: "Cards" },
      { value: "split", label: "Label and field columns" },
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

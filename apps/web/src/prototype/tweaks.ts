// PROTOTYPE ONLY. Every choice the prototype lets you flip live. The first option is the default unless defaultValue is set.
import { store, useProto, type ShellId } from "./state";

export type TweakOption = {
  value: string;
  label: string;
  /** Where the option comes from or why it is here. Shown while it is selected. */
  hint?: string;
};
export type TweakGroup = "home" | "search" | "shell" | "settings" | "scenario" | "frame";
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
    id: "home",
    label: "Home shows",
    hint: "Home will host an agent later. Until then it should stay out of the way.",
    group: "home",
    options: [
      {
        value: "line",
        label: "One line",
        hint: "Ours: the date, one sentence on what needs you and what is next, and where you left off. Nothing to read past.",
      },
      {
        value: "search",
        label: "Search and blocks",
        hint: "Wavebox's Home and a browser's new tab: a search field with your blocks under it, by name.",
      },
      {
        value: "blank",
        label: "Empty desk",
        hint: "Ours, after an editor with no file open: the workspace mark and the keys worth knowing.",
      },
      {
        value: "ask",
        label: "Composer",
        hint: "Attio's Home puts Ask Attio first and Linear opens a new workspace on its agent composer. In V1 this hands a prompt to your own agent; later the agent answers here.",
      },
      {
        value: "recents",
        label: "Greeting and recents",
        hint: "Notion's Home: a greeting, what you opened last and what is coming up.",
      },
      {
        value: "work",
        label: "My work",
        hint: "Linear lands you on a plain list of your work, not a dashboard: what needs you, today, and what you left open.",
      },
      {
        value: "active",
        label: "Active now",
        hint: "Discord's Friends page and its Active Now column: your agent, your automations and your team, and what each is doing.",
      },
      {
        value: "blocks",
        label: "Block table",
        hint: "n8n's Overview and HighLevel's dashboard, cut down: one row per block with the one number it would lead with. The most this page should ever hold.",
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
        hint: "A small progress card in the bottom-left corner that follows you around.",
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

  // ---- The frame ----
  {
    id: "account-bare",
    label: "Your account on Home and Inbox",
    hint: "The account sits under a block's pages. Home and Inbox have no page list.",
    group: "shell",
    options: [
      {
        value: "card",
        label: "Card in the same corner",
        hint: "It stays where it was, as a card over the corner of the page.",
      },
      {
        value: "rail",
        label: "Avatar in the rail",
        hint: "Linear and Slack: it shrinks to an avatar at the foot of the rail.",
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

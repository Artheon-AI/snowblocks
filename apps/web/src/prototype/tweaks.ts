// PROTOTYPE ONLY. Every choice the prototype lets you flip live. The first option is the default unless defaultValue is set.
import { store, useProto, type ShellId } from "./state";

export type TweakOption = {
  value: string;
  label: string;
  /** Where the option comes from or why it is here. Shown while it is selected. */
  hint?: string;
};
export type TweakGroup = "rail" | "panel" | "titlebar" | "list" | "pages" | "scenario" | "frame";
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
    name: "Rail, pages and a floating panel",
    like: "Discord",
    idea: "Blocks stand where Discord puts servers, a block's pages where it puts channels, and Home where it puts direct messages.",
  },
];

export const TWEAKS: TweakDef[] = [
  // ---- The rail of blocks ----
  {
    id: "rail-top",
    label: "Top of the rail",
    hint: "What sits in the top-left corner, above the blocks.",
    group: "rail",
    options: [
      {
        value: "workspace",
        label: "Workspace mark",
        hint: "Discord's logo tile: it takes you Home and carries the count of what is waiting. Here the mark is the workspace, so the corner also says which business you are in.",
      },
      {
        value: "home",
        label: "Home icon",
        hint: "A plain Home tile. The workspace then needs another place to show itself.",
      },
      {
        value: "none",
        label: "Nothing",
        hint: "Blocks start at the top. Home becomes a pinned first tab (or a button beside Back and Forward when tabs are off).",
      },
    ],
  },
  {
    id: "ws-menu",
    label: "Workspace switcher opens from",
    hint: "Discord has no level above servers. Every GTM tool we mapped has one.",
    group: "rail",
    options: [
      {
        value: "header",
        label: "Home's header",
        hint: "Discord's server header: the name with a chevron at the top of the page list. Blocks get the same header with their own menu.",
      },
      {
        value: "corner",
        label: "Top-left corner",
        hint: 'Linear, Attio, HighLevel, Notion: the corner is the switcher. Home moves to the tile below it, and its header becomes Discord\'s "Find or start a conversation" button.',
      },
      {
        value: "panel",
        label: "Bottom panel",
        hint: "One menu for everything, opened from the bottom left. Discord keeps Switch Accounts in the same place.",
      },
    ],
  },
  {
    id: "rail-groups",
    label: "Blocks in the rail",
    hint: "Drag a block to reorder it, or drop it onto another to make a folder. Right-click has Move to for the same without dragging.",
    group: "rail",
    options: [
      { value: "flat", label: "One list" },
      {
        value: "dividers",
        label: "Dividers",
        hint: "A short rule wherever the kind of block changes, like the rule under Discord's Home button.",
      },
      {
        value: "folders",
        label: "Folders",
        hint: "Discord's server folders: a tile of four small icons that opens in place into a tinted column. Right-click one to name and colour it.",
      },
    ],
  },
  {
    id: "rail-labels",
    label: "Names under the tiles",
    hint: "Discord servers have artwork. Blocks have simple glyphs, which are harder to tell apart.",
    group: "rail",
    options: [
      { value: "off", label: "Hover only" },
      { value: "on", label: "Always", hint: "Slack and Teams label their rail." },
    ],
  },
  {
    id: "tile-fill",
    label: "Tile colour",
    group: "rail",
    options: [
      { value: "tint", label: "Tinted" },
      { value: "solid", label: "Solid", hint: "Closest to a Discord server without artwork." },
      { value: "plain", label: "Neutral", hint: "Colour only marks the block you are in." },
    ],
  },
  {
    id: "ext-click",
    label: "Clicking an external block",
    hint: "Stripe, Linear and Notion open outside Snowblocks. Discord has nothing like them.",
    group: "rail",
    options: [
      {
        value: "open",
        label: "Opens it outside",
        hint: "The tile is a launcher. You stay where you were.",
      },
      {
        value: "select",
        label: "Selects it first",
        hint: "Every tile behaves the same: it shows the connection and an Open button.",
      },
    ],
  },

  // ---- The bottom-left panel ----
  {
    id: "panel",
    label: "Bottom panel",
    hint: "How your account sits against the two lists above it.",
    group: "panel",
    options: [
      {
        value: "float",
        label: "Floating card",
        hint: "Discord today: one card, 8px in from the edges, across the rail and the page list. Both lists fade out as they reach it and end with room for the last item to clear it.",
      },
      {
        value: "glass",
        label: "Glass card",
        hint: "The same card, see-through, so the last blocks show faintly behind it.",
      },
      {
        value: "docked",
        label: "Fixed bar",
        hint: "A bar across both columns. The lists and their scrollbars end above it.",
      },
      {
        value: "list",
        label: "Under the pages",
        hint: "Discord before its 2025 refresh, Slack: the rail runs the full height and the account sits under the page list.",
      },
      {
        value: "rail",
        label: "Foot of the rail",
        hint: "Linear, Slack: only an avatar, at the bottom of the rail. The page list keeps the full height.",
      },
      {
        value: "none",
        label: "In the title bar",
        hint: "HighLevel, Attio: the account is top-right and the left side is all navigation.",
      },
    ],
  },

  // ---- The title bar ----
  {
    id: "tabs",
    label: "Tabs",
    group: "titlebar",
    options: [
      {
        value: "workspace",
        label: "Tabs",
        hint: "Not in the Discord web app we mapped, so these follow a browser: ⌘-click anything to open it in a new tab, and each tab keeps its own history.",
      },
      {
        value: "off",
        label: "Place name",
        hint: "Discord's web app: a slim bar with the name of the place in the centre. Each block reopens on its last page, which does most of what tabs would.",
      },
    ],
  },
  {
    id: "search-at",
    label: "Search",
    hint: "⌘K opens it wherever the button is.",
    group: "titlebar",
    options: [
      {
        value: "titlebar",
        label: "Title bar button",
        hint: "A magnifier beside Back and Forward, where a browser keeps its controls.",
      },
      {
        value: "list",
        label: "Top of the page list",
        hint: 'Discord\'s "Find or start a conversation": a field above the pages. Discord shows it on Home only; here every block gets one, scoped to that block.',
      },
      {
        value: "header",
        label: "Page header",
        hint: "Discord's channel search: a short field at the top right of the page.",
      },
    ],
  },
  {
    id: "inbox-tray",
    label: "Inbox in the title bar",
    hint: "Approvals, replies and failed runs from every block, one click away wherever you are.",
    group: "titlebar",
    options: [
      {
        value: "on",
        label: "Tray",
        hint: "Discord: an Inbox button at the top right opens a short list over the page, and each row jumps to its source.",
      },
      { value: "off", label: "None", hint: "The Inbox is a page only." },
    ],
  },
  {
    id: "inbox-at",
    label: "Inbox page lives",
    hint: "The full Inbox: a list with the open item beside it.",
    group: "titlebar",
    options: [
      {
        value: "home",
        label: "Under Home",
        hint: "Where Discord puts Friends: a row at the top of Home's list, with a count.",
      },
      {
        value: "rail",
        label: "Its own rail tile",
        hint: "Slack's Activity: a tile of its own under Home.",
      },
      { value: "panel", label: "Bottom panel button" },
    ],
  },

  // ---- The page list and the frame ----
  {
    id: "page-groups",
    label: "Pages in a block",
    group: "list",
    options: [
      { value: "flat", label: "One list" },
      {
        value: "categories",
        label: "Categories",
        hint: "Discord's channel categories: a small heading that folds its pages away.",
      },
    ],
  },
  {
    id: "page-views",
    label: "Saved views",
    hint: "Attio has lists, HighLevel smart lists. A chat app has no such thing.",
    group: "list",
    options: [
      {
        value: "under",
        label: "Under the open page",
        hint: "Drawn the way Discord hangs threads under a channel, on a connector line.",
      },
      { value: "none", label: "Not in the list", hint: "Views stay inside the page." },
    ],
  },
  {
    id: "list-hide",
    label: "Hiding the page list",
    hint: "Chat fits a narrow column. A pipeline or a wide table wants the room.",
    group: "list",
    options: [
      {
        value: "toggle",
        label: "Can be hidden",
        hint: "A button in the page header, or ⌘B. HighLevel and Attio collapse their sidebars.",
      },
      {
        value: "never",
        label: "Always there",
        hint: "Discord: the list never hides, even in a 500px window. You can only drag its edge.",
      },
    ],
  },
  {
    id: "frame",
    label: "Frame",
    group: "list",
    options: [
      {
        value: "sheet",
        label: "One sheet",
        hint: "Discord: the rail and the page list share one surface. A hairline and a rounded top-left corner mark the list off, and the page is one step lighter.",
      },
      {
        value: "inset",
        label: "Inset page",
        hint: "Linear: only the page is a rounded card. The page list sits on the frame.",
      },
      { value: "flat", label: "Flat", hint: "Plain columns divided by lines." },
    ],
  },
  {
    id: "page-icons",
    label: "Page icons",
    group: "list",
    options: [
      { value: "on", label: "Show", hint: "Discord marks every channel with its type." },
      { value: "off", label: "Hide" },
    ],
  },

  // ---- Pages the shell owns ----
  {
    id: "home-shape",
    label: "Home's views",
    group: "pages",
    options: [
      {
        value: "tabs",
        label: "Tabs in the header",
        hint: "Discord's Friends page: Online, All, Pending beside the title.",
      },
      { value: "one", label: "One view", hint: "Pick which with the next tweak." },
    ],
  },
  {
    id: "home",
    label: "Home opens on",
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
    id: "home-aside",
    label: "Happening now",
    hint: "What your agent, your automations and your team are doing right now.",
    group: "pages",
    options: [
      {
        value: "on",
        label: "Panel beside Home",
        hint: "Discord's Active Now panel, pointed at work instead of games.",
      },
      { value: "off", label: "None" },
    ],
  },
  {
    id: "settings-open",
    label: "Settings open",
    group: "pages",
    options: [
      {
        value: "window",
        label: "In a window",
        hint: "Discord's User Settings, Notion: a window over the dimmed app, so you never lose your place.",
      },
      {
        value: "layer",
        label: "Full screen",
        hint: "Discord's Server Settings: a layer over the whole window with its own Esc button. Still not a page, so Back does not pass through it.",
      },
      {
        value: "page",
        label: "As a page",
        hint: "Linear, Attio, HighLevel: settings take over the page and get their own history entry.",
      },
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
      { value: "widget", label: "Card in the page list" },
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

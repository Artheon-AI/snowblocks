// PROTOTYPE ONLY. Synthetic data. Nobody and nothing here is real.
// The same data feeds every shell so the shells can be compared on the same working day.
import {
  BookOpen,
  CalendarClock,
  ChartColumn,
  ClipboardList,
  Contact,
  FileSignature,
  FolderKanban,
  Globe,
  LifeBuoy,
  Megaphone,
  PenLine,
  Phone,
  Radar,
  Receipt,
  ScrollText,
  Send,
  Star,
  Telescope,
  Ticket,
  TrendingUp,
  UserSearch,
  Workflow,
  type LucideIcon,
} from "lucide-react";

export type BlockKind = "native" | "external" | "custom" | "community";

/** A page of a block. `under` is an optional plain heading the block files the page under. */
export type Section = { id: string; name: string; count?: number; under?: string };

export type Block = {
  id: string;
  name: string;
  kind: BlockKind;
  /** Lucide icon for native and custom blocks. External blocks draw a lettermark. */
  icon?: LucideIcon;
  /** Hue of the block's tile, 0 to 360. */
  hue: number;
  /** Navigation group. Grouping changes presentation only. */
  group: string;
  about: string;
  sections: Section[];
  unread?: number;
  /** External blocks: the app this row stands for. */
  external?: {
    vendor: string;
    host: string;
    account: string;
    status: "connected" | "expired" | "not-connected";
    /** True when a connection lets Snowblocks search and peek this app's records. */
    suppliesData: boolean;
    phoneApp: boolean;
  };
  /** Custom and community blocks: who built it. */
  author?: string;
};

export type Instance = {
  id: string;
  name: string;
  host: string;
  kind: "server" | "local";
  account: { name: string; email: string; initials: string };
  status: "online" | "signed-out";
  version: string;
};

export type Workspace = {
  id: string;
  name: string;
  /** Two letters for the avatar. */
  short: string;
  hue: number;
  instance: string;
  role: "Owner" | "Admin" | "Member";
  members: number;
  about: string;
};

export type Person = { id: string; name: string; initials: string; role: string; email: string };

export type RecordItem = {
  /** "type:id", unique within a workspace. */
  ref: string;
  ws: string;
  block: string;
  section: string;
  type: string;
  title: string;
  subtitle: string;
  fields: [label: string, value: string][];
  /** Refs of related records, often in other blocks. */
  links: string[];
  /** Short note shown in lists. */
  status?: string;
  owner?: string;
  updated: string;
};

export type InboxKind =
  | "approval"
  | "question"
  | "credentials"
  | "connection"
  | "reply"
  | "mention"
  | "meeting"
  | "change"
  | "automation"
  | "system";

export type InboxItem = {
  id: string;
  ws: string;
  kind: InboxKind;
  /** True for the pinned "Needs you" section. */
  needsYou: boolean;
  /** Block id the item comes from, or "shell". */
  block: string;
  from: { type: "automation" | "person" | "block" | "instance"; name: string };
  title: string;
  summary: string;
  body: string[];
  when: string;
  day: "Today" | "Yesterday" | "Earlier this week";
  unread: boolean;
  record?: string;
  /** Batched updates from one automation, newest first. */
  updates?: { when: string; text: string }[];
  /** Choices for a question. */
  options?: string[];
  severity?: "info" | "warning" | "critical";
};

export type ActivityItem = {
  id: string;
  ws: string;
  who: { type: "person" | "agent" | "automation"; name: string };
  text: string;
  record?: string;
  block: string;
  when: string;
};

export type ResumeItem = {
  ws: string;
  at: string;
  peek?: string;
  title: string;
  where: string;
  note: string;
  when: string;
};

// ---------------------------------------------------------------- people

export const ME: Person = {
  id: "mara",
  name: "Mara Voss",
  initials: "MV",
  role: "Founder",
  email: "mara@tidewater.example",
};

export const PEOPLE: Person[] = [
  ME,
  {
    id: "jonas",
    name: "Jonas Reiter",
    initials: "JR",
    role: "Sales",
    email: "jonas@tidewater.example",
  },
  {
    id: "priya",
    name: "Priya Nair",
    initials: "PN",
    role: "Operations",
    email: "priya@tidewater.example",
  },
  {
    id: "teo",
    name: "Teo Almeida",
    initials: "TA",
    role: "Contractor",
    email: "teo@almeida.example",
  },
];

/** The person's own agent, connected through Snowblocks MCP. Not part of Snowblocks. */
export const AGENT = { name: "Claude Code", connected: "3 weeks ago", lastSeen: "12 min ago" };

// ---------------------------------------------------------------- instances and workspaces

export const INSTANCES: Instance[] = [
  {
    id: "tidewater",
    name: "Tidewater server",
    host: "blocks.tidewater.example",
    kind: "server",
    account: { name: "Mara Voss", email: "mara@tidewater.example", initials: "MV" },
    status: "online",
    version: "1.0.3",
  },
  {
    id: "local",
    name: "This computer",
    host: "localhost",
    kind: "local",
    account: { name: "Mara", email: "local account", initials: "M" },
    status: "online",
    version: "1.0.3",
  },
  {
    id: "glasswing",
    name: "Glasswing Collective",
    host: "snow.glasswing.example",
    kind: "server",
    account: { name: "Mara Voss", email: "mara.voss@glasswing.example", initials: "MV" },
    status: "signed-out",
    version: "1.0.1",
  },
];

export const WORKSPACES: Workspace[] = [
  {
    id: "labs",
    name: "Tidewater Labs",
    short: "TL",
    hue: 255,
    instance: "tidewater",
    role: "Owner",
    members: 3,
    about: "The software business. Sells a scheduling product to logistics teams.",
  },
  {
    id: "advisory",
    name: "Tidewater Advisory",
    short: "TA",
    hue: 25,
    instance: "tidewater",
    role: "Owner",
    members: 2,
    about: "The consulting business. Retainers with a handful of clients.",
  },
  {
    id: "sandbox",
    name: "Sandbox",
    short: "SB",
    hue: 150,
    instance: "local",
    role: "Owner",
    members: 1,
    about: "A scratch workspace on this computer.",
  },
  {
    id: "glasswing",
    name: "Glasswing Collective",
    short: "GC",
    hue: 320,
    instance: "glasswing",
    role: "Member",
    members: 14,
    about: "A founders' community. You are a member, not an admin.",
  },
];

// ---------------------------------------------------------------- blocks

const GTM = "Go-to-market";
const OPS = "Operations";
const APPS = "Your apps";
const BUILT = "Built for you";

/** Every native block Snowblocks ships, whether or not a workspace has added it. */
export const NATIVE_BLOCKS: Record<string, Block> = {
  leads: {
    id: "leads",
    name: "Leads",
    kind: "native",
    icon: Telescope,
    hue: 200,
    group: GTM,
    about: "Find, research and qualify prospects.",
    sections: [
      { id: "prospects", name: "Prospects", count: 148 },
      { id: "lists", name: "Lists", count: 6 },
      { id: "research", name: "Research", under: "Sources" },
      { id: "imports", name: "Imports", under: "Sources" },
    ],
    unread: 12,
  },
  outreach: {
    id: "outreach",
    name: "Outreach",
    kind: "native",
    icon: Send,
    hue: 275,
    group: GTM,
    about: "Start conversations and follow up across email, phone and social.",
    sections: [
      { id: "sequences", name: "Sequences", count: 4 },
      { id: "replies", name: "Replies", count: 3 },
      { id: "calls", name: "Calls" },
      { id: "templates", name: "Templates" },
    ],
    unread: 3,
  },
  crm: {
    id: "crm",
    name: "CRM",
    kind: "native",
    icon: Contact,
    hue: 255,
    group: GTM,
    about: "Relationships, open deals and customer follow-ups.",
    sections: [
      { id: "companies", name: "Companies", count: 86 },
      { id: "people", name: "People", count: 214 },
      { id: "deals", name: "Deals", count: 17 },
      { id: "tasks", name: "Tasks", count: 5 },
    ],
  },
  booking: {
    id: "booking",
    name: "Booking",
    kind: "native",
    icon: CalendarClock,
    hue: 165,
    group: GTM,
    about: "Share availability and schedule meetings.",
    sections: [
      { id: "calendar", name: "Calendar" },
      { id: "types", name: "Meeting types", count: 3, under: "Setup" },
      { id: "availability", name: "Availability", under: "Setup" },
    ],
  },
  content: {
    id: "content",
    name: "Content",
    kind: "native",
    icon: PenLine,
    hue: 20,
    group: GTM,
    about: "Plan, publish and measure organic content.",
    sections: [
      { id: "calendar", name: "Calendar" },
      { id: "drafts", name: "Drafts", count: 4 },
      { id: "published", name: "Published" },
      { id: "results", name: "Results" },
    ],
  },
  advertising: {
    id: "advertising",
    name: "Advertising",
    kind: "native",
    icon: Megaphone,
    hue: 345,
    group: GTM,
    about: "Paid campaigns, budgets and results across ad platforms.",
    sections: [
      { id: "campaigns", name: "Campaigns" },
      { id: "budgets", name: "Budgets" },
      { id: "results", name: "Results" },
    ],
  },
  knowledge: {
    id: "knowledge",
    name: "Knowledge",
    kind: "native",
    icon: BookOpen,
    hue: 95,
    group: OPS,
    about: "Company guidance and decisions, with links to their sources.",
    sections: [
      { id: "guides", name: "Guides", count: 23 },
      { id: "decisions", name: "Decisions", count: 41 },
      { id: "sources", name: "Sources" },
    ],
  },
  projects: {
    id: "projects",
    name: "Projects",
    kind: "native",
    icon: FolderKanban,
    hue: 225,
    group: OPS,
    about: "Coordinate work on a product, a client or an initiative.",
    sections: [
      { id: "active", name: "Active", count: 5 },
      { id: "mine", name: "My work", count: 9 },
      { id: "roadmap", name: "Roadmap" },
    ],
  },
  automations: {
    id: "automations",
    name: "Automations",
    kind: "native",
    icon: Workflow,
    hue: 50,
    group: OPS,
    about: "Repeatable work that runs on a schedule, an event or on request.",
    sections: [
      { id: "all", name: "Automations", count: 7 },
      { id: "runs", name: "Runs" },
      { id: "approvals", name: "Approvals", count: 2 },
    ],
    unread: 2,
  },
};

function externalBlock(
  id: string,
  name: string,
  hue: number,
  about: string,
  host: string,
  options: Partial<NonNullable<Block["external"]>> & { group?: string } = {},
): Block {
  return {
    id,
    name,
    kind: "external",
    hue,
    group: options.group ?? APPS,
    about,
    sections: [],
    external: {
      vendor: name,
      host,
      account: options.account ?? "mara@tidewater.example",
      status: options.status ?? "connected",
      suppliesData: options.suppliesData ?? false,
      phoneApp: options.phoneApp ?? true,
    },
  };
}

/** Third-party apps a workspace can add as external blocks. */
export const EXTERNAL_APPS: Record<string, Block> = {
  stripe: externalBlock("stripe", "Stripe", 250, "Payments and invoices.", "dashboard.stripe.com", {
    status: "expired",
    suppliesData: true,
  }),
  linear: externalBlock("linear", "Linear", 235, "Product issues and cycles.", "linear.app", {
    suppliesData: true,
  }),
  notion: externalBlock("notion", "Notion", 0, "Docs and wikis.", "notion.so"),
  attio: externalBlock("attio", "Attio", 215, "Your CRM.", "app.attio.com", {
    suppliesData: true,
    group: GTM,
  }),
  apollo: externalBlock("apollo", "Apollo", 45, "Prospect database.", "app.apollo.io", {
    group: GTM,
    phoneApp: false,
  }),
  instantly: externalBlock("instantly", "Instantly", 205, "Cold email.", "app.instantly.ai", {
    group: GTM,
    status: "not-connected",
    phoneApp: false,
  }),
  calendly: externalBlock("calendly", "Calendly", 220, "Scheduling links.", "calendly.com", {
    group: GTM,
  }),
  xero: externalBlock("xero", "Xero", 190, "Accounting.", "go.xero.com"),
  gcal: externalBlock("gcal", "Google Calendar", 140, "Calendar.", "calendar.google.com"),
  hubspot: externalBlock("hubspot", "HubSpot", 15, "CRM and marketing.", "app.hubspot.com", {
    group: GTM,
  }),
  slack: externalBlock("slack", "Slack", 300, "Team chat.", "app.slack.com"),
};

/** Blocks built by someone other than Snowblocks. */
export const CUSTOM_BLOCKS: Record<string, Block> = {
  "renewal-radar": {
    id: "renewal-radar",
    name: "Renewal radar",
    kind: "custom",
    icon: Radar,
    hue: 300,
    group: BUILT,
    about: "Which customers renew in the next 90 days, and how healthy they look.",
    sections: [
      { id: "radar", name: "Radar" },
      { id: "rules", name: "Rules" },
    ],
    author: "Built by Priya Nair for this workspace",
  },
  "investor-updates": {
    id: "investor-updates",
    name: "Investor updates",
    kind: "community",
    icon: ScrollText,
    hue: 80,
    group: BUILT,
    about: "Draft a monthly update from CRM, Projects and Stripe numbers.",
    sections: [
      { id: "updates", name: "Updates" },
      { id: "recipients", name: "Recipients" },
    ],
    author: "Community plugin by fernhollow",
  },
};

/** Blocks only the "Many blocks" workspace has, to judge a full rail. They have no screens. */
const more = (
  id: string,
  name: string,
  icon: LucideIcon,
  hue: number,
  about: string,
  sections: string[],
  unread = 0,
): Block => ({
  id,
  name,
  kind: "custom",
  icon,
  hue,
  group: BUILT,
  about,
  sections: sections.map((section) => ({ id: section.toLowerCase(), name: section })),
  ...(unread > 0 ? { unread } : {}),
  author: "Built by Priya Nair for this workspace",
});
const MORE_BLOCKS: Record<string, Block> = Object.fromEntries(
  [
    more("website", "Website", Globe, 200, "Pages, forms and visits.", ["Pages", "Visits"]),
    more("events", "Events", Ticket, 292, "Webinars and who signed up.", ["Upcoming", "Past"], 2),
    more("reviews", "Reviews", Star, 84, "What customers say in public.", ["New", "Answered"]),
    more("phone", "Phone", Phone, 152, "Calls, recordings and numbers.", ["Calls", "Numbers"], 1),
    more("proposals", "Proposals", FileSignature, 27, "Offers sent and signed.", [
      "Open",
      "Signed",
    ]),
    more("support", "Support", LifeBuoy, 345, "Customer questions.", ["Open", "Solved"], 5),
    more("invoices", "Invoices", Receipt, 152, "What is owed and paid.", ["Unpaid", "Paid"]),
    more("forecast", "Forecast", TrendingUp, 27, "Cash for the next quarter.", ["Cash", "Plans"]),
    more("reports", "Reports", ChartColumn, 250, "Numbers across blocks.", ["Weekly", "Saved"]),
    more("forms", "Forms", ClipboardList, 200, "Surveys and intake forms.", ["Forms", "Answers"]),
    more("hiring", "Hiring", UserSearch, 50, "Roles and candidates.", ["Roles", "Candidates"], 3),
  ].map((block) => [block.id, block]),
);

const pick = (source: Record<string, Block>, ids: string[]): Block[] =>
  ids.flatMap((id) => (source[id] ? [source[id]] : []));

const LABS_NATIVE = pick(NATIVE_BLOCKS, [
  "leads",
  "outreach",
  "crm",
  "booking",
  "content",
  "knowledge",
  "projects",
  "automations",
]);

/** A year or two in: 29 blocks, some of them filed in folders (see `startingRail`). */
const LABS_MANY = pick({ ...NATIVE_BLOCKS, ...EXTERNAL_APPS, ...CUSTOM_BLOCKS, ...MORE_BLOCKS }, [
  "leads",
  "outreach",
  "crm",
  "booking",
  "content",
  "advertising",
  "website",
  "events",
  "reviews",
  "phone",
  "proposals",
  "support",
  "invoices",
  "stripe",
  "xero",
  "forecast",
  "knowledge",
  "projects",
  "automations",
  "linear",
  "notion",
  "slack",
  "gcal",
  "reports",
  "forms",
  "renewal-radar",
  "investor-updates",
  "hiring",
  "calendly",
]);

/** Blocks per workspace. "labs" changes with the scenario tweak; see `blocksFor`. */
const WORKSPACE_BLOCKS: Record<string, Block[]> = {
  labs: [
    ...LABS_NATIVE,
    ...pick(EXTERNAL_APPS, ["stripe", "linear", "notion"]),
    ...pick(CUSTOM_BLOCKS, ["renewal-radar", "investor-updates"]),
  ],
  advisory: [
    { ...(NATIVE_BLOCKS.crm as Block), sections: advisoryCrmSections() },
    ...pick(NATIVE_BLOCKS, ["booking", "projects", "knowledge", "automations"]).map(quiet),
    ...pick(EXTERNAL_APPS, ["xero", "gcal"]),
  ],
  sandbox: pick(NATIVE_BLOCKS, ["knowledge", "projects"]).map(quiet),
  glasswing: [],
};

/** The smaller workspaces have little in them, so their sections carry no counts. */
function quiet(block: Block): Block {
  const { unread: _unread, ...rest } = block;
  return { ...rest, sections: block.sections.map(({ id, name }) => ({ id, name })) };
}

function advisoryCrmSections(): Section[] {
  return [
    { id: "companies", name: "Companies", count: 11 },
    { id: "people", name: "People", count: 29 },
    { id: "deals", name: "Deals", count: 4 },
    { id: "tasks", name: "Tasks", count: 2 },
  ];
}

/** The blocks a workspace shows under a scenario. Only "labs" changes with the scenario. */
export function blocksFor(ws: string, scenario: string, added: string[] = []): Block[] {
  let blocks = WORKSPACE_BLOCKS[ws] ?? [];
  if (ws === "labs") {
    if (scenario === "native") blocks = LABS_NATIVE;
    if (scenario === "many") blocks = LABS_MANY;
    if (scenario === "external") {
      blocks = pick(EXTERNAL_APPS, [
        "attio",
        "apollo",
        "instantly",
        "calendly",
        "notion",
        "linear",
        "stripe",
      ]);
    }
    if (scenario === "one") blocks = pick(NATIVE_BLOCKS, ["crm"]);
    if (scenario === "first") blocks = [];
  }
  const extra = added
    .filter((id) => !blocks.some((block) => block.id === id))
    .flatMap((id) => NATIVE_BLOCKS[id] ?? EXTERNAL_APPS[id] ?? CUSTOM_BLOCKS[id] ?? []);
  return [...blocks, ...extra];
}

/** Everything that can be added, for the block catalogue. */
export const CATALOGUE: Block[] = [
  ...Object.values(NATIVE_BLOCKS),
  ...Object.values(EXTERNAL_APPS),
  ...Object.values(CUSTOM_BLOCKS),
];

export const KIND_LABEL: Record<BlockKind, string> = {
  native: "Native",
  external: "External",
  custom: "Custom",
  community: "Community",
};

// ---------------------------------------------------------------- records

const rec = (
  ws: string,
  block: string,
  section: string,
  type: string,
  id: string,
  title: string,
  subtitle: string,
  fields: [string, string][],
  links: string[] = [],
  extra: Partial<RecordItem> = {},
): RecordItem => ({
  ref: `${type}:${id}`,
  ws,
  block,
  section,
  type,
  title,
  subtitle,
  fields,
  links,
  updated: "2 days ago",
  ...extra,
});

export const RECORDS: RecordItem[] = [
  // ---- Tidewater Labs: CRM companies
  rec(
    "labs",
    "crm",
    "companies",
    "company",
    "halden",
    "Halden Robotics",
    "Warehouse automation, Rotterdam",
    [
      ["Stage", "Pilot proposed"],
      ["Owner", "Mara Voss"],
      ["Employees", "120"],
      ["Website", "halden-robotics.example"],
      ["Last contact", "Yesterday, call with Ines"],
      ["Next step", "Send pilot terms by Friday"],
    ],
    [
      "person:ines",
      "person:ruben",
      "deal:halden-pilot",
      "lead:ines",
      "sequence:pilot",
      "meeting:halden-intro",
      "project:halden-onboarding",
      "doc:pricing",
    ],
    { status: "Pilot proposed", owner: "mara", updated: "Yesterday" },
  ),
  rec(
    "labs",
    "crm",
    "companies",
    "company",
    "northgate",
    "Northgate Freight",
    "Regional haulage, Leeds",
    [
      ["Stage", "Customer"],
      ["Owner", "Jonas Reiter"],
      ["Employees", "340"],
      ["Plan", "Team, 40 seats"],
      ["Renewal", "14 March"],
    ],
    ["person:dalia", "deal:northgate-expansion", "invoice:northgate-0412"],
    { status: "Customer", owner: "jonas", updated: "3 days ago" },
  ),
  rec(
    "labs",
    "crm",
    "companies",
    "company",
    "kestrel",
    "Kestrel Payments",
    "Fintech, Lisbon",
    [
      ["Stage", "Qualified"],
      ["Owner", "Mara Voss"],
      ["Employees", "45"],
      ["Source", "Leads, seed-stage fintech list"],
    ],
    ["person:tomas", "lead:tomas", "sequence:fintech"],
    { status: "Qualified", owner: "mara", updated: "Today" },
  ),
  rec(
    "labs",
    "crm",
    "companies",
    "company",
    "lumen",
    "Lumen & Rye",
    "Bakery chain, Copenhagen",
    [
      ["Stage", "Negotiation"],
      ["Owner", "Jonas Reiter"],
      ["Employees", "210"],
    ],
    ["deal:lumen-annual"],
    { status: "Negotiation", owner: "jonas", updated: "Today" },
  ),
  rec(
    "labs",
    "crm",
    "companies",
    "company",
    "brightwater",
    "Brightwater Health",
    "Clinics, Dublin",
    [
      ["Stage", "Customer"],
      ["Owner", "Priya Nair"],
      ["Renewal", "2 February"],
    ],
    [],
    { status: "Customer", owner: "priya", updated: "Last week" },
  ),
  rec(
    "labs",
    "crm",
    "companies",
    "company",
    "osprey",
    "Osprey Analytics",
    "Data consultancy, Berlin",
    [
      ["Stage", "Lead"],
      ["Owner", "Mara Voss"],
    ],
    [],
    { status: "Lead", owner: "mara", updated: "Last week" },
  ),
  rec(
    "labs",
    "crm",
    "companies",
    "company",
    "marlow",
    "Marlow Studio",
    "Design agency, Bristol",
    [
      ["Stage", "Lost"],
      ["Owner", "Jonas Reiter"],
    ],
    [],
    { status: "Lost", owner: "jonas", updated: "2 weeks ago" },
  ),
  // ---- people
  rec(
    "labs",
    "crm",
    "people",
    "person",
    "ines",
    "Ines Castell",
    "Head of Operations, Halden Robotics",
    [
      ["Email", "ines@halden-robotics.example"],
      ["Phone", "+31 20 555 0142"],
      ["Company", "Halden Robotics"],
    ],
    ["company:halden", "lead:ines", "meeting:halden-intro"],
  ),
  rec(
    "labs",
    "crm",
    "people",
    "person",
    "ruben",
    "Ruben de Wit",
    "Finance lead, Halden Robotics",
    [
      ["Email", "ruben@halden-robotics.example"],
      ["Company", "Halden Robotics"],
    ],
    ["company:halden"],
  ),
  rec(
    "labs",
    "crm",
    "people",
    "person",
    "dalia",
    "Dalia Okonkwo",
    "COO, Northgate Freight",
    [
      ["Email", "dalia@northgate.example"],
      ["Company", "Northgate Freight"],
    ],
    ["company:northgate"],
  ),
  rec(
    "labs",
    "crm",
    "people",
    "person",
    "tomas",
    "Tomás Ferreira",
    "Co-founder, Kestrel Payments",
    [
      ["Email", "tomas@kestrel.example"],
      ["Company", "Kestrel Payments"],
    ],
    ["company:kestrel", "lead:tomas"],
  ),
  // ---- deals
  rec(
    "labs",
    "crm",
    "deals",
    "deal",
    "halden-pilot",
    "Halden Robotics, pilot",
    "Proposal sent, €18,000",
    [
      ["Stage", "Proposal"],
      ["Value", "€18,000"],
      ["Close date", "20 January"],
      ["Owner", "Mara Voss"],
    ],
    ["company:halden", "person:ines"],
    { status: "Proposal", owner: "mara", updated: "Yesterday" },
  ),
  rec(
    "labs",
    "crm",
    "deals",
    "deal",
    "northgate-expansion",
    "Northgate Freight, 20 more seats",
    "Negotiation, €9,600",
    [
      ["Stage", "Negotiation"],
      ["Value", "€9,600"],
      ["Owner", "Jonas Reiter"],
    ],
    ["company:northgate"],
    { status: "Negotiation", owner: "jonas" },
  ),
  rec(
    "labs",
    "crm",
    "deals",
    "deal",
    "lumen-annual",
    "Lumen & Rye, annual plan",
    "Negotiation, €24,000",
    [
      ["Stage", "Negotiation"],
      ["Value", "€24,000"],
      ["Owner", "Jonas Reiter"],
    ],
    ["company:lumen"],
    { status: "Negotiation", owner: "jonas", updated: "Today" },
  ),
  // ---- leads
  rec(
    "labs",
    "leads",
    "prospects",
    "lead",
    "ines",
    "Ines Castell",
    "Head of Operations, Halden Robotics",
    [
      ["Fit", "Strong, 92"],
      ["List", "Warehouse operators, Benelux"],
      ["Signal", "Hiring three shift planners"],
      ["Status", "In CRM"],
    ],
    ["company:halden", "sequence:pilot"],
    { status: "In CRM", updated: "Yesterday" },
  ),
  rec(
    "labs",
    "leads",
    "prospects",
    "lead",
    "tomas",
    "Tomás Ferreira",
    "Co-founder, Kestrel Payments",
    [
      ["Fit", "Good, 78"],
      ["List", "Seed-stage fintech"],
      ["Signal", "Raised a seed round in November"],
      ["Status", "Replied"],
    ],
    ["company:kestrel", "sequence:fintech"],
    { status: "Replied", updated: "Today" },
  ),
  rec(
    "labs",
    "leads",
    "prospects",
    "lead",
    "sofie",
    "Sofie Lindahl",
    "Operations manager, Vintergatan Logistik",
    [
      ["Fit", "Strong, 88"],
      ["List", "Warehouse operators, Nordics"],
      ["Status", "To review"],
    ],
    [],
    { status: "To review", updated: "Today" },
  ),
  rec(
    "labs",
    "leads",
    "prospects",
    "lead",
    "arjun",
    "Arjun Mehta",
    "VP Supply chain, Corvid Foods",
    [
      ["Fit", "Good, 74"],
      ["List", "Food distribution, UK"],
      ["Status", "To review"],
    ],
    [],
    { status: "To review", updated: "Today" },
  ),
  rec(
    "labs",
    "leads",
    "prospects",
    "lead",
    "greta",
    "Greta Holm",
    "Founder, Pilotfish Couriers",
    [
      ["Fit", "Weak, 41"],
      ["List", "Seed-stage fintech"],
      ["Status", "To review"],
    ],
    [],
    { status: "To review", updated: "Yesterday" },
  ),
  // ---- outreach, booking, projects, knowledge, automations
  rec(
    "labs",
    "outreach",
    "sequences",
    "sequence",
    "pilot",
    "Pilot follow-up",
    "3 steps, 18 people, 44% reply rate",
    [
      ["Status", "Running"],
      ["Steps", "Email, call, email"],
      ["Enrolled", "18"],
      ["Replied", "8"],
    ],
    ["lead:ines", "company:halden"],
    { status: "Running" },
  ),
  rec(
    "labs",
    "outreach",
    "sequences",
    "sequence",
    "fintech",
    "Seed-stage fintech intro",
    "4 steps, 42 people, 12% reply rate",
    [
      ["Status", "Waiting for approval"],
      ["Steps", "Email, LinkedIn, email, call"],
      ["Enrolled", "42"],
      ["Replied", "5"],
    ],
    ["lead:tomas", "company:kestrel", "automation:weekly-follow-up"],
    { status: "Waiting for approval", updated: "Today" },
  ),
  rec(
    "labs",
    "booking",
    "calendar",
    "meeting",
    "halden-intro",
    "Pilot terms with Ines Castell",
    "Today 14:30, 30 minutes, video",
    [
      ["When", "Today 14:30 to 15:00"],
      ["With", "Ines Castell, Ruben de Wit"],
      ["Type", "Pilot review"],
    ],
    ["person:ines", "company:halden", "deal:halden-pilot"],
    { status: "Today 14:30", updated: "Today" },
  ),
  rec(
    "labs",
    "projects",
    "active",
    "project",
    "halden-onboarding",
    "Halden pilot onboarding",
    "6 of 14 tasks done, due 31 January",
    [
      ["Status", "On track"],
      ["Lead", "Priya Nair"],
      ["Due", "31 January"],
    ],
    ["company:halden"],
    { status: "On track", owner: "priya" },
  ),
  rec(
    "labs",
    "knowledge",
    "guides",
    "doc",
    "pricing",
    "Pricing and discount guide",
    "Guide, updated by Priya last week",
    [
      ["Kind", "Guide"],
      ["Owner", "Priya Nair"],
      ["Sources", "4 linked decisions"],
    ],
    [],
    { owner: "priya", updated: "Last week" },
  ),
  rec(
    "labs",
    "automations",
    "all",
    "automation",
    "weekly-follow-up",
    "Weekly follow-up",
    "Every Monday 09:00, asks before sending",
    [
      ["Trigger", "Every Monday 09:00"],
      ["Acts in", "Outreach, CRM"],
      ["Asks you", "Before sending more than 20 emails"],
      ["Last run", "Today 09:00, waiting for approval"],
    ],
    ["sequence:fintech"],
    { status: "Waiting for you", updated: "Today" },
  ),
  rec(
    "labs",
    "automations",
    "all",
    "automation",
    "nightly-enrichment",
    "Nightly enrichment",
    "Every night 02:00",
    [
      ["Trigger", "Every night 02:00"],
      ["Acts in", "Leads"],
      ["Last run", "Today 02:00, 38 enriched, 2 failed"],
    ],
    [],
    { status: "Ran today", updated: "Today" },
  ),
  // External data that a connection supplies. Drawn by Snowblocks, opened in the app.
  rec(
    "labs",
    "stripe",
    "",
    "invoice",
    "northgate-0412",
    "Invoice 0412, Northgate Freight",
    "€3,200, paid 2 December",
    [
      ["Amount", "€3,200"],
      ["Status", "Paid"],
      ["Paid", "2 December"],
    ],
    ["company:northgate"],
    { status: "Paid" },
  ),

  // ---- Tidewater Advisory: a second CRM with a confusingly similar client
  rec(
    "advisory",
    "crm",
    "companies",
    "company",
    "halden-group",
    "Halden Group",
    "Holding company, Rotterdam",
    [
      ["Stage", "Retainer"],
      ["Owner", "Mara Voss"],
      ["Retainer", "€4,500 a month"],
      ["Next review", "15 January"],
    ],
    ["person:anneke", "deal:halden-retainer", "project:halden-ops-review"],
    { status: "Retainer", owner: "mara", updated: "Today" },
  ),
  rec(
    "advisory",
    "crm",
    "companies",
    "company",
    "pembroke",
    "Pembroke Legal",
    "Law firm, London",
    [
      ["Stage", "Proposal"],
      ["Owner", "Mara Voss"],
    ],
    ["deal:pembroke-audit"],
    { status: "Proposal", owner: "mara", updated: "Yesterday" },
  ),
  rec(
    "advisory",
    "crm",
    "companies",
    "company",
    "sable",
    "Sable & Stone",
    "Architects, Antwerp",
    [
      ["Stage", "Retainer"],
      ["Owner", "Teo Almeida"],
    ],
    [],
    { status: "Retainer", owner: "teo", updated: "Last week" },
  ),
  rec(
    "advisory",
    "crm",
    "people",
    "person",
    "anneke",
    "Anneke Vos",
    "Group COO, Halden Group",
    [
      ["Email", "anneke@halden-group.example"],
      ["Company", "Halden Group"],
    ],
    ["company:halden-group"],
  ),
  rec(
    "advisory",
    "crm",
    "deals",
    "deal",
    "halden-retainer",
    "Halden Group, 2027 retainer",
    "Renewal, €54,000",
    [
      ["Stage", "Renewal"],
      ["Value", "€54,000"],
    ],
    ["company:halden-group"],
    { status: "Renewal", owner: "mara", updated: "Today" },
  ),
  rec(
    "advisory",
    "crm",
    "deals",
    "deal",
    "pembroke-audit",
    "Pembroke Legal, operations audit",
    "Proposal, €12,000",
    [
      ["Stage", "Proposal"],
      ["Value", "€12,000"],
    ],
    ["company:pembroke"],
    { status: "Proposal", owner: "mara" },
  ),
  rec(
    "advisory",
    "projects",
    "active",
    "project",
    "halden-ops-review",
    "Halden Group operations review",
    "Week 3 of 6",
    [
      ["Status", "On track"],
      ["Lead", "Mara Voss"],
    ],
    ["company:halden-group"],
    { status: "On track", owner: "mara" },
  ),
];

export function findRecord(ws: string, ref: string): RecordItem | undefined {
  return RECORDS.find((record) => record.ws === ws && record.ref === ref);
}

export function recordsIn(ws: string, block: string, section?: string): RecordItem[] {
  return RECORDS.filter(
    (record) =>
      record.ws === ws &&
      record.block === block &&
      (section === undefined || record.section === section),
  );
}

// ---------------------------------------------------------------- inbox

export const INBOX: InboxItem[] = [
  {
    id: "n-approve-followups",
    ws: "labs",
    kind: "approval",
    needsYou: true,
    block: "automations",
    from: { type: "automation", name: "Weekly follow-up" },
    title: "Send 42 follow-ups in Seed-stage fintech intro?",
    summary: "The automation wants to send step 2 to 42 people. It asks above 20.",
    body: [
      "Weekly follow-up prepared step 2 of Seed-stage fintech intro for 42 people who have not replied.",
      "Three people were left out because they replied this morning. Two addresses bounced last week and were removed.",
    ],
    when: "09:02",
    day: "Today",
    unread: true,
    record: "sequence:fintech",
    severity: "warning",
  },
  {
    id: "n-question-halden",
    ws: "labs",
    kind: "question",
    needsYou: true,
    block: "automations",
    from: { type: "automation", name: "New lead research" },
    title: "Two companies match Halden. Which one is this lead's?",
    summary: "Ines Castell could belong to Halden Robotics or Halden Group.",
    body: [
      "New lead research found two companies named Halden while filing Ines Castell.",
      "Halden Robotics is in this workspace's CRM. Halden Group is not in this workspace.",
    ],
    when: "08:40",
    day: "Today",
    unread: true,
    record: "lead:ines",
    options: ["Halden Robotics", "Halden Group", "Neither, leave unlinked"],
    severity: "info",
  },
  {
    id: "n-credentials-linkedin",
    ws: "labs",
    kind: "credentials",
    needsYou: true,
    block: "outreach",
    from: { type: "block", name: "Outreach" },
    title: "Sign in to LinkedIn again",
    summary: "LinkedIn steps are paused in 2 sequences until you sign in.",
    body: [
      "LinkedIn signed Outreach out on Tuesday. Steps that send a connection request or a message are paused.",
      "Email and call steps keep running.",
    ],
    when: "Tue",
    day: "Earlier this week",
    unread: false,
    severity: "warning",
  },
  {
    id: "n-connection-stripe",
    ws: "labs",
    kind: "connection",
    needsYou: true,
    block: "stripe",
    from: { type: "instance", name: "Connections" },
    title: "The Stripe connection expired",
    summary: "Invoices no longer show on company records. Stripe itself still opens.",
    body: [
      "Stripe access expired yesterday at 18:20. Until it is renewed, Snowblocks cannot show invoices on CRM records or include them in search.",
      "The Stripe block still opens Stripe in your browser.",
    ],
    when: "Yesterday",
    day: "Yesterday",
    unread: false,
    severity: "critical",
  },
  {
    id: "n-reply-tomas",
    ws: "labs",
    kind: "reply",
    needsYou: false,
    block: "outreach",
    from: { type: "person", name: "Tomás Ferreira" },
    title: "Tomás Ferreira replied to Seed-stage fintech intro",
    summary: "“Timing is good. Can you show me how shift swaps work on Thursday?”",
    body: [
      "Timing is good. We are redoing rosters in January anyway.",
      "Can you show me how shift swaps work on Thursday? Afternoon is best for me.",
    ],
    when: "10:14",
    day: "Today",
    unread: true,
    record: "lead:tomas",
  },
  {
    id: "n-meeting-halden",
    ws: "labs",
    kind: "meeting",
    needsYou: false,
    block: "booking",
    from: { type: "block", name: "Booking" },
    title: "Ruben de Wit joined today's pilot review",
    summary: "Today 14:30 with Ines Castell. Ruben was added by Ines.",
    body: ["Ines Castell added Ruben de Wit, finance lead, to Pilot terms at 14:30 today."],
    when: "09:31",
    day: "Today",
    unread: true,
    record: "meeting:halden-intro",
  },
  {
    id: "n-change-lumen",
    ws: "labs",
    kind: "change",
    needsYou: false,
    block: "crm",
    from: { type: "person", name: "Jonas Reiter" },
    title: "Jonas moved Lumen & Rye to Negotiation",
    summary: "Annual plan, €24,000. He left a note for you.",
    body: [
      "Jonas Reiter moved Lumen & Rye, annual plan from Proposal to Negotiation.",
      "Note: they want quarterly billing. Can we do that without changing the price?",
    ],
    when: "08:15",
    day: "Today",
    unread: false,
    record: "deal:lumen-annual",
  },
  {
    id: "n-auto-enrichment",
    ws: "labs",
    kind: "automation",
    needsYou: false,
    block: "automations",
    from: { type: "automation", name: "Nightly enrichment" },
    title: "Nightly enrichment",
    summary: "38 prospects enriched, 2 failed.",
    body: ["One row per automation. Open it to see each update from this run and earlier ones."],
    when: "02:04",
    day: "Today",
    unread: false,
    record: "automation:nightly-enrichment",
    updates: [
      { when: "Today 02:04", text: "Finished. 38 prospects enriched, 2 failed." },
      { when: "Today 02:03", text: "Could not find a website for Pilotfish Couriers." },
      { when: "Today 02:01", text: "Could not read the careers page for Corvid Foods." },
      { when: "Yesterday 02:05", text: "Finished. 41 prospects enriched." },
      { when: "Monday 02:04", text: "Finished. 29 prospects enriched, 1 failed." },
    ],
  },
  {
    id: "n-mention-pricing",
    ws: "labs",
    kind: "mention",
    needsYou: false,
    block: "knowledge",
    from: { type: "person", name: "Priya Nair" },
    title: "Priya mentioned you in Pricing and discount guide",
    summary: "“@Mara can we cap pilot discounts at 20%?”",
    body: ["@Mara can we cap pilot discounts at 20%? Halden asked for 30 and I would rather not."],
    when: "Yesterday",
    day: "Yesterday",
    unread: false,
    record: "doc:pricing",
  },
  {
    id: "n-auto-followup-done",
    ws: "labs",
    kind: "automation",
    needsYou: false,
    block: "automations",
    from: { type: "automation", name: "Weekly follow-up" },
    title: "Weekly follow-up",
    summary: "Last week: 31 sent, 6 replies.",
    body: ["One row per automation. Open it to see each update."],
    when: "Mon",
    day: "Earlier this week",
    unread: false,
    record: "automation:weekly-follow-up",
    updates: [
      { when: "Today 09:02", text: "Waiting for your approval to send 42 follow-ups." },
      { when: "Monday 09:06", text: "Sent 31 follow-ups after your approval." },
      { when: "Monday 09:01", text: "Asked for approval to send 31 follow-ups." },
    ],
  },
  {
    id: "n-system-update",
    ws: "labs",
    kind: "system",
    needsYou: false,
    block: "shell",
    from: { type: "instance", name: "Tidewater server" },
    title: "Snowblocks 1.0.3 is installed",
    summary: "The server updated itself on Monday night.",
    body: ["Tidewater server updated from 1.0.2 to 1.0.3 on Monday at 03:00. Nothing needs you."],
    when: "Mon",
    day: "Earlier this week",
    unread: false,
  },
  // ---- Advisory
  {
    id: "a-approve-invoice",
    ws: "advisory",
    kind: "approval",
    needsYou: true,
    block: "automations",
    from: { type: "automation", name: "Monthly retainer invoices" },
    title: "Send 3 retainer invoices for January?",
    summary: "Halden Group, Sable & Stone and one more. Total €11,700.",
    body: ["Monthly retainer invoices prepared three drafts in Xero for January."],
    when: "08:00",
    day: "Today",
    unread: true,
    record: "company:halden-group",
    severity: "warning",
  },
  {
    id: "a-change-pembroke",
    ws: "advisory",
    kind: "change",
    needsYou: false,
    block: "crm",
    from: { type: "person", name: "Teo Almeida" },
    title: "Teo added notes to Pembroke Legal",
    summary: "Call summary from Tuesday.",
    body: ["Teo Almeida added a call summary to Pembroke Legal."],
    when: "Yesterday",
    day: "Yesterday",
    unread: true,
    record: "company:pembroke",
  },
];

export const SIMULATED_ARRIVAL: InboxItem = {
  id: "n-sim-approval",
  ws: "labs",
  kind: "approval",
  needsYou: true,
  block: "automations",
  from: { type: "automation", name: "Meeting follow-up" },
  title: "Send the recap of today's call to Halden Robotics?",
  summary: "A draft recap for Ines Castell and Ruben de Wit is ready.",
  body: [
    "Meeting follow-up drafted a recap of Pilot terms with Ines Castell and attached the pilot terms.",
    "It asks before emailing anyone outside the workspace.",
  ],
  when: "Now",
  day: "Today",
  unread: true,
  record: "meeting:halden-intro",
  severity: "warning",
};

// ---------------------------------------------------------------- activity and resume

export const ACTIVITY: ActivityItem[] = [
  {
    id: "act-1",
    ws: "labs",
    who: { type: "agent", name: AGENT.name },
    text: "updated Next step on Halden Robotics",
    record: "company:halden",
    block: "crm",
    when: "12 min ago",
  },
  {
    id: "act-2",
    ws: "labs",
    who: { type: "agent", name: AGENT.name },
    text: "drafted a reply to Tomás Ferreira",
    record: "lead:tomas",
    block: "outreach",
    when: "14 min ago",
  },
  {
    id: "act-3",
    ws: "labs",
    who: { type: "person", name: "Jonas Reiter" },
    text: "moved Lumen & Rye to Negotiation",
    record: "deal:lumen-annual",
    block: "crm",
    when: "08:15",
  },
  {
    id: "act-4",
    ws: "labs",
    who: { type: "automation", name: "Weekly follow-up" },
    text: "is waiting for your approval",
    record: "sequence:fintech",
    block: "automations",
    when: "09:02",
  },
  {
    id: "act-5",
    ws: "labs",
    who: { type: "automation", name: "Nightly enrichment" },
    text: "enriched 38 prospects",
    block: "leads",
    when: "02:04",
  },
  {
    id: "act-6",
    ws: "labs",
    who: { type: "person", name: "Priya Nair" },
    text: "completed 2 tasks in Halden pilot onboarding",
    record: "project:halden-onboarding",
    block: "projects",
    when: "Yesterday",
  },
  {
    id: "act-7",
    ws: "labs",
    who: { type: "agent", name: AGENT.name },
    text: "added 6 prospects to Warehouse operators, Nordics",
    block: "leads",
    when: "Yesterday",
  },
  {
    id: "act-a1",
    ws: "advisory",
    who: { type: "person", name: "Teo Almeida" },
    text: "added notes to Pembroke Legal",
    record: "company:pembroke",
    block: "crm",
    when: "Yesterday",
  },
  {
    id: "act-a2",
    ws: "advisory",
    who: { type: "agent", name: AGENT.name },
    text: "prepared the agenda for the Halden Group review",
    record: "project:halden-ops-review",
    block: "projects",
    when: "Yesterday",
  },
];

/** Interrupted work, newest first. This is what "pick up where you left off" lists. */
export const RESUME: ResumeItem[] = [
  {
    ws: "labs",
    at: "b/leads/prospects",
    title: "Reviewing prospects",
    where: "Leads, Warehouse operators, Nordics",
    note: "12 of 30 reviewed",
    when: "20 min ago",
  },
  {
    ws: "labs",
    at: "b/outreach/replies",
    peek: "lead:tomas",
    title: "Reply to Tomás Ferreira",
    where: "Outreach, Replies",
    note: "Draft not sent",
    when: "1 hour ago",
  },
  {
    ws: "labs",
    at: "b/crm/companies",
    peek: "company:halden",
    title: "Halden Robotics",
    where: "CRM, Companies",
    note: "Pilot terms due Friday",
    when: "Yesterday",
  },
  {
    ws: "advisory",
    at: "b/crm/companies",
    peek: "company:halden-group",
    title: "Halden Group",
    where: "CRM, Companies",
    note: "Preparing the January review",
    when: "Yesterday",
  },
  {
    ws: "advisory",
    at: "b/projects/active",
    title: "Halden Group operations review",
    where: "Projects, Active",
    note: "Week 3 of 6",
    when: "2 days ago",
  },
];

/** Things pinned to navigation by the person. Pins can point into any block. */
export const PINNED: Record<string, { at: string; peek?: string; label: string; block: string }[]> =
  {
    labs: [
      { at: "b/crm/deals", label: "Deals closing this month", block: "crm" },
      { at: "b/crm/companies", peek: "company:halden", label: "Halden Robotics", block: "crm" },
      { at: "b/leads/lists", label: "Warehouse operators, Nordics", block: "leads" },
    ],
    advisory: [
      { at: "b/crm/companies", peek: "company:halden-group", label: "Halden Group", block: "crm" },
    ],
    sandbox: [],
    glasswing: [],
  };

/** Today's agenda in the main workspace, for Home. */
export const TODAY = [
  { time: "11:00", title: "Weekly pipeline with Jonas", where: "Projects", record: undefined },
  {
    time: "14:30",
    title: "Pilot terms with Ines Castell",
    where: "Booking",
    record: "meeting:halden-intro",
  },
  { time: "16:00", title: "Send pilot terms to Halden", where: "CRM", record: "company:halden" },
] as const;

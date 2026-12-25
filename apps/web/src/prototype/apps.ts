// PROTOTYPE ONLY. The third-party apps someone can add as an external block, by the job they do.
// Their logos are in logos/, where README.md lists where each one is from.

/** The jobs in the order the plus shows them. All but the last have a native block of that id. */
export const JOBS = [
  { id: "leads", name: "Leads" },
  { id: "outreach", name: "Outreach" },
  { id: "crm", name: "CRM" },
  { id: "booking", name: "Booking" },
  { id: "automations", name: "Automations" },
  { id: "advertising", name: "Advertising" },
  { id: "content", name: "Content" },
  { id: "knowledge", name: "Knowledge" },
  { id: "projects", name: "Projects" },
  { id: "everyday", name: "Everyday" },
] as const;
export type Job = (typeof JOBS)[number];
export type JobId = Job["id"];

/** The part of an address that differs for each customer. */
export type Ask = {
  /** What the vendor calls it. */
  label: string;
  placeholder: string;
  /** What follows it in the address. */
  after: string;
  hint: string;
  /** People also run the app on a server of their own, which has any address. */
  hosted?: true;
};

export type App = {
  id: string;
  name: string;
  /** What fits under a logo. */
  short?: string;
  job: JobId;
  about: string;
  /** Where it opens. Missing when it `ask`s for a part of the address. */
  url?: string;
  ask?: Ask;
  /** The smallest selection it is still in, see the "How many apps" tweak. */
  from: "short" | "medium" | "full";
  /** Other names people search for. */
  also?: string;
  /** The logo's file, and how much of the plate its square takes, so that all look one size. */
  logo: string;
  fit: number;
};

// A logo that fills its square looks larger than one with air in it, so each takes the share
// of the plate that makes them equal. Measured from what is drawn in each file.
export const SQUARE = 0.64;
const ROUND = 0.7;

export const APPS: App[] = [
  // ---- Leads
  {
    id: "apollo",
    name: "Apollo",
    job: "leads",
    about: "B2B contact database with prospecting tools",
    url: "https://app.apollo.io",
    from: "short",
    logo: "apollo.png",
    fit: SQUARE,
  },
  {
    id: "clay",
    name: "Clay",
    job: "leads",
    about: "Enriches and researches lead lists",
    url: "https://app.clay.com",
    from: "medium",
    logo: "clay.png",
    fit: 0.74,
  },
  {
    id: "linkedin-sales-navigator",
    name: "LinkedIn Sales Navigator",
    short: "Sales Nav",
    job: "leads",
    about: "LinkedIn’s prospect search for sellers",
    url: "https://www.linkedin.com/sales/home",
    from: "medium",
    logo: "linkedin-sales-navigator.png",
    fit: 1,
  },
  // ---- Outreach
  {
    id: "instantly",
    name: "Instantly",
    job: "outreach",
    about: "Cold email sending and warm-up",
    url: "https://app.instantly.ai",
    from: "short",
    logo: "instantly.png",
    fit: ROUND,
  },
  {
    id: "lemlist",
    name: "lemlist",
    job: "outreach",
    about: "Email and LinkedIn outreach sequences",
    url: "https://app.lemlist.com",
    from: "medium",
    logo: "lemlist.svg",
    fit: SQUARE,
  },
  {
    id: "heyreach",
    name: "HeyReach",
    job: "outreach",
    about: "LinkedIn outreach across many accounts",
    url: "https://app.heyreach.io",
    from: "full",
    logo: "heyreach.png",
    fit: SQUARE,
  },
  // ---- CRM
  {
    id: "attio",
    name: "Attio",
    job: "crm",
    about: "Flexible CRM popular with startups",
    url: "https://app.attio.com",
    from: "short",
    logo: "attio.png",
    fit: 1.04,
  },
  {
    id: "hubspot",
    name: "HubSpot",
    job: "crm",
    about: "CRM with marketing and sales tools",
    url: "https://app.hubspot.com",
    from: "short",
    logo: "hubspot.png",
    fit: SQUARE,
  },
  {
    id: "salesforce",
    name: "Salesforce",
    job: "crm",
    about: "The large, configurable enterprise CRM",
    url: "https://login.salesforce.com",
    from: "medium",
    also: "SFDC",
    logo: "salesforce.svg",
    fit: 0.78,
  },
  {
    id: "pipedrive",
    name: "Pipedrive",
    job: "crm",
    about: "Pipeline CRM for small sales teams",
    url: "https://app.pipedrive.com",
    from: "medium",
    logo: "pipedrive.png",
    fit: ROUND,
  },
  {
    id: "highlevel",
    name: "HighLevel",
    job: "crm",
    about: "Agency suite for CRM and marketing",
    url: "https://app.gohighlevel.com",
    from: "full",
    also: "GoHighLevel GHL",
    logo: "highlevel.png",
    fit: SQUARE,
  },
  {
    id: "twenty",
    name: "Twenty",
    job: "crm",
    about: "Open-source CRM, cloud or self-hosted",
    ask: {
      label: "Workspace",
      placeholder: "acme",
      after: ".twenty.com",
      hint: "The first part of the address you use for Twenty.",
      hosted: true,
    },
    from: "full",
    logo: "twenty.svg",
    fit: SQUARE,
  },
  // ---- Booking
  {
    id: "calendly",
    name: "Calendly",
    job: "booking",
    about: "Booking links for meetings",
    url: "https://calendly.com/app/scheduling/meeting_types/user/me",
    from: "short",
    logo: "calendly.svg",
    fit: 0.72,
  },
  {
    id: "cal",
    name: "Cal.com",
    job: "booking",
    about: "Scheduling with more control",
    url: "https://app.cal.com",
    from: "medium",
    also: "Calcom",
    logo: "cal.png",
    fit: SQUARE,
  },
  // ---- Automations
  {
    id: "n8n",
    name: "n8n",
    job: "automations",
    about: "Workflow builder, cloud or self-hosted",
    ask: {
      label: "Instance name",
      placeholder: "acme",
      after: ".app.n8n.cloud",
      hint: "The first part of the address you use for n8n.",
      hosted: true,
    },
    from: "short",
    logo: "n8n.svg",
    fit: 0.8,
  },
  {
    id: "zapier",
    name: "Zapier",
    job: "automations",
    about: "Connects apps with no-code workflows",
    url: "https://zapier.com/app/home",
    from: "medium",
    logo: "zapier.png",
    fit: SQUARE,
  },
  {
    id: "make",
    name: "Make",
    job: "automations",
    about: "Visual workflow builder",
    ask: {
      label: "Zone",
      placeholder: "eu2",
      after: ".make.com",
      hint: "The first part of the address you use for Make, such as eu2 or us1.",
    },
    from: "full",
    also: "Integromat",
    logo: "make.png",
    fit: SQUARE,
  },
  // ---- Advertising
  {
    id: "google-ads",
    name: "Google Ads",
    job: "advertising",
    about: "Search, video and display ads",
    url: "https://ads.google.com/aw/overview",
    from: "short",
    also: "AdWords YouTube ads",
    logo: "google-ads.svg",
    fit: 0.78,
  },
  {
    id: "meta-ads-manager",
    name: "Meta Ads Manager",
    short: "Meta Ads",
    job: "advertising",
    about: "Facebook and Instagram ads",
    url: "https://adsmanager.facebook.com",
    from: "medium",
    also: "Facebook Ads Instagram Ads",
    logo: "meta-ads-manager.png",
    fit: 1,
  },
  {
    id: "linkedin-campaign-manager",
    name: "LinkedIn Campaign Manager",
    short: "LinkedIn Ads",
    job: "advertising",
    about: "LinkedIn ads",
    url: "https://www.linkedin.com/campaignmanager/accounts",
    from: "full",
    logo: "linkedin.svg",
    fit: 0.74,
  },
  // ---- Content
  {
    id: "buffer",
    name: "Buffer",
    job: "content",
    about: "Schedules and measures social posts",
    url: "https://publish.buffer.com",
    from: "short",
    logo: "buffer.svg",
    fit: 0.92,
  },
  {
    id: "canva",
    name: "Canva",
    job: "content",
    about: "Design tool for graphics and video",
    url: "https://www.canva.com",
    from: "full",
    logo: "canva.png",
    fit: ROUND,
  },
  {
    id: "webflow",
    name: "Webflow",
    job: "content",
    about: "Visual website builder and CMS",
    url: "https://webflow.com/dashboard",
    from: "full",
    logo: "webflow.png",
    fit: SQUARE,
  },
  // ---- Knowledge
  {
    id: "notion",
    name: "Notion",
    job: "knowledge",
    about: "Docs, wiki and databases",
    url: "https://app.notion.com",
    from: "short",
    logo: "notion.svg",
    fit: 0.8,
  },
  {
    id: "obsidian",
    name: "Obsidian",
    job: "knowledge",
    about: "Local Markdown notes",
    url: "obsidian://open",
    from: "short",
    logo: "obsidian.svg",
    fit: 0.74,
  },
  // ---- Projects
  {
    id: "linear",
    name: "Linear",
    job: "projects",
    about: "Fast issue and project tracker",
    url: "https://linear.app",
    from: "short",
    logo: "linear.svg",
    fit: ROUND,
  },
  {
    id: "jira",
    name: "Jira",
    job: "projects",
    about: "Atlassian’s issue and project tracker",
    ask: {
      label: "Site",
      placeholder: "acme",
      after: ".atlassian.net",
      hint: "The first part of the address you use for Jira.",
    },
    from: "medium",
    also: "Atlassian",
    logo: "jira.png",
    fit: SQUARE,
  },
  {
    id: "asana",
    name: "Asana",
    job: "projects",
    about: "Team task and project manager",
    url: "https://app.asana.com",
    from: "full",
    logo: "asana.png",
    fit: 1,
  },
  // ---- Everyday
  {
    id: "gmail",
    name: "Gmail",
    job: "everyday",
    about: "Email from Google",
    url: "https://mail.google.com",
    from: "medium",
    also: "Google Mail",
    logo: "gmail.svg",
    fit: 0.78,
  },
  {
    id: "google-calendar",
    name: "Google Calendar",
    short: "Calendar",
    job: "everyday",
    about: "Calendar from Google",
    url: "https://calendar.google.com",
    from: "medium",
    also: "gcal",
    logo: "google-calendar.svg",
    fit: 0.82,
  },
  {
    id: "google-drive",
    name: "Google Drive",
    job: "everyday",
    about: "Shared files and documents",
    url: "https://drive.google.com",
    from: "full",
    also: "Google Docs Sheets",
    logo: "google-drive.svg",
    fit: 0.8,
  },
  {
    id: "outlook",
    name: "Outlook",
    job: "everyday",
    about: "Email and calendar from Microsoft",
    url: "https://outlook.cloud.microsoft",
    from: "full",
    also: "Microsoft 365 Office",
    logo: "outlook.svg",
    fit: 0.88,
  },
  {
    id: "slack",
    name: "Slack",
    job: "everyday",
    about: "Team chat in channels",
    url: "https://app.slack.com",
    from: "short",
    logo: "slack.svg",
    fit: 0.66,
  },
  {
    id: "stripe",
    name: "Stripe",
    job: "everyday",
    about: "Online payments and invoices",
    url: "https://dashboard.stripe.com",
    from: "medium",
    logo: "stripe.svg",
    fit: SQUARE,
  },
  {
    id: "github",
    name: "GitHub",
    job: "everyday",
    about: "Code hosting and review",
    url: "https://github.com",
    from: "full",
    logo: "github.svg",
    fit: ROUND,
  },
];

const BY_ID = new Map(APPS.map((app) => [app.id, app]));
export const appOf = (id: string | undefined): App | undefined => (id ? BY_ID.get(id) : undefined);

const SIZES: Record<string, App["from"][]> = {
  short: ["short"],
  medium: ["short", "medium"],
  full: ["short", "medium", "full"],
};
/** The selection the "How many apps" tweak shows. */
export const appsIn = (amount: string): App[] =>
  APPS.filter((app) => (SIZES[amount] ?? []).includes(app.from));

export const jobOf = (id: JobId): Job => JOBS.find((job) => job.id === id) ?? JOBS[0];

/** Whether an app answers to what someone typed: its names, its job or what it is. */
export function appMatches(app: App, query: string): boolean {
  const text =
    `${app.name} ${app.short ?? ""} ${app.also ?? ""} ${jobOf(app.job).name} ${app.about}`.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

/**
 * The whole address from the part someone typed. They may as well have pasted all of it, so
 * whatever stands around the part is dropped first.
 */
export function addressFrom(ask: Ask, typed: string): string | undefined {
  const part = typed
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(ask.after, "");
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(part) ? `https://${part}${ask.after}` : undefined;
}

const FILES = import.meta.glob<string>("./logos/*.{svg,png}", {
  eager: true,
  query: "?url",
  import: "default",
});
export const logoOf = (app: App): string => FILES[`./logos/${app.logo}`] ?? "";

// PROTOTYPE ONLY. Synthetic data for Home. Nobody and nothing here is real.
// Every number agrees with what the block screens show for the same Wednesday morning: the
// seven open deals worth €85,200, the 31 prospects to review, the 102 people in sequences.
// Each entry names the block it comes from, so a workspace without that block never sees it.

/** Where a click on Home leads. */
export type Jump =
  | { to: "place"; at: string; peek?: string }
  | { to: "record"; ref: string }
  | { to: "settings"; path: string }
  | { to: "inbox" };

const place = (at: string, peek?: string): Jump =>
  peek ? { to: "place", at, peek } : { to: "place", at };
const record = (ref: string): Jump => ({ to: "record", ref });

// ---------------------------------------------------------------- block cards

export type Fact = { text: string; tone?: "warning" | "critical" };

/** What is going on in one block now, and the one next thing to do there. */
export type BlockNow = {
  /** The number that matters, when there is one. */
  figure?: string;
  /** What the figure counts, or the whole line when there is no figure. */
  headline: string;
  facts: Fact[];
  next: { label: string; jump: Jump };
};

export const BLOCK_NOW: Record<string, Record<string, BlockNow>> = {
  labs: {
    leads: {
      figure: "31",
      headline: "prospects to review",
      facts: [
        { text: "6 new in Warehouse operators, Nordics" },
        { text: "2 of 38 enrichments failed overnight", tone: "warning" },
      ],
      next: { label: "Carry on reviewing", jump: place("b/leads/prospects") },
    },
    outreach: {
      figure: "1",
      headline: "reply waiting for you",
      facts: [
        { text: "Tomás Ferreira is interested. Your draft is not sent." },
        { text: "4 calls due today" },
      ],
      next: { label: "Reply to Tomás", jump: place("b/outreach/replies", "lead:tomas") },
    },
    crm: {
      figure: "€85,200",
      headline: "open in 7 deals",
      facts: [
        { text: "Lumen & Rye moved to Negotiation this morning" },
        { text: "Pilot terms for Halden are due Friday" },
      ],
      next: { label: "Send pilot terms to Halden", jump: record("company:halden") },
    },
    booking: {
      figure: "2",
      headline: "meetings left today",
      facts: [
        { text: "Next is Weekly pipeline with Jonas at 11:00" },
        { text: "Thursday's demo for Kestrel is not confirmed", tone: "warning" },
      ],
      next: { label: "Confirm the Kestrel demo", jump: place("b/booking/calendar") },
    },
    content: {
      figure: "3",
      headline: "pieces scheduled this week",
      facts: [
        { text: "December product notes goes out Thursday 09:00" },
        { text: "4 drafts, one edited today" },
      ],
      next: { label: "Finish the shift swaps draft", jump: place("b/content/drafts") },
    },
    knowledge: {
      figure: "2",
      headline: "decisions wait for a yes or no",
      facts: [
        { text: "Cap pilot discounts at 20%, from Priya" },
        { text: "Quarterly billing only on annual plans, from Jonas" },
      ],
      next: { label: "Decide on the discount cap", jump: place("b/knowledge/decisions") },
    },
    projects: {
      figure: "3 of 5",
      headline: "projects on track",
      facts: [
        { text: "Northgate expansion rollout is at risk", tone: "warning" },
        { text: "Security review is behind", tone: "critical" },
      ],
      next: { label: "Look at the Northgate rollout", jump: place("b/projects/active") },
    },
    automations: {
      figure: "4",
      headline: "runs so far today",
      facts: [
        { text: "Inbound form triage failed yesterday at 17:22", tone: "critical" },
        { text: "Weekly content digest is paused" },
      ],
      next: { label: "See the failed run", jump: place("b/automations/runs") },
    },
    "renewal-radar": {
      figure: "5",
      headline: "renewals in the next 90 days",
      facts: [
        { text: "Fjordline renews 9 January, health 38", tone: "critical" },
        { text: "Northgate use is down 12% since November", tone: "warning" },
      ],
      next: { label: "Open the radar", jump: place("b/renewal-radar/radar") },
    },
    "investor-updates": {
      headline: "December update is drafted, not sent",
      facts: [
        { text: "Goes to 12 recipients" },
        { text: "Revenue is from 15 December", tone: "warning" },
      ],
      next: { label: "Read the draft", jump: place("b/investor-updates/updates") },
    },
  },
  advisory: {
    crm: {
      figure: "€74,000",
      headline: "open in 3 deals",
      facts: [
        { text: "Teo added call notes to Pembroke Legal" },
        { text: "Halden Group review is on 15 January" },
      ],
      next: { label: "Send the audit proposal", jump: record("deal:pembroke-audit") },
    },
    booking: {
      figure: "2",
      headline: "meetings left this week",
      facts: [
        { text: "Halden Group check-in runs until 11:00" },
        { text: "Pembroke audit scoping is Thursday 14:00" },
      ],
      next: { label: "Open the calendar", jump: place("b/booking/calendar") },
    },
    projects: {
      figure: "2 of 3",
      headline: "projects on track",
      facts: [
        { text: "Halden Group review is in week 3 of 6" },
        { text: "Pembroke audit has not started" },
      ],
      next: { label: "Prepare week 4 interviews", jump: record("project:halden-ops-review") },
    },
    knowledge: {
      headline: "Nothing changed this week",
      facts: [{ text: "Engagement playbook was last edited a week ago" }],
      next: { label: "Open the playbook", jump: place("b/knowledge/guides") },
    },
    automations: {
      figure: "1",
      headline: "run so far today",
      facts: [{ text: "Monthly retainer invoices drafted 3 invoices, €11,700" }],
      next: { label: "See the run", jump: place("b/automations/runs") },
    },
  },
};

// ---------------------------------------------------------------- deals

export type Deal = {
  title: string;
  detail: string;
  stage: string;
  value: number;
  close: string;
  owner: string;
  jump: Jump;
  /** Why this deal wants the person today. Only deals with a reason show under "Deals to move". */
  move?: string;
};

/** Open deals, in the order of the pipeline. The same seven the Deals board shows. */
export const DEALS: Record<string, Deal[]> = {
  labs: [
    {
      title: "Kestrel Payments",
      detail: "Team plan",
      stage: "Qualified",
      value: 7200,
      close: "February",
      owner: "Mara Voss",
      jump: record("company:kestrel"),
    },
    {
      title: "Vintergatan Logistik",
      detail: "Pilot",
      stage: "Qualified",
      value: 12000,
      close: "March",
      owner: "Jonas Reiter",
      jump: place("b/crm/deals"),
    },
    {
      title: "Osprey Analytics",
      detail: "Pilot",
      stage: "Qualified",
      value: 6000,
      close: "March",
      owner: "Mara Voss",
      jump: record("company:osprey"),
    },
    {
      title: "Halden Robotics",
      detail: "Pilot",
      stage: "Proposal",
      value: 18000,
      close: "20 January",
      owner: "Mara Voss",
      jump: record("deal:halden-pilot"),
      move: "Terms are due Friday. You meet Ines at 14:30.",
    },
    {
      title: "Ashgrove Wholesale",
      detail: "25 seats",
      stage: "Proposal",
      value: 8400,
      close: "31 January",
      owner: "Jonas Reiter",
      jump: place("b/crm/deals"),
      move: "No contact for a week.",
    },
    {
      title: "Northgate Freight",
      detail: "20 more seats",
      stage: "Negotiation",
      value: 9600,
      close: "January",
      owner: "Jonas Reiter",
      jump: record("deal:northgate-expansion"),
    },
    {
      title: "Lumen & Rye",
      detail: "Annual plan",
      stage: "Negotiation",
      value: 24000,
      close: "January",
      owner: "Jonas Reiter",
      jump: record("deal:lumen-annual"),
      move: "Jonas needs your answer on quarterly billing.",
    },
  ],
  advisory: [
    {
      title: "Pembroke Legal",
      detail: "Operations audit",
      stage: "Proposal",
      value: 12000,
      close: "January",
      owner: "Mara Voss",
      jump: record("deal:pembroke-audit"),
      move: "The proposal is due Friday.",
    },
    {
      title: "Marrow & Finch",
      detail: "Process review",
      stage: "Proposal",
      value: 8000,
      close: "January",
      owner: "Teo Almeida",
      jump: place("b/crm/deals"),
    },
    {
      title: "Halden Group",
      detail: "2027 retainer",
      stage: "Renewal",
      value: 54000,
      close: "January",
      owner: "Mara Voss",
      jump: record("deal:halden-retainer"),
      move: "Anneke expects the review on 15 January.",
    },
  ],
};

export const STAGES: Record<string, string[]> = {
  labs: ["Qualified", "Proposal", "Negotiation"],
  advisory: ["Proposal", "Renewal"],
};

export const euro = (value: number) => `€${value.toLocaleString("en-GB")}`;

// ---------------------------------------------------------------- numbers

export type Period = "7d" | "30d" | "90d";

export const PERIODS: { id: Period; label: string; before: string }[] = [
  { id: "7d", label: "7 days", before: "the 7 days before" },
  { id: "30d", label: "30 days", before: "the 30 days before" },
  { id: "90d", label: "90 days", before: "the 90 days before" },
];

export type Stat = {
  id: string;
  block: string;
  label: string;
  jump: Jump;
  /** False when a rise is bad news. */
  upIsGood?: boolean;
  by: Record<Period, { value: string; note: string; change: number }>;
};

/** Headline numbers. `change` is the percentage against the period before. */
export const STATS: Record<string, Stat[]> = {
  labs: [
    {
      id: "pipeline",
      block: "crm",
      label: "Open pipeline",
      jump: place("b/crm/deals"),
      by: {
        "7d": { value: "€85,200", note: "7 deals", change: 9 },
        "30d": { value: "€85,200", note: "7 deals", change: 34 },
        "90d": { value: "€85,200", note: "7 deals", change: 82 },
      },
    },
    {
      id: "won",
      block: "crm",
      label: "Won",
      jump: place("b/crm/deals"),
      by: {
        "7d": { value: "€14,400", note: "1 deal", change: 300 },
        "30d": { value: "€18,000", note: "2 deals", change: -12 },
        "90d": { value: "€41,400", note: "5 deals", change: 28 },
      },
    },
    {
      id: "leads",
      block: "leads",
      label: "Prospects added",
      jump: place("b/leads/prospects"),
      by: {
        "7d": { value: "14", note: "6 by your agent", change: 17 },
        "30d": { value: "61", note: "27 by your agent", change: 42 },
        "90d": { value: "126", note: "48 by your agent", change: 61 },
      },
    },
    {
      id: "replies",
      block: "outreach",
      label: "Replies",
      jump: place("b/outreach/replies"),
      by: {
        "7d": { value: "3", note: "1 interested", change: -40 },
        "30d": { value: "11", note: "26% of 42 enrolled", change: 22 },
        "90d": { value: "24", note: "24% of 102 enrolled", change: 9 },
      },
    },
    {
      id: "meetings",
      block: "booking",
      label: "Meetings booked",
      jump: place("b/booking/calendar"),
      by: {
        "7d": { value: "6", note: "3 with prospects", change: 20 },
        "30d": { value: "19", note: "14 intro calls", change: 12 },
        "90d": { value: "47", note: "31 intro calls", change: 4 },
      },
    },
    {
      id: "runs",
      block: "automations",
      label: "Automation runs",
      jump: place("b/automations/runs"),
      by: {
        "7d": { value: "44", note: "1 failed", change: 0 },
        "30d": { value: "187", note: "4 failed", change: 6 },
        "90d": { value: "540", note: "11 failed", change: 15 },
      },
    },
  ],
  advisory: [
    {
      id: "pipeline",
      block: "crm",
      label: "Open pipeline",
      jump: place("b/crm/deals"),
      by: {
        "7d": { value: "€74,000", note: "3 deals", change: 0 },
        "30d": { value: "€74,000", note: "3 deals", change: 12 },
        "90d": { value: "€74,000", note: "3 deals", change: 37 },
      },
    },
    {
      id: "won",
      block: "crm",
      label: "Won",
      jump: place("b/crm/deals"),
      by: {
        "7d": { value: "€0", note: "No deals", change: 0 },
        "30d": { value: "€36,000", note: "1 retainer", change: 0 },
        "90d": { value: "€36,000", note: "1 retainer", change: -25 },
      },
    },
    {
      id: "meetings",
      block: "booking",
      label: "Client meetings",
      jump: place("b/booking/calendar"),
      by: {
        "7d": { value: "3", note: "2 still to come", change: 50 },
        "30d": { value: "9", note: "3 clients", change: 0 },
        "90d": { value: "26", note: "4 clients", change: 8 },
      },
    },
    {
      id: "runs",
      block: "automations",
      label: "Automation runs",
      jump: place("b/automations/runs"),
      by: {
        "7d": { value: "2", note: "None failed", change: 0 },
        "30d": { value: "6", note: "None failed", change: 0 },
        "90d": { value: "17", note: "1 failed", change: 13 },
      },
    },
  ],
};

export type TrendPoint = { label: string; value: number };

const trend = (labels: string[], values: number[]): TrendPoint[] =>
  labels.map((label, index) => ({ label, value: (values[index] ?? 0) * 1000 }));

/** Open pipeline value over the period, ending on today's figure. */
export const PIPELINE_TREND: Record<string, Record<Period, TrendPoint[]>> = {
  labs: {
    "7d": trend(
      ["Thu 10 Dec", "Fri 11 Dec", "Sat 12 Dec", "Sun 13 Dec", "Mon 14 Dec", "Tue 15 Dec", "Today"],
      [78, 78, 78, 78, 81.6, 78, 85.2],
    ),
    "30d": trend(
      [
        "16 Nov",
        "19 Nov",
        "22 Nov",
        "25 Nov",
        "28 Nov",
        "1 Dec",
        "4 Dec",
        "7 Dec",
        "10 Dec",
        "13 Dec",
        "Today",
      ],
      [63.6, 63.6, 66, 60, 66.4, 71.2, 71.2, 74.4, 78, 78, 85.2],
    ),
    "90d": trend(
      [
        "17 Sep",
        "24 Sep",
        "1 Oct",
        "8 Oct",
        "15 Oct",
        "22 Oct",
        "29 Oct",
        "5 Nov",
        "12 Nov",
        "19 Nov",
        "26 Nov",
        "3 Dec",
        "10 Dec",
        "Today",
      ],
      [46.8, 49.2, 52, 51.4, 58.6, 61, 57.4, 60, 63.6, 63.6, 66.4, 71.2, 78, 85.2],
    ),
  },
  advisory: {
    "7d": trend(
      ["Thu 10 Dec", "Fri 11 Dec", "Sat 12 Dec", "Sun 13 Dec", "Mon 14 Dec", "Tue 15 Dec", "Today"],
      [74, 74, 74, 74, 74, 74, 74],
    ),
    "30d": trend(
      ["16 Nov", "22 Nov", "28 Nov", "4 Dec", "10 Dec", "Today"],
      [66, 102, 102, 66, 74, 74],
    ),
    "90d": trend(
      ["17 Sep", "1 Oct", "15 Oct", "29 Oct", "12 Nov", "26 Nov", "10 Dec", "Today"],
      [54, 54, 62, 62, 66, 102, 74, 74],
    ),
  },
};

export type FunnelStep = { label: string; block: string; by: Record<Period, number> };

/** From a prospect to a deal, across four blocks. */
export const FUNNEL: Record<string, FunnelStep[]> = {
  labs: [
    { label: "Prospects added", block: "leads", by: { "7d": 14, "30d": 61, "90d": 126 } },
    { label: "Enrolled in a sequence", block: "outreach", by: { "7d": 6, "30d": 42, "90d": 102 } },
    { label: "Replied", block: "outreach", by: { "7d": 3, "30d": 11, "90d": 24 } },
    { label: "Meeting booked", block: "booking", by: { "7d": 1, "30d": 6, "90d": 14 } },
    { label: "Deal opened", block: "crm", by: { "7d": 1, "30d": 3, "90d": 7 } },
  ],
};

export type Sequence = { name: string; enrolled: number; replied: number; state: string };

export const SEQUENCES: Record<string, Sequence[]> = {
  labs: [
    { name: "Pilot follow-up", enrolled: 18, replied: 8, state: "Running" },
    { name: "LogiMat follow-up", enrolled: 18, replied: 7, state: "Finished" },
    { name: "Nordic warehouse intro", enrolled: 24, replied: 4, state: "Running" },
    { name: "Seed-stage fintech intro", enrolled: 42, replied: 5, state: "Waiting for approval" },
  ],
};

export type Project = {
  name: string;
  done: number;
  total: number;
  due: string;
  state: "On track" | "At risk" | "Behind" | "Not started";
  jump: Jump;
};

export const PROJECTS: Record<string, Project[]> = {
  labs: [
    {
      name: "Website refresh",
      done: 11,
      total: 15,
      due: "18 December",
      state: "On track",
      jump: place("b/projects/active"),
    },
    {
      name: "Shift swaps v2",
      done: 9,
      total: 20,
      due: "22 January",
      state: "On track",
      jump: place("b/projects/active"),
    },
    {
      name: "Halden pilot onboarding",
      done: 6,
      total: 14,
      due: "31 January",
      state: "On track",
      jump: record("project:halden-onboarding"),
    },
    {
      name: "Northgate expansion rollout",
      done: 2,
      total: 8,
      due: "15 January",
      state: "At risk",
      jump: place("b/projects/active"),
    },
    {
      name: "Security review for larger customers",
      done: 4,
      total: 22,
      due: "March",
      state: "Behind",
      jump: place("b/projects/active"),
    },
  ],
  advisory: [
    {
      name: "Halden Group operations review",
      done: 3,
      total: 6,
      due: "29 January",
      state: "On track",
      jump: record("project:halden-ops-review"),
    },
    {
      name: "Sable & Stone, Q1 retainer",
      done: 3,
      total: 10,
      due: "31 March",
      state: "On track",
      jump: place("b/projects/active"),
    },
    {
      name: "Pembroke Legal operations audit",
      done: 0,
      total: 12,
      due: "February",
      state: "Not started",
      jump: place("b/projects/active"),
    },
  ],
};

// ---------------------------------------------------------------- the week's meetings

export type Meeting = {
  /** 0 is Monday 14 December. Today is 2. */
  day: number;
  start: string;
  minutes: number;
  title: string;
  with: string;
  kind: "external" | "internal" | "proposed";
  jump: Jump;
};

export const WEEK_DAYS = ["Mon 14 Dec", "Tue 15 Dec", "Wed 16 Dec", "Thu 17 Dec", "Fri 18 Dec"];
export const TODAY_INDEX = 2;

const calendar = place("b/booking/calendar");

/** The same week the Booking calendar draws. */
export const MEETINGS: Record<string, Meeting[]> = {
  labs: [
    {
      day: 0,
      start: "09:00",
      minutes: 15,
      title: "Standup",
      with: "Team",
      kind: "internal",
      jump: calendar,
    },
    {
      day: 0,
      start: "13:00",
      minutes: 30,
      title: "Discovery call, Brakel",
      with: "Lotte Vermeer",
      kind: "external",
      jump: calendar,
    },
    {
      day: 1,
      start: "09:00",
      minutes: 15,
      title: "Standup",
      with: "Team",
      kind: "internal",
      jump: calendar,
    },
    {
      day: 1,
      start: "14:00",
      minutes: 45,
      title: "Fjordline quarterly review",
      with: "Hanne Brekke",
      kind: "external",
      jump: calendar,
    },
    {
      day: 2,
      start: "09:00",
      minutes: 15,
      title: "Standup",
      with: "Team",
      kind: "internal",
      jump: calendar,
    },
    {
      day: 2,
      start: "11:00",
      minutes: 45,
      title: "Weekly pipeline with Jonas",
      with: "Jonas Reiter",
      kind: "internal",
      jump: calendar,
    },
    {
      day: 2,
      start: "14:30",
      minutes: 30,
      title: "Pilot terms with Ines Castell",
      with: "Ines Castell, Ruben de Wit",
      kind: "external",
      jump: record("meeting:halden-intro"),
    },
    {
      day: 3,
      start: "09:00",
      minutes: 15,
      title: "Standup",
      with: "Team",
      kind: "internal",
      jump: calendar,
    },
    {
      day: 3,
      start: "15:00",
      minutes: 45,
      title: "Shift swaps demo, Kestrel",
      with: "Tomás Ferreira",
      kind: "proposed",
      jump: calendar,
    },
    {
      day: 4,
      start: "10:00",
      minutes: 30,
      title: "Quarterly billing, Lumen & Rye",
      with: "Callum Reid",
      kind: "external",
      jump: calendar,
    },
    {
      day: 4,
      start: "13:00",
      minutes: 60,
      title: "Content planning",
      with: "Priya Nair",
      kind: "internal",
      jump: calendar,
    },
  ],
  advisory: [
    {
      day: 0,
      start: "09:00",
      minutes: 30,
      title: "Sable & Stone monthly",
      with: "Pieter Claes",
      kind: "external",
      jump: calendar,
    },
    {
      day: 2,
      start: "10:00",
      minutes: 60,
      title: "Halden Group check-in",
      with: "Anneke Vos",
      kind: "external",
      jump: record("company:halden-group"),
    },
    {
      day: 3,
      start: "14:00",
      minutes: 60,
      title: "Pembroke audit scoping",
      with: "Harriet Moss",
      kind: "external",
      jump: record("company:pembroke"),
    },
  ],
};

// ---------------------------------------------------------------- work

export type WorkItem = {
  id: string;
  block: string;
  title: string;
  /** The record or page it belongs to. */
  about: string;
  jump: Jump;
  due: "today" | "week" | "later" | "none";
  dueLabel: string;
  list: "assigned" | "created" | "following";
  /** Created: who has it now. Following: what changed last. */
  note?: string;
};

export const DUE_GROUPS: { id: WorkItem["due"]; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "week", label: "This week" },
  { id: "later", label: "Later" },
  { id: "none", label: "No date" },
];

const task = (
  id: string,
  block: string,
  title: string,
  about: string,
  jump: Jump,
  due: WorkItem["due"],
  dueLabel: string,
  list: WorkItem["list"] = "assigned",
  note?: string,
): WorkItem => ({
  id,
  block,
  title,
  about,
  jump,
  due,
  dueLabel,
  list,
  ...(note ? { note } : {}),
});

const mine = place("b/projects/mine");

/** Everything that is the person's to do, wherever it lives. */
export const WORK: Record<string, WorkItem[]> = {
  labs: [
    task(
      "w1",
      "crm",
      "Send pilot terms to Halden",
      "Halden Robotics",
      record("company:halden"),
      "today",
      "Today",
    ),
    task(
      "w2",
      "crm",
      "Answer Lumen & Rye on quarterly billing",
      "Lumen & Rye, annual plan",
      record("deal:lumen-annual"),
      "today",
      "Today",
    ),
    task(
      "w3",
      "outreach",
      "Send your reply to Tomás Ferreira",
      "Seed-stage fintech intro",
      place("b/outreach/replies", "lead:tomas"),
      "today",
      "Today",
    ),
    task(
      "w4",
      "projects",
      "Review the pilot onboarding checklist",
      "Halden pilot onboarding",
      record("project:halden-onboarding"),
      "today",
      "Today",
    ),
    task(
      "w5",
      "projects",
      "Write release notes for swap requests",
      "Shift swaps v2",
      mine,
      "today",
      "Today",
    ),
    task(
      "w6",
      "crm",
      "Prepare the shift swaps demo for Kestrel",
      "Kestrel Payments",
      record("company:kestrel"),
      "week",
      "Thursday",
    ),
    task(
      "w7",
      "projects",
      "Plan the Northgate training session",
      "Northgate expansion rollout",
      mine,
      "week",
      "Thursday",
    ),
    task(
      "w8",
      "projects",
      "Approve the new pricing page copy",
      "Website refresh",
      mine,
      "week",
      "Friday",
    ),
    task(
      "w9",
      "projects",
      "List the policies a security review asks for",
      "Security review for larger customers",
      mine,
      "week",
      "Friday",
    ),
    task(
      "w10",
      "projects",
      "Decide on swap approval rules",
      "Shift swaps v2",
      mine,
      "later",
      "5 January",
    ),
    task(
      "w11",
      "projects",
      "Write the pilot wrap-up template",
      "Halden pilot onboarding",
      record("project:halden-onboarding"),
      "later",
      "12 January",
    ),
    task(
      "w12",
      "projects",
      "Pick a vendor for penetration testing",
      "Security review for larger customers",
      mine,
      "later",
      "February",
    ),
    task(
      "w13",
      "leads",
      "Review 18 more prospects",
      "Warehouse operators, Nordics",
      place("b/leads/prospects"),
      "none",
      "12 of 30 done",
    ),
    task(
      "w14",
      "content",
      "Finish Why shift swaps break in spreadsheets",
      "Blog draft, 1,240 words",
      place("b/content/drafts"),
      "none",
      "Edited today",
    ),
    task(
      "w15",
      "knowledge",
      "Say yes or no to capping pilot discounts at 20%",
      "Pricing and discount guide",
      record("doc:pricing"),
      "none",
      "Asked yesterday",
    ),
    task(
      "c1",
      "crm",
      "Book the expansion call with Dalia",
      "Northgate Freight",
      record("company:northgate"),
      "week",
      "Tomorrow",
      "created",
      "Jonas Reiter",
    ),
    task(
      "c2",
      "crm",
      "Check Brightwater seat count before renewal",
      "Brightwater Health",
      record("company:brightwater"),
      "later",
      "15 January",
      "created",
      "Priya Nair",
    ),
    task(
      "c3",
      "projects",
      "Draft the security policy index",
      "Security review for larger customers",
      place("b/projects/active"),
      "later",
      "8 January",
      "created",
      "Priya Nair",
    ),
    task(
      "f1",
      "crm",
      "Lumen & Rye, annual plan",
      "Deal, €24,000",
      record("deal:lumen-annual"),
      "none",
      "08:15",
      "following",
      "Jonas moved it to Negotiation",
    ),
    task(
      "f2",
      "projects",
      "Halden pilot onboarding",
      "Project, 6 of 14 done",
      record("project:halden-onboarding"),
      "none",
      "Yesterday",
      "following",
      "Priya completed 2 tasks",
    ),
    task(
      "f3",
      "knowledge",
      "Pricing and discount guide",
      "Guide",
      record("doc:pricing"),
      "none",
      "Yesterday",
      "following",
      "Priya proposed a decision",
    ),
    task(
      "f4",
      "outreach",
      "Seed-stage fintech intro",
      "Sequence, 42 people",
      record("sequence:fintech"),
      "none",
      "09:02",
      "following",
      "Step 2 waits for your approval",
    ),
  ],
  advisory: [
    task(
      "a1",
      "projects",
      "Prepare week 4 interviews",
      "Halden Group operations review",
      record("project:halden-ops-review"),
      "week",
      "Thursday",
    ),
    task(
      "a2",
      "projects",
      "Draft the audit plan for Pembroke",
      "Pembroke Legal operations audit",
      mine,
      "week",
      "Friday",
    ),
    task(
      "a3",
      "crm",
      "Send the audit proposal to Pembroke",
      "Pembroke Legal, operations audit",
      record("deal:pembroke-audit"),
      "week",
      "Friday",
    ),
    task(
      "a4",
      "crm",
      "Prepare the January review for Halden Group",
      "Halden Group",
      record("company:halden-group"),
      "later",
      "15 January",
    ),
    task(
      "af1",
      "crm",
      "Pembroke Legal",
      "Company, proposal stage",
      record("company:pembroke"),
      "none",
      "Yesterday",
      "following",
      "Teo added call notes",
    ),
    task(
      "af2",
      "projects",
      "Halden Group operations review",
      "Project, week 3 of 6",
      record("project:halden-ops-review"),
      "none",
      "Yesterday",
      "following",
      "Your agent prepared the agenda",
    ),
  ],
};

/** What Outreach wants today besides the reply, for the Today page. */
export const OUTREACH_TODAY: Record<string, { title: string; note: string; jump: Jump }[]> = {
  labs: [
    {
      title: "Tomás Ferreira replied",
      note: "Interested. Your draft is not sent.",
      jump: place("b/outreach/replies", "lead:tomas"),
    },
    {
      title: "4 calls due",
      note: "Pilot follow-up and Nordic warehouse intro",
      jump: place("b/outreach/calls"),
    },
  ],
};

// ---------------------------------------------------------------- recently visited

export type Recent = {
  block: string;
  title: string;
  /** What kind of thing it is and where it lives. */
  where: string;
  note: string;
  when: string;
  jump: Jump;
};

export const RECENTS: Record<string, Recent[]> = {
  labs: [
    {
      block: "leads",
      title: "Warehouse operators, Nordics",
      where: "List in Leads",
      note: "12 of 30 reviewed",
      when: "20 min ago",
      jump: place("b/leads/prospects"),
    },
    {
      block: "outreach",
      title: "Reply to Tomás Ferreira",
      where: "Draft in Outreach",
      note: "Not sent",
      when: "1 hour ago",
      jump: place("b/outreach/replies", "lead:tomas"),
    },
    {
      block: "crm",
      title: "Halden Robotics",
      where: "Company in CRM",
      note: "Pilot proposed",
      when: "Yesterday",
      jump: place("b/crm/companies", "company:halden"),
    },
    {
      block: "crm",
      title: "Deals",
      where: "Board in CRM",
      note: "7 open, €85,200",
      when: "Yesterday",
      jump: place("b/crm/deals"),
    },
    {
      block: "knowledge",
      title: "Pricing and discount guide",
      where: "Guide in Knowledge",
      note: "Priya mentioned you",
      when: "Yesterday",
      jump: record("doc:pricing"),
    },
    {
      block: "projects",
      title: "Halden pilot onboarding",
      where: "Project",
      note: "6 of 14 done",
      when: "Monday",
      jump: record("project:halden-onboarding"),
    },
    {
      block: "content",
      title: "Why shift swaps break in spreadsheets",
      where: "Draft in Content",
      note: "1,240 words",
      when: "Monday",
      jump: place("b/content/drafts"),
    },
    {
      block: "automations",
      title: "Weekly follow-up",
      where: "Automation",
      note: "Waiting for you",
      when: "Monday",
      jump: record("automation:weekly-follow-up"),
    },
  ],
  advisory: [
    {
      block: "crm",
      title: "Halden Group",
      where: "Company in CRM",
      note: "Preparing the January review",
      when: "Yesterday",
      jump: place("b/crm/companies", "company:halden-group"),
    },
    {
      block: "projects",
      title: "Halden Group operations review",
      where: "Project",
      note: "Week 3 of 6",
      when: "2 days ago",
      jump: record("project:halden-ops-review"),
    },
    {
      block: "crm",
      title: "Pembroke Legal",
      where: "Company in CRM",
      note: "Proposal",
      when: "Monday",
      jump: record("company:pembroke"),
    },
    {
      block: "knowledge",
      title: "Engagement playbook",
      where: "Guide in Knowledge",
      note: "Edited last week",
      when: "Last week",
      jump: place("b/knowledge/guides"),
    },
  ],
};

// ---------------------------------------------------------------- what changed

export type Change = {
  id: string;
  day: "Today" | "Yesterday" | "Monday";
  time: string;
  who: { type: "person" | "agent" | "automation"; name: string };
  /** Reads after the name: "moved Lumen & Rye to Negotiation". */
  text: string;
  /** The change itself, when a field moved from one value to another. */
  detail?: string;
  tone?: "warning" | "critical";
  /** The block the change landed in. */
  block: string;
  /** The record that changed, for the "most changed" list. */
  on?: string;
  jump: Jump;
};

/** When the person last had Snowblocks open. Everything after it is new to them. */
export const LAST_SEEN = "yesterday at 18:10";

const AGENT = { type: "agent", name: "Claude Code" } as const;
const person = (name: string) => ({ type: "person", name }) as const;
const automation = (name: string) => ({ type: "automation", name }) as const;

export const CHANGES: Record<string, Change[]> = {
  labs: [
    {
      id: "x1",
      day: "Today",
      time: "10:14",
      who: AGENT,
      text: "updated Next step on Halden Robotics",
      detail: "Book the pilot review → Send pilot terms by Friday",
      block: "crm",
      on: "Halden Robotics",
      jump: record("company:halden"),
    },
    {
      id: "x2",
      day: "Today",
      time: "10:12",
      who: AGENT,
      text: "drafted a reply to Tomás Ferreira",
      detail: "Saved as a draft in Replies. Nothing was sent.",
      block: "outreach",
      on: "Tomás Ferreira",
      jump: place("b/outreach/replies", "lead:tomas"),
    },
    {
      id: "x3",
      day: "Today",
      time: "09:02",
      who: automation("Weekly follow-up"),
      text: "prepared step 2 of Seed-stage fintech intro for 42 people",
      detail: "Waits for your approval before it sends.",
      tone: "warning",
      block: "automations",
      on: "Seed-stage fintech intro",
      jump: record("sequence:fintech"),
    },
    {
      id: "x4",
      day: "Today",
      time: "08:40",
      who: automation("New lead research"),
      text: "researched Ines Castell",
      detail: "Found two companies called Halden and left the lead unlinked.",
      tone: "warning",
      block: "leads",
      on: "Halden Robotics",
      jump: record("lead:ines"),
    },
    {
      id: "x5",
      day: "Today",
      time: "08:15",
      who: person("Jonas Reiter"),
      text: "moved Lumen & Rye, annual plan",
      detail: "Proposal → Negotiation, €24,000",
      block: "crm",
      on: "Lumen & Rye",
      jump: record("deal:lumen-annual"),
    },
    {
      id: "x6",
      day: "Today",
      time: "08:12",
      who: AGENT,
      text: "answered Who plans shifts at Vintergatan Logistik?",
      detail: "Sofie Lindahl, from 6 sources.",
      block: "leads",
      on: "Sofie Lindahl",
      jump: record("lead:sofie"),
    },
    {
      id: "x7",
      day: "Today",
      time: "08:00",
      who: automation("Renewal reminders"),
      text: "flagged 2 customers that renew within 90 days",
      block: "crm",
      jump: place("b/crm/companies"),
    },
    {
      id: "x8",
      day: "Today",
      time: "02:04",
      who: automation("Nightly enrichment"),
      text: "enriched 38 prospects",
      detail: "2 failed: Corvid Foods and Pilotfish Couriers.",
      block: "leads",
      jump: place("b/leads/research"),
    },
    {
      id: "x9",
      day: "Yesterday",
      time: "17:22",
      who: automation("Inbound form triage"),
      text: "failed to score a website sign-up",
      detail: "Could not reach the form service.",
      tone: "critical",
      block: "automations",
      jump: place("b/automations/runs"),
    },
    {
      id: "x10",
      day: "Yesterday",
      time: "16:40",
      who: person("Priya Nair"),
      text: "completed 2 tasks in Halden pilot onboarding",
      detail: "4 of 14 → 6 of 14",
      block: "projects",
      on: "Halden Robotics",
      jump: record("project:halden-onboarding"),
    },
    {
      id: "x11",
      day: "Yesterday",
      time: "15:48",
      who: person("Priya Nair"),
      text: "proposed a decision in Pricing and discount guide",
      detail: "Cap pilot discounts at 20%",
      block: "knowledge",
      on: "Pricing and discount guide",
      jump: record("doc:pricing"),
    },
    {
      id: "x12",
      day: "Yesterday",
      time: "15:10",
      who: automation("Meeting follow-up"),
      text: "drafted a recap of the Fjordline quarterly review",
      block: "booking",
      jump: place("b/booking/calendar"),
    },
    {
      id: "x13",
      day: "Yesterday",
      time: "11:20",
      who: AGENT,
      text: "added 6 prospects to Warehouse operators, Nordics",
      detail: "24 → 30 prospects",
      block: "leads",
      jump: place("b/leads/lists"),
    },
    {
      id: "x14",
      day: "Yesterday",
      time: "10:05",
      who: person("Priya Nair"),
      text: "edited Pricing explained for pilot customers",
      block: "content",
      on: "Pricing and discount guide",
      jump: place("b/content/drafts"),
    },
    {
      id: "x15",
      day: "Monday",
      time: "16:30",
      who: person("Jonas Reiter"),
      text: "logged notes from the Northgate call",
      block: "crm",
      on: "Northgate Freight",
      jump: record("company:northgate"),
    },
    {
      id: "x16",
      day: "Monday",
      time: "09:06",
      who: automation("Weekly follow-up"),
      text: "sent 31 follow-ups after your approval",
      block: "outreach",
      jump: record("automation:weekly-follow-up"),
    },
  ],
  advisory: [
    {
      id: "y1",
      day: "Today",
      time: "08:00",
      who: automation("Monthly retainer invoices"),
      text: "drafted 3 January invoices",
      detail: "€11,700 in total. Waits for your approval before it sends.",
      tone: "warning",
      block: "automations",
      jump: place("b/automations/runs"),
    },
    {
      id: "y2",
      day: "Yesterday",
      time: "16:05",
      who: AGENT,
      text: "prepared the agenda for the Halden Group review",
      detail: "Week 4 interviews, 5 questions",
      block: "projects",
      on: "Halden Group",
      jump: record("project:halden-ops-review"),
    },
    {
      id: "y3",
      day: "Yesterday",
      time: "11:30",
      who: person("Teo Almeida"),
      text: "added notes to Pembroke Legal",
      detail: "Call summary from Tuesday",
      block: "crm",
      on: "Pembroke Legal",
      jump: record("company:pembroke"),
    },
  ],
};

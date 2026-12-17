// PROTOTYPE ONLY. Synthetic notes, activity and agent edits for the record view. Nothing is real.
import {
  ACTIVITY,
  AGENT,
  EXTERNAL_APPS,
  ME,
  PEOPLE,
  type ActivityItem,
  type RecordItem,
} from "../data";

export type RecordEvent = { who: ActivityItem["who"]; text: string; when: string };

const TYPE_LABELS: Record<string, string> = {
  company: "Company",
  person: "Person",
  deal: "Deal",
  lead: "Prospect",
  sequence: "Sequence",
  meeting: "Meeting",
  project: "Project",
  doc: "Guide",
  automation: "Automation",
  invoice: "Invoice",
};

export function typeLabel(type: string): string {
  return TYPE_LABELS[type] ?? type.charAt(0).toUpperCase() + type.slice(1);
}

/** The reference a person pastes into their own agent. */
export function agentReference(record: RecordItem): string {
  const [type = record.type, id = ""] = record.ref.split(":");
  return `snowblocks://${record.ws}/${record.block}/${type}/${id}`;
}

/** A short summary for the Overview tab, keyed "workspace/ref". */
const NOTES: Record<string, string[]> = {
  "labs/company:halden": [
    "Halden runs three warehouses around Rotterdam and plans shifts in spreadsheets. Ines Castell wants a six-week pilot in one warehouse before the January roster change.",
    "Finance joined the conversation this week. Ruben de Wit asked for quarterly billing and a cap on seats during the pilot.",
  ],
  "labs/company:northgate": [
    "Customer since March on the Team plan. Dalia Okonkwo is asking for 20 more seats for the Leeds depot ahead of the renewal.",
  ],
  "labs/company:kestrel": [
    "Found through the seed-stage fintech list. Tomás Ferreira replied this morning and wants to see shift swaps on Thursday.",
  ],
  "labs/lead:ines": [
    "Strong fit. Halden is hiring three shift planners, which usually means the spreadsheets stopped coping. Already in the CRM as the main contact for the pilot.",
  ],
  "labs/lead:tomas": [
    "Replied to step 1 of Seed-stage fintech intro within a day. Asked for a demo of shift swaps on Thursday afternoon.",
  ],
  "labs/deal:halden-pilot": [
    "Six-week pilot in one warehouse, 25 seats. Proposal sent last Thursday. Pilot terms are due on Friday.",
  ],
  "labs/invoice:northgate-0412": [
    "Supplied by the Stripe connection. Snowblocks shows a copy of the invoice. The invoice itself lives in Stripe.",
  ],
  "advisory/company:halden-group": [
    "Holding company of several logistics firms. Monthly retainer since last spring, with a quarterly operations review. The 2027 renewal is being prepared for the January review.",
  ],
};

export function notesFor(record: RecordItem): string[] {
  return NOTES[`${record.ws}/${record.ref}`] ?? [];
}

const EXTRA: Record<string, RecordEvent[]> = {
  "labs/company:halden": [
    {
      who: { type: "person", name: "Mara Voss" },
      text: "logged a call with Ines Castell",
      when: "Yesterday",
    },
    {
      who: { type: "automation", name: "New lead research" },
      text: "linked the prospect Ines Castell",
      when: "Monday",
    },
    {
      who: { type: "person", name: "Jonas Reiter" },
      text: "moved the stage to Pilot proposed",
      when: "Last week",
    },
  ],
  "labs/lead:ines": [
    {
      who: { type: "automation", name: "New lead research" },
      text: "asked which Halden this prospect belongs to",
      when: "08:40",
    },
    {
      who: { type: "automation", name: "Nightly enrichment" },
      text: "added the hiring signal",
      when: "Monday",
    },
  ],
  "labs/lead:tomas": [
    {
      who: { type: "person", name: "Tomás Ferreira" },
      text: "replied to Seed-stage fintech intro",
      when: "10:14",
    },
  ],
  "labs/company:northgate": [
    {
      who: { type: "person", name: "Jonas Reiter" },
      text: "opened the deal for 20 more seats",
      when: "3 days ago",
    },
  ],
  "advisory/company:halden-group": [
    {
      who: { type: "person", name: "Mara Voss" },
      text: "started preparing the January review",
      when: "Yesterday",
    },
  ],
};

/** Newest first: what the store knows, then synthetic history, then how the record began. */
export function eventsFor(record: RecordItem): RecordEvent[] {
  const shared = ACTIVITY.filter((item) => item.ws === record.ws && item.record === record.ref).map(
    (item) => ({ who: item.who, text: item.text, when: item.when }),
  );
  const owner = PEOPLE.find((person) => person.id === record.owner) ?? ME;
  const app = EXTERNAL_APPS[record.block];
  if (app) {
    // Records of an external app are supplied by its connection, not made in Snowblocks.
    return [
      ...shared,
      {
        who: { type: "automation", name: `${app.name} connection` },
        text: `supplied this ${typeLabel(record.type).toLowerCase()}`,
        when: "Yesterday 18:20",
      },
    ];
  }
  return [
    ...shared,
    ...(EXTRA[`${record.ws}/${record.ref}`] ?? []),
    {
      who: { type: "person", name: owner.name },
      text: `created this ${typeLabel(record.type).toLowerCase()}`,
      when: "3 weeks ago",
    },
  ];
}

const NEXT_STAGE: Record<string, string> = {
  Lead: "Qualified",
  Qualified: "Pilot proposed",
  "Pilot proposed": "Negotiation",
  Proposal: "Negotiation",
  Negotiation: "Verbal yes",
  Renewal: "Negotiation",
  Lost: "Lead",
};

const BY_LABEL: Record<string, (old: string) => string> = {
  "Next step": () => "Send pilot terms today, before the 14:30 call",
  Stage: (old) => NEXT_STAGE[old] ?? `${old}, review booked`,
  Fit: (old) => old.replace(/\d+/, (score) => String(Math.min(99, Number(score) + 3))),
  Status: (old) => `${old}, checked today`,
};

/** The field the person's agent changed in the simulation, and its new value. */
export function agentChange(
  record: RecordItem,
): { index: number; label: string; value: string } | null {
  const found = record.fields.findIndex(([label]) => label === "Next step");
  const index = found === -1 ? 0 : found;
  const field = record.fields[index];
  if (!field) return null;
  const [label, old] = field;
  return { index, label, value: BY_LABEL[label]?.(old) ?? `${old}, confirmed today` };
}

export function agentEvent(label: string): RecordEvent {
  return { who: { type: "agent", name: AGENT.name }, text: `changed ${label}`, when: "Just now" };
}

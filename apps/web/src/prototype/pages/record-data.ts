// PROTOTYPE ONLY. Synthetic notes, activity and agent edits for the record view. Nothing is real.
import { ACTIVITY, AGENT, ME, PEOPLE, type ActivityItem, type RecordItem } from "../data";

export type RecordEvent = { who: ActivityItem["who"]; text: string; when: string };

const TYPE_LABELS: Record<string, string> = {
  company: "Company",
  contact: "Contact",
  deal: "Deal",
  lead: "Lead",
  sequence: "Sequence",
  meeting: "Meeting",
  project: "Project",
  doc: "Guide",
  automation: "Automation",
};

export function typeLabel(type: string): string {
  return TYPE_LABELS[type] ?? type.charAt(0).toUpperCase() + type.slice(1);
}

/** The reference a person pastes into their own agent. */
export function agentReference(record: RecordItem): string {
  const id = record.ref.split(":")[1] ?? "";
  return `snowblocks://${record.ws}/${record.block}/${record.type}/${id}`;
}

/** A short summary for the Overview tab, keyed "workspace/ref". */
const NOTES: Record<string, string[]> = {
  "labs/lead:ines": [
    "Strong fit. Halden is hiring three shift planners, which usually means the spreadsheets stopped coping. Already in the CRM as the main contact for the pilot.",
  ],
  "labs/lead:tomas": [
    "Replied to step 1 of Seed-stage fintech intro within a day. Asked for a demo of shift swaps on Thursday afternoon.",
  ],
};

export function notesFor(record: RecordItem): string[] {
  return NOTES[`${record.ws}/${record.ref}`] ?? [];
}

const EXTRA: Record<string, RecordEvent[]> = {
  "labs/lead:ines": [
    {
      who: { type: "automation", name: "New lead research" },
      text: "asked which Halden this lead belongs to",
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
};

/** Newest first: what the store knows, then synthetic history, then how the record began. */
export function eventsFor(record: RecordItem): RecordEvent[] {
  const shared = ACTIVITY.filter((item) => item.ws === record.ws && item.record === record.ref).map(
    (item) => ({ who: item.who, text: item.text, when: item.when }),
  );
  const owner = PEOPLE.find((person) => person.id === record.owner) ?? ME;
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

const BY_LABEL: Record<string, (old: string) => string> = {
  Fit: (old) => old.replace(/\d+/, (score) => String(Math.min(99, Number(score) + 3))),
  Status: (old) => `${old}, checked today`,
};

/** The field the person's agent changed in the simulation, and its new value. */
export function agentChange(
  record: RecordItem,
): { index: number; label: string; value: string } | null {
  const index = 0;
  const field = record.fields[index];
  if (!field) return null;
  const [label, old] = field;
  return { index, label, value: BY_LABEL[label]?.(old) ?? `${old}, confirmed today` };
}

export function agentEvent(label: string): RecordEvent {
  return { who: { type: "agent", name: AGENT.name }, text: `changed ${label}`, when: "Just now" };
}

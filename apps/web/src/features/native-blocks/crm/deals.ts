import { sayAmount, sayMoney, totalOf, type Money } from "@/lib/amounts";
import { shortDay } from "@/lib/days";
import type { AboutRecord, Aside, Kind, RecordData } from "@/sync/records/types";

export type Deal = RecordData & {
  value?: Money | null;
  expected_close?: string | null;
  runs_until?: string | null;
  /** Since when it is in its stage, and how many days it was in each one before that. */
  days_in_stage?: { since: string; before?: Record<string, number> | null } | null;
  closed?: string | null;
  try_again_on?: string | null;
  paused_until?: string | null;
  /** The day on which it was lost before somebody opened it again. */
  lost_before?: string | null;
  lost_before_note?: string | null;
  lost_note?: string | null;
  created_at?: string | null;
};
const isEnd = (means: string | null | undefined) => means === "won" || means === "lost";

/** "£450 a month for 12 months, €7,590 for us". An amount that is paid once here says it all. */
function worthOf(value: Money, { worth, currency }: AboutRecord) {
  const isForeign = !!currency && value.currency !== currency;
  if (value.monthly === undefined && !isForeign) return "";
  const ours = isForeign && worth !== undefined && `${sayAmount(worth, currency)} for us`;
  return [sayMoney(value), ours].filter(Boolean).join(", ");
}
/** By the cell. */
const asides: Record<string, (deal: Deal, about: AboutRecord) => Aside | undefined> = {
  value: ({ value }, about) =>
    value ? { hint: Number(totalOf(value)) ? worthOf(value, about) : "" } : undefined,
  // It is worked out, so there is nothing to say of its parts.
  expected_value: () => ({ hint: "" }),
  expected_close: ({ expected_close: day }, { today, option }) =>
    day && day < today && !isEnd(option("stage")?.means) ? { is: "late" } : undefined,
  days_in_stage({ days_in_stage: days }, { daysSince, option }) {
    const most = option("stage")?.numbers?.most_days;
    if (!days || !most || daysSince(days.since) <= most) return undefined;
    const long = `${String(most)} ${most === 1 ? "day" : "days"}`;
    return { is: "long", hint: `Longer than the ${long} meant for this stage` };
  },
  // It is often years away, and then the year is what somebody looks for.
  runs_until: ({ runs_until: day }) => (day ? { says: shortDay(day, "0000-01-01") } : undefined),
};

const onlyLost = { field: "stage", means: ["lost"], why: "Only a lost deal says this." };
export const deals: Kind = {
  name: "deal",
  labels: { name: "Deal" },
  beside: "company",
  links: ["company", "contacts"],
  only: {
    lost_because: onlyLost,
    lost_note: onlyLost,
    try_again_on: onlyLost,
    paused_until: { field: "stage", means: [null], why: "Only an open deal can be paused." },
    closed: {
      ...{ field: "stage", means: ["won", "lost"] },
      why: "Only a won or lost deal has a day on which it closed.",
    },
  },
  needed: ["name", "closed", "lost_because"],
  ahead: ["paused_until"],
  together: { fields: ["company", "contacts"], says: "Choose a company or a contact." },
  words: {
    stage: {
      set: "moved {it} to {to}",
      changed: "moved {it} from {from} to {to}",
      along: {
        ...{ closed: "closed", lost_because: "reason", lost_note: "noted" },
        ...{ try_again_on: "try again on", lost_in: "", paused_until: "" },
      },
    },
    paused_until: {
      what: "pause",
      set: "paused {it} until {to}",
      changed: "moved the end of the pause of {it} from {from} to {to}",
      cleared: "ended the pause of {it}, which was until {from}",
    },
    closed: { what: "closing day" },
    lost_in: { what: "stage in which it was lost" },
    lost_because: { what: "reason for the loss" },
    lost_note: { what: "note about the loss" },
    try_again_on: { what: "day to try again" },
  },
  aside: (column, record, about) => asides[column]?.(record, about),
};

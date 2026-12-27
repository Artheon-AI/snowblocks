// PROTOTYPE ONLY. Synthetic data for Home. Nobody and nothing here is real.
// Each entry names the block it comes from, so a workspace without that block never sees it.

/** Where a click on Home leads. */
import { crmRecord, openDealsLine } from "../blocks/crm/bridge";
import { go, openRecord, openSettings } from "../nav";
export type Jump =
  | { to: "place"; at: string; peek?: string }
  | { to: "record"; ref: string }
  | { to: "settings"; path: string }
  | { to: "inbox" };

const place = (at: string, peek?: string): Jump =>
  peek ? { to: "place", at, peek } : { to: "place", at };
const record = (ref: string): Jump => ({ to: "record", ref });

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
      jump: place("b/leads/leads"),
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
      get note() {
        return crmRecord("labs", "deal:halden-pilot")?.subtitle ?? "";
      },
      when: "Yesterday",
      jump: place("b/crm/companies", "company:halden"),
    },
    {
      block: "crm",
      title: "Deals",
      where: "Board in CRM",
      get note() {
        return openDealsLine("labs");
      },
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

/** Go to one of them again, from Home or from search. */
export function jump(target: Jump): void {
  if (target.to === "place") {
    go(target.at, target.peek ? { peek: target.peek } : {});
  } else if (target.to === "record") {
    openRecord(target.ref);
  } else if (target.to === "settings") {
    openSettings(target.path);
  } else {
    go("inbox");
  }
}

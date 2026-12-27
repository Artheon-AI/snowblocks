// PROTOTYPE ONLY. Settings, scope "Blocks": what a native block does for the whole workspace. The
// rows are samples. Which settings a block really gets is decided when that block is built.
import { useSyncExternalStore } from "react";

import type { Block } from "../data";
import { useBlocks, useManages } from "../nav";
import { Switch } from "../ui/switch";
import { List, Nothing, Pick, Section, SettingRow } from "./settings-parts";

type Row = {
  id: string;
  label: string;
  /** Shown only when the workspace has all of these blocks too. */
  needs?: string[];
} & ({ on: boolean } | { options: string[]; value?: string });

export type SettingsPart = { id: string; title: string; rows: Row[] };

const BLOCK_SETTINGS: Record<string, SettingsPart[]> = {
  crm: [
    {
      id: "contacts",
      title: "Contacts",
      rows: [
        {
          id: "from-leads",
          label: "Add a lead as a contact",
          needs: ["leads"],
          options: ["After a reply or booking", "After the first message", "Only by hand"],
        },
        {
          id: "customer",
          label: "Mark a contact as customer when a deal is won",
          on: true,
        },
        {
          id: "host",
          label: "Make the host the owner of a new contact",
          needs: ["booking"],
          on: true,
        },
        { id: "company", label: "Link a company by work email", on: true },
      ],
    },
    {
      id: "deals",
      title: "Deals",
      rows: [
        { id: "currency", label: "Currency", options: ["EUR", "USD", "GBP", "CZK"] },
        {
          id: "booked",
          label: "Create a deal when a meeting is booked",
          needs: ["booking"],
          on: false,
        },
        {
          id: "held",
          label: "Move the deal when a meeting is held or missed",
          needs: ["booking"],
          on: false,
        },
      ],
    },
  ],
  leads: [
    {
      id: "imports",
      title: "Imports",
      rows: [
        {
          id: "known",
          label: "When a lead is already there",
          options: ["Fill empty fields", "Replace what differs", "Leave as it is"],
        },
        {
          id: "customers",
          label: "When somebody is already a contact",
          options: ["Mark them", "Leave them out"],
        },
      ],
    },
  ],
  outreach: [
    {
      id: "sequences",
      title: "Sequences",
      rows: [
        { id: "booked", label: "Stop when a meeting is booked", needs: ["booking"], on: true },
        { id: "colleagues", label: "Pause colleagues when one of them replies", on: false },
      ],
    },
    {
      id: "sending",
      title: "Sending",
      rows: [
        { id: "days", label: "Days", options: ["Monday to Friday", "Every day"] },
        {
          id: "limit",
          label: "Emails a day from one address",
          options: ["20", "30", "50"],
          value: "30",
        },
      ],
    },
  ],
  booking: [
    {
      id: "meetings",
      title: "Meetings",
      rows: [
        {
          id: "gap",
          label: "Time between meetings",
          options: ["None", "10 minutes", "15 minutes", "30 minutes"],
          value: "15 minutes",
        },
        {
          id: "remind",
          label: "Remind guests",
          options: ["Never", "An hour before", "A day before"],
          value: "A day before",
        },
      ],
    },
  ],
  projects: [
    {
      id: "projects",
      title: "Projects",
      rows: [
        { id: "won", label: "Create a project when a deal is won", needs: ["crm"], on: false },
      ],
    },
  ],
};

/** The parts of a block's settings that make sense in this workspace. */
export function partsOf(block: Block, blocks: Block[]): SettingsPart[] {
  const has = (id: string) => blocks.some((entry) => entry.id === id);
  return (BLOCK_SETTINGS[block.id] ?? [])
    .map((part) => ({ ...part, rows: part.rows.filter((row) => (row.needs ?? []).every(has)) }))
    .filter((part) => part.rows.length > 0);
}

/** What was changed here, by "block/part/row". It lasts until a reload. */
let changed: Record<string, string | boolean> = {};
const watchers = new Set<() => void>();
const watch = (watcher: () => void) => {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
};
function change(key: string, value: string | boolean) {
  changed = { ...changed, [key]: value };
  watchers.forEach((watcher) => watcher());
}

/** One block's settings, all of them or one part. Whoever cannot change them sees them locked. */
export function BlockSettings({ block, part }: { block: Block; part?: string | undefined }) {
  const blocks = useBlocks();
  const manages = useManages();
  const values = useSyncExternalStore(watch, () => changed);
  const parts = partsOf(block, blocks).filter((entry) => !part || entry.id === part);
  if (parts.length === 0)
    return (
      <Section title={block.name}>
        <Nothing>{block.name} has no settings yet.</Nothing>
      </Section>
    );
  return (
    <>
      {!manages && (
        <p className="text-pretty text-text-2">
          Only the Owner and Admins can change these. Ask one of them if something should be
          different.
        </p>
      )}
      {parts.map((entry) => (
        <Section key={entry.id} title={entry.title}>
          <List>
            {entry.rows.map((row) => {
              const key = `${block.id}/${entry.id}/${row.id}`;
              const id = `set-${key.replaceAll("/", "-")}`;
              return (
                <SettingRow key={row.id} id={id} label={row.label} inline={"on" in row}>
                  {"on" in row ? (
                    <Switch
                      id={id}
                      checked={(values[key] as boolean | undefined) ?? row.on}
                      disabled={!manages}
                      onCheckedChange={(next) => change(key, next)}
                    />
                  ) : (
                    <Pick
                      id={id}
                      value={
                        (values[key] as string | undefined) ?? row.value ?? row.options[0] ?? ""
                      }
                      disabled={!manages}
                      onChange={(next) => change(key, next)}
                      options={row.options.map((value) => ({ value, label: value }))}
                    />
                  )}
                </SettingRow>
              );
            })}
          </List>
        </Section>
      ))}
    </>
  );
}

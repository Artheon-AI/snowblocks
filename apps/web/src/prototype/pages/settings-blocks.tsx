// PROTOTYPE ONLY. Settings, scope "Blocks": what a native block does for the whole workspace. The
// rows are samples. Which settings a block really gets is decided when that block is built. The CRM is
// built, so its parts bring pages of their own.
import { useSyncExternalStore, type ComponentType } from "react";

import { General, ImportExport, Statuses } from "../blocks/crm/connect/crm-settings";
import { AutomationServers, BlockAccounts, CrmMail } from "../blocks/crm/connect/pages";
import { FieldsSettings } from "../blocks/crm/fields-settings";
import type { Block } from "../data";
import { useBlocks, useManages } from "../nav";
import { useTweak } from "../tweaks";
import { Switch } from "../ui/switch";
import { List, Nothing, Pick, Section, SettingRow } from "./settings-parts";

const pipeline = import.meta.glob<{ DealsSettings: ComponentType<{ locked: boolean }> }>(
  "../blocks/crm/deals-settings.tsx",
  { eager: true },
);
const DealsSettings =
  Object.values(pipeline)[0]?.DealsSettings ??
  (() => (
    <Section title="Pipeline">
      <Nothing>It is on its way.</Nothing>
    </Section>
  ));

type Row = {
  id: string;
  label: string;
  /** Shown only when the workspace has all of these blocks too. */
  needs?: string[];
} & ({ on: boolean } | { options: string[]; value?: string });

/** A part is a few rows, or brings a page of its own. */
export type SettingsPart = {
  id: string;
  title: string;
  rows?: Row[];
  Body?: ComponentType<{ locked: boolean }>;
  /** Only while connections stand in the settings of each block. */
  connections?: boolean;
};

const BLOCK_SETTINGS: Record<string, SettingsPart[]> = {
  crm: [
    { id: "general", title: "General", Body: General },
    { id: "pipeline", title: "Pipeline", Body: DealsSettings },
    { id: "fields", title: "Fields", Body: FieldsSettings },
    { id: "statuses", title: "Statuses", Body: Statuses },
    { id: "mail", title: "Mail and calendar", Body: CrmMail },
    { id: "data", title: "Import and export", Body: ImportExport },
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
    {
      id: "accounts",
      title: "Accounts",
      connections: true,
      Body: () => <BlockAccounts use="outreach" />,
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
    {
      id: "accounts",
      title: "Accounts",
      connections: true,
      Body: () => <BlockAccounts use="booking" />,
    },
  ],
  automations: [
    { id: "servers", title: "Accounts and servers", connections: true, Body: AutomationServers },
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
export function partsOf(block: Block, blocks: Block[], inBlocks = false): SettingsPart[] {
  const has = (id: string) => blocks.some((entry) => entry.id === id);
  return (BLOCK_SETTINGS[block.id] ?? []).flatMap((part) => {
    if (part.connections && !inBlocks) return [];
    if (part.Body) return [part];
    const rows = (part.rows ?? []).filter((row) => (row.needs ?? []).every(has));
    return rows.length > 0 ? [{ ...part, rows }] : [];
  });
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
  const inBlocks = useTweak("crmConnections") === "blocks";
  const parts = partsOf(block, blocks, inBlocks).filter((entry) => !part || entry.id === part);
  if (parts.length === 0)
    return (
      <Section title={block.name}>
        <Nothing>{block.name} has no settings yet.</Nothing>
      </Section>
    );
  return (
    <>
      {!manages && !parts.every((entry) => PERSONAL.has(entry.id)) && (
        <p className="text-pretty text-text-2">
          Only the Owner and Admins can change these. Ask one of them if something should be
          different.
        </p>
      )}
      {parts.map((entry) =>
        entry.Body ? (
          <entry.Body key={entry.id} locked={!manages} />
        ) : (
          <Rows key={entry.id} block={block} part={entry} locked={!manages} />
        ),
      )}
    </>
  );
}
/** Parts in which everybody looks after something of their own. */
const PERSONAL = new Set(["mail", "accounts"]);

function Rows({ block, part, locked }: { block: Block; part: SettingsPart; locked: boolean }) {
  const values = useSyncExternalStore(watch, () => changed);
  return (
    <Section title={part.title}>
      <List>
        {(part.rows ?? []).map((row) => {
          const key = `${block.id}/${part.id}/${row.id}`;
          const id = `set-${key.replaceAll("/", "-")}`;
          return (
            <SettingRow key={row.id} id={id} label={row.label} inline={"on" in row}>
              {"on" in row ? (
                <Switch
                  id={id}
                  checked={(values[key] as boolean | undefined) ?? row.on}
                  disabled={locked}
                  onCheckedChange={(next) => change(key, next)}
                />
              ) : (
                <Pick
                  id={id}
                  value={(values[key] as string | undefined) ?? row.value ?? row.options[0] ?? ""}
                  disabled={locked}
                  onChange={(next) => change(key, next)}
                  options={row.options.map((value) => ({ value, label: value }))}
                />
              )}
            </SettingRow>
          );
        })}
      </List>
    </Section>
  );
}

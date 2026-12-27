// PROTOTYPE ONLY. The pages of the CRM's settings that belong to no part of its own: general ones,
// the statuses, and import and export with the trash. Pipeline and Fields come from their parts.
import { Download, FileInput } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { looksOnly, useBlocks } from "../../../nav";
import { List, ListRow, Nothing, Pick, Section, SettingRow } from "../../../pages/settings-parts";
import { Question } from "../../../shared/form-window";
import { Button } from "../../../ui/button";
import { Switch } from "../../../ui/switch";
import { openWindow } from "../actions";
import { exportRows } from "../bulk";
import { agoLabel } from "../dates";
import { statusOf } from "../derive";
import {
  inTrash,
  KIND_NAME,
  recordsOf,
  setConfig,
  undoImport,
  useCrm,
  type ImportRun,
  type Kind,
} from "../model";
import { OptionsEditor } from "../options-editor";
import { fieldsOf } from "../schema";
import { CurrencySection } from "./currencies";
import { change, useConnections, type Becomes } from "./store";

type Part = { locked: boolean };

// ---------------------------------------------------------------- general

export function General({ locked }: Part) {
  const { all } = useCrm().config;
  const has = (id: string) => blocks.some((block) => block.id === id);
  const blocks = useBlocks();
  const { becomes } = useConnections();
  const rules = { ...RULES, ...all.rules };
  const set = (patch: Partial<typeof RULES>) =>
    setConfig("Changed the settings of the CRM", { rules: { ...rules, ...patch } });
  return (
    <>
      <CurrencySection locked={locked} />
      <Section title="Deals">
        <List>
          <SettingRow id="crm-won" label="Won makes the company a customer" inline>
            <Switch
              id="crm-won"
              checked={rules.wonMakesCustomer}
              disabled={locked}
              onCheckedChange={(on) => set({ wonMakesCustomer: on })}
            />
          </SettingRow>
          {has("booking") && (
            <SettingRow id="crm-booked" label="A booked meeting starts a deal" inline>
              <Switch
                id="crm-booked"
                checked={rules.bookedStartsDeal}
                disabled={locked}
                onCheckedChange={(on) => set({ bookedStartsDeal: on })}
              />
            </SettingRow>
          )}
        </List>
      </Section>
      <Section title="New contacts">
        <List>
          <SettingRow id="crm-mail" label="From mail and calendar">
            <Pick
              id="crm-mail"
              value={becomes}
              disabled={locked}
              onChange={(next) => change({ becomes: next as Becomes })}
              options={BECOMES}
            />
          </SettingRow>
          {has("leads") && (
            <SettingRow id="crm-leads" label="From Leads">
              <Pick
                id="crm-leads"
                value={rules.leads}
                disabled={locked}
                onChange={(leads) => set({ leads })}
                options={[
                  { value: "reply", label: "After a reply or booking" },
                  { value: "hand", label: "Only by hand" },
                ]}
              />
            </SettingRow>
          )}
          {has("booking") && (
            <SettingRow id="crm-host" label="Whoever is booked owns the contact" inline>
              <Switch
                id="crm-host"
                checked={rules.hostOwns}
                disabled={locked}
                onCheckedChange={(on) => set({ hostOwns: on })}
              />
            </SettingRow>
          )}
        </List>
      </Section>
    </>
  );
}
const BECOMES: { value: Becomes; label: string }[] = [
  { value: "met", label: "Everyone we wrote to or met" },
  { value: "writes", label: "Everyone who writes to us" },
  { value: "nobody", label: "Only by hand" },
];
/** How the CRM behaves before somebody changes it. */
export const RULES = {
  wonMakesCustomer: true,
  leads: "reply",
  bookedStartsDeal: false,
  hostOwns: true,
};

// ---------------------------------------------------------------- statuses

export function Statuses({ locked }: Part) {
  const data = useCrm();
  const { statuses } = data.config.all;
  const used = (id: string) =>
    recordsOf(data, "company").filter((rec) => statusOf(data, rec) === id).length;
  if (locked)
    return (
      <Section title="Company statuses">
        <List>
          {statuses.map((status) => (
            <ListRow key={status.id} title={status.name} inline>
              <span className="text-text-2 tabular-nums">{used(status.id)}</span>
            </ListRow>
          ))}
        </List>
      </Section>
    );
  return (
    <Section title="Company statuses">
      <div className="py-(--space-3) [&_legend]:sr-only">
        <OptionsEditor
          legend="Status"
          add="Add a status"
          options={statuses}
          used={used}
          keepUsed
          least={1}
          onChange={(next) => {
            if (!next.some((status) => status.id === "customer"))
              return void toast("This one stays", {
                description: "A won deal gives it to its company. You can rename it.",
              });
            setConfig("Changed the statuses", { statuses: next });
          }}
        />
      </div>
    </Section>
  );
}

// ---------------------------------------------------------------- import and export

const KINDS: Kind[] = ["company", "person", "deal"];
const count = (kind: Kind, of: number) =>
  `${of.toLocaleString("en-GB")} ${of === 1 ? KIND_NAME[kind].one : KIND_NAME[kind].many}`;

export function ImportExport({ locked }: Part) {
  const data = useCrm();
  const [back, setBack] = useState<ImportRun>();
  const runs = Object.values(data.imports).sort((a, b) => b.at.localeCompare(a.at));
  const trash = inTrash(data);
  return (
    <>
      <Section
        title="Import"
        action={
          !locked && (
            <Button variant="outline" onClick={() => openWindow("import")}>
              <FileInput data-icon="inline-start" />
              Import a file
            </Button>
          )
        }
      >
        {runs.length === 0 ? (
          <Nothing>Nothing was imported yet.</Nothing>
        ) : (
          <List label="Past imports">
            {runs.map((run) => (
              <ListRow
                key={run.id}
                title={run.file}
                note={`${agoLabel(run.at)}, ${String(run.made)} added, ${String(run.updated)} changed`}
              >
                {run.undone ? (
                  <span className="text-text-2">Undone</span>
                ) : (
                  !locked && (
                    <Button variant="ghost" onClick={() => setBack(run)}>
                      Take back
                    </Button>
                  )
                )}
              </ListRow>
            ))}
          </List>
        )}
      </Section>
      {!looksOnly() && (
        <Section title="Export">
          <List label="Export">
            {KINDS.map((kind) => {
              const many = recordsOf(data, kind).length;
              const name = KIND_NAME[kind].many;
              return (
                <ListRow
                  key={kind}
                  inline
                  title={`${name.charAt(0).toUpperCase()}${name.slice(1)}`}
                  note={count(kind, many)}
                >
                  <Button
                    variant="outline"
                    aria-label={`Export ${name}`}
                    disabled={many === 0}
                    onClick={() => {
                      exportRows(
                        data,
                        recordsOf(data, kind).map((rec) => ({ key: rec.ref, rec })),
                        fieldsOf(data, kind).map((field) => ({ field: field.id })),
                        kind,
                        name,
                      );
                    }}
                  >
                    <Download data-icon="inline-start" />
                    CSV
                  </Button>
                </ListRow>
              );
            })}
          </List>
        </Section>
      )}
      <Section title="Trash">
        <List>
          <ListRow
            inline
            title={trash === 0 ? "Empty" : `${String(trash)} ${trash === 1 ? "thing" : "things"}`}
            note="Kept for 30 days"
          >
            <Button variant="outline" disabled={trash === 0} onClick={() => openWindow("trash")}>
              Open
            </Button>
          </ListRow>
        </List>
      </Section>
      {back && (
        <Question
          title={`Undo the import of ${back.file}?`}
          text={`What it added goes to the trash${back.updated > 0 ? `, and ${String(back.updated)} changed records get their old values back` : ""}.`}
          action="Undo import"
          destructive
          close={() => setBack(undefined)}
          onConfirm={() => {
            undoImport(back.id);
            toast(`The import of ${back.file} is undone`);
            setBack(undefined);
          }}
        />
      )}
    </>
  );
}

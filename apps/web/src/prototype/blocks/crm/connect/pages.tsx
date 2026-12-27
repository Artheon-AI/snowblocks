// PROTOTYPE ONLY. The pages about connections in Settings, for each place that the tweak "Where
// connections are" can put them. All of them are made of the same sections.
import { ChevronRight } from "lucide-react";
import { useState } from "react";

import { openSettings, useAdministrator, useManages } from "../../../nav";
import { List, Pick, Section, SettingRow } from "../../../pages/settings-parts";
import { useTweak } from "../../../tweaks";
import { Button } from "../../../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../../../ui/dialog";
import { Switch } from "../../../ui/switch";
import { openWindow, told } from "../actions";
import { useCrm } from "../model";
import { GoogleApp } from "./google-app";
import { MemberAccounts, MyAccount, NeverRead, placeOf, SharedAccounts } from "./parts";
import { Servers } from "./servers";
import {
  change,
  closeOpened,
  openedBy,
  setShare,
  useAccounts,
  useConnections,
  useMailbox,
  type Account,
  type Becomes,
  type Share,
  type Use,
} from "./store";

const SHARES: { value: Share; label: string }[] = [
  { value: "who", label: "Who and when" },
  { value: "subject", label: "Who, when and the subject" },
  { value: "all", label: "Everything" },
];

/** Your own account and what it lets others see. */
function Mine() {
  const own = useMailbox();
  const on = own === "connected" || own === "lost";
  return (
    <>
      <Section title="Your Google account">
        <MyAccount />
      </Section>
      {on && <Colleagues />}
      {on && (
        <Section title="Never read">
          <NeverRead everyone={false} />
        </Section>
      )}
    </>
  );
}

function Colleagues() {
  return (
    <Section title="What colleagues see">
      <List>
        <ShareRows label="Your mail" />
      </List>
    </Section>
  );
}

function ShareRows({ label }: { label: string }) {
  const { share } = useConnections();
  const data = useCrm();
  const opened = new Set(openedBy(data).map((id) => data.emails[id]?.thread)).size;
  return (
    <>
      <SettingRow id="mail-share" label={label}>
        <Pick
          id="mail-share"
          value={share}
          onChange={(next) => setShare(next as Share)}
          options={SHARES}
        />
      </SettingRow>
      {opened > 0 && share !== "all" && (
        <SettingRow label="Conversations you opened to them">
          <span className="text-text-2 tabular-nums">{opened}</span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => told("Only you can read your mail again", closeOpened(data))}
          >
            Close all
          </Button>
        </SettingRow>
      )}
    </>
  );
}

/** The same as `Mine` in one card, so that a page with everything on it stays short. */
function MineInOne() {
  const { never } = useConnections();
  const [editing, setEditing] = useState(false);
  return (
    <Section title="Yours">
      <MyAccount>
        <ShareRows label="Colleagues see" />
        <SettingRow label="Never read">
          <span className="text-text-2">
            {never.length === 0
              ? "Nothing"
              : `${never[0] ?? ""}${never.length > 1 ? ` and ${String(never.length - 1)} more` : ""}`}
          </span>
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            Change
          </Button>
        </SettingRow>
      </MyAccount>
      {editing && (
        <Dialog open onOpenChange={setEditing}>
          <DialogContent className="gap-(--space-2)">
            <DialogHeader>
              <DialogTitle>Never read</DialogTitle>
              <DialogDescription className="sr-only">Addresses and domains</DialogDescription>
            </DialogHeader>
            <div>
              <NeverRead everyone={false} />
            </div>
          </DialogContent>
        </Dialog>
      )}
    </Section>
  );
}

function Shared({ use }: { use?: Use }) {
  const manages = useManages();
  const own = useMailbox();
  return (
    <Section
      title="Shared accounts"
      {...(manages && own !== "unset"
        ? {
            action: (
              <Button variant="outline" onClick={() => openWindow("connect", { name: "shared" })}>
                Add an account
              </Button>
            ),
          }
        : {})}
    >
      <SharedAccounts {...(use ? { use } : {})} />
    </Section>
  );
}

function Members({ use }: { use?: Use }) {
  const { members } = useAccounts();
  const shown = members.filter((one: Account) => !use || one.uses.includes(use));
  return shown.length > 0 ? (
    <Section title="Your colleagues’ accounts">
      <MemberAccounts {...(use ? { use } : {})} />
    </Section>
  ) : null;
}

// ---------------------------------------------------------------- one: You and Workspace

export const YourConnections = () => <Mine />;
export function WorkspaceConnections() {
  const first = useMailbox() === "unset";
  return (
    <>
      {first && <GoogleApp />}
      <Shared />
      <Members />
      <Servers />
      {!first && <GoogleApp />}
    </>
  );
}

// ---------------------------------------------------------------- two: one page

/** "Yours" and "Shared" stand over their sections, because everything is on this page. */
export function AllConnections() {
  const administrator = useAdministrator();
  const own = useMailbox();
  const first = administrator && own === "unset";
  return (
    <>
      {first && <GoogleApp />}
      <MineInOne />
      <Shared />
      <Members />
      <Servers />
      {!first && <GoogleApp />}
    </>
  );
}

// ---------------------------------------------------------------- three: in each block

/** The accounts one block uses, in the settings of that block. */
export function BlockAccounts({ use }: { use: Use }) {
  const { uses } = useConnections();
  return (
    <>
      <Section title="Your Google account">
        <MyAccount chips={false} />
        {!uses.includes(use) && (
          <List className="border-t border-hair">
            <SettingRow id={`uses-${use}`} label="Use it here too" inline>
              <Switch
                id={`uses-${use}`}
                checked={false}
                onCheckedChange={() => change({ uses: [...uses, use] })}
              />
            </SettingRow>
          </List>
        )}
      </Section>
      {use === "outreach" && <Shared use="outreach" />}
      <Members use={use} />
    </>
  );
}
export const AutomationServers = () => (
  <>
    <Shared use="automations" />
    <Servers />
  </>
);

// ---------------------------------------------------------------- the CRM's own page

const BECOMES: { value: Becomes; label: string }[] = [
  { value: "met", label: "Those we wrote to or met" },
  { value: "writes", label: "Everyone who writes" },
  { value: "nobody", label: "Nobody" },
];

/** What the CRM takes out of mail and calendar, the same for everyone. */
export function CrmMail() {
  const inBlocks = useTweak("crmConnections") === "blocks";
  const { becomes, addCompany } = useConnections();
  const own = useMailbox();
  const manages = useManages();
  const administrator = useAdministrator();
  const first = inBlocks && administrator && own === "unset";
  return (
    <>
      {first && <GoogleApp />}
      {inBlocks ? (
        <Mine />
      ) : (
        <Section title="Your Google account">
          <MyAccount chips={false} />
          <button
            type="button"
            onClick={() => openSettings(placeOf("mine"))}
            className="-mx-(--space-4) flex min-h-(--item-h) w-[calc(100%+2*var(--space-4))] items-center justify-between rounded-b-xl border-t border-hair px-(--space-4) text-left text-text-2 hover:bg-(--wash-hover) hover:text-foreground"
          >
            All connections
            <ChevronRight aria-hidden className="size-4 text-icon" />
          </button>
        </Section>
      )}
      <Section title="New contacts">
        <List>
          <SettingRow id="mail-becomes" label="Becomes a contact">
            <Pick
              id="mail-becomes"
              value={becomes}
              disabled={!manages}
              onChange={(next) => change({ becomes: next as Becomes })}
              options={BECOMES}
            />
          </SettingRow>
          <SettingRow id="mail-company" label="Add the company of a work address" inline>
            <Switch
              id="mail-company"
              checked={addCompany && becomes !== "nobody"}
              disabled={!manages || becomes === "nobody"}
              onCheckedChange={(on) => change({ addCompany: on })}
            />
          </SettingRow>
        </List>
      </Section>
      <Section title="Never read for everyone">
        <NeverRead everyone locked={!manages} />
      </Section>
      {inBlocks && (
        <>
          <Members use="crm" />
          {!first && <GoogleApp />}
        </>
      )}
    </>
  );
}

// PROTOTYPE ONLY. The page of connections in Settings: the apps as cards, the accounts of one app,
// and a page for each account.
import { ArrowLeft, ChevronRight, Search } from "lucide-react";
import { useState, type ReactNode } from "react";

import { openSettings, useManages } from "../../../nav";
import {
  List,
  ListRow,
  Nothing,
  Section,
  SettingRow,
  SettingsCard,
  Status,
} from "../../../pages/settings-parts";
import { Question } from "../../../shared/form-window";
import { useProto } from "../../../state";
import { useTweak } from "../../../tweaks";
import { Button } from "../../../ui/button";
import { Input } from "../../../ui/input";
import { openWindow } from "../actions";
import { dayLabel } from "../dates";
import { firstName } from "../marks";
import { MY_ID, useCrm } from "../model";
import { CAN, CONNECTABLE, connectable, type Connectable } from "./catalog";
import { GoogleApp } from "./google-app";
import {
  Again,
  ALL,
  ConnectionIcon,
  ConnectionLine,
  IN_CRM,
  pageOf,
  useAutomationsMark,
  useUsedBy,
  useUses,
  WhoCan,
} from "./parts";
import {
  changeOne,
  disconnect,
  held,
  nameOf,
  useCrmAccount,
  useList,
  type Connection,
  type Use,
} from "./store";
import { openConnect } from "./window";

export function ConnectionsPage() {
  const rest = useProto((s) => s.settings)?.slice(ALL.length + 1) ?? "";
  const list = useList();
  const one = list.find((entry) => entry.id === rest);
  const app = rest.startsWith("app-") ? connectable(rest.slice(4)) : undefined;
  if (one) return <OnePage one={one} />;
  if (app) return <AppPage app={app} />;
  return <Apps list={list} />;
}
export const GoogleAppPage = () => <GoogleApp />;

// ---------------------------------------------------------------- everything

type Card = {
  id: string;
  app: string;
  name: string;
  line: ReactNode;
  used: boolean;
  open: () => void;
};

/** What a card says under its name: the accounts of the app, or what the app is for. */
function lineOf(accounts: Connection[], about: string): ReactNode {
  const [first] = accounts;
  if (!first) return about;
  if (accounts.some((one) => one.state === "lost"))
    return <Status tone="danger">Permission lost</Status>;
  return (
    <Status tone="success">
      {accounts.length === 1 ? first.name : `${String(accounts.length)} accounts`}
    </Status>
  );
}

/** Every app side by side, the connected ones first. A server of one's own has a card of its own. */
function Apps({ list }: { list: Connection[] }) {
  const [query, setQuery] = useState("");
  const all = useTweak("crmApps") !== "google";
  const apps = all ? CONNECTABLE : CONNECTABLE.slice(0, 1);
  const text = query.trim().toLowerCase();
  const cards: Card[] = [
    ...apps
      .filter((app) => `${app.name} ${app.about} ${app.also}`.toLowerCase().includes(text))
      .map((app) => {
        const accounts = list.filter((one) => one.app === app.id);
        const used = accounts.length > 0;
        return {
          id: app.id,
          app: app.id,
          name: app.name,
          line: lineOf(accounts, app.about),
          used,
          open: () => (used ? openSettings(`${ALL}/app-${app.id}`) : openConnect(app.id)),
        };
      }),
    ...list
      .filter((one) => all && !connectable(one.app) && one.name.toLowerCase().includes(text))
      .map((one) => ({
        id: one.id,
        app: one.app,
        name: one.name,
        line: lineOf([{ ...one, name: "Connected" }], ""),
        used: true,
        open: () => openSettings(pageOf(one)),
      })),
  ];
  const none = cards.length === 0;
  if (all)
    cards.push({
      id: "another",
      app: "",
      name: "Another app",
      line: "With an MCP address",
      used: false,
      open: () => openWindow("connect", { name: "server" }),
    });
  return (
    <Section
      title="Connections"
      bare
      {...(all ? { action: <FindApp query={query} onChange={setQuery} /> } : {})}
    >
      {none && (
        <p role="status" className="text-pretty text-text-2">
          No app is called “{query.trim()}”. You can add it by its address.
        </p>
      )}
      <ul aria-label="Apps" className="grid gap-(--space-2) sm:grid-cols-2">
        {cards
          .toSorted((a, b) => Number(b.used) - Number(a.used))
          .map((card) => (
            <li key={card.id} className="flex">
              <button
                type="button"
                onClick={card.open}
                className="surface-card press flex min-h-16 w-full items-center gap-3 rounded-xl px-(--space-3) py-(--space-2-5) text-left hover:bg-(--card-hover) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid"
              >
                <ConnectionIcon app={card.app} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium">{card.name}</span>
                  <span className="truncate text-text-2 *:max-w-full *:truncate">{card.line}</span>
                </span>
                <ChevronRight aria-hidden className="size-4 shrink-0 text-icon" />
              </button>
            </li>
          ))}
      </ul>
    </Section>
  );
}

function FindApp({ query, onChange }: { query: string; onChange: (query: string) => void }) {
  return (
    <div className="relative w-44">
      <Search
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-icon"
      />
      <Input
        type="search"
        aria-label="Search apps"
        placeholder="Search apps"
        value={query}
        onChange={(event) => onChange(event.target.value)}
        className="pl-8.5"
      />
    </div>
  );
}

// ---------------------------------------------------------------- one app, one connection

function Back({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className="-mb-(--space-4) -ml-2 self-start font-normal text-text-2"
      onClick={() => openSettings(to)}
    >
      <ArrowLeft data-icon="inline-start" />
      {children}
    </Button>
  );
}
function Head({
  app,
  title,
  line,
  children,
}: {
  app: string;
  title: string;
  line: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-center gap-x-(--space-4) gap-y-(--space-3)">
      <ConnectionIcon app={app} size="lg" />
      <div className="min-w-0 flex-1 basis-52">
        <h2 className="type-title text-lg">{title}</h2>
        <p className="wrap-anywhere text-text-2">{line}</p>
      </div>
      {children}
    </header>
  );
}

/** The accounts of one app. */
function AppPage({ app }: { app: Connectable }) {
  const list = useList().filter((one) => one.app === app.id);
  return (
    <>
      <Back to={ALL}>Connections</Back>
      <Head app={app.id} title={app.name} line={app.about}>
        <Button variant="outline" onClick={() => openConnect(app.id)}>
          Connect another
        </Button>
      </Head>
      <SettingsCard>
        {list.length > 0 ? (
          <List label="Accounts">
            {list.map((one) => (
              <ConnectionLine key={one.id} one={one} />
            ))}
          </List>
        ) : (
          <Nothing>Nothing is connected yet.</Nothing>
        )}
      </SettingsCard>
    </>
  );
}

/** The page a connection is listed on. */
const backOf = (one: Connection) => (connectable(one.app) ? `${ALL}/app-${one.app}` : ALL);

function OnePage({ one }: { one: Connection }) {
  const manages = useManages();
  const [asking, setAsking] = useState(false);
  const mine = one.by === MY_ID;
  const can = mine || manages;
  const name = nameOf(one.app);
  return (
    <>
      <Back to={backOf(one)}>{connectable(one.app) ? name : "Connections"}</Back>
      <Head app={one.app} title={name} line={one.name}>
        {one.state === "lost" && (
          <>
            <Status tone="danger">Permission lost</Status>
            <Again one={one} />
          </>
        )}
      </Head>
      <SettingsCard>
        <List>
          <SettingRow label="Who can use it">
            <WhoCan one={one} locked={!can} onChange={(open) => changeOne(one.id, { open })} />
          </SettingRow>
          <SettingRow label={one.can ? "It can reach" : "It brings"}>
            <span className="text-text-2">
              {one.can
                ? one.can.map((what) => CAN[what].name).join(", ")
                : `${String(one.tools ?? 0)} tools`}
            </span>
          </SettingRow>
          <SettingRow label="Connected">
            <span className="text-text-2">
              {dayLabel(one.since)} by {mine ? "you" : firstName(one.by)}
            </span>
          </SettingRow>
        </List>
      </SettingsCard>
      <UsedBy one={one} />
      {can && (
        <Button
          variant="outline"
          className="self-start text-destructive hover:text-destructive"
          onClick={() => setAsking(true)}
        >
          Disconnect
        </Button>
      )}
      {asking && <AskDisconnect one={one} close={() => setAsking(false)} />}
    </>
  );
}

const PAGE: Partial<Record<Use, string>> = {
  crm: IN_CRM,
  outreach: "blocks/outreach/connections",
  booking: "blocks/booking/connections",
};
const DOES: Record<Use, string> = {
  crm: "Reads your mail and calendar",
  inbox: "Shows its mail to the team",
  outreach: "Sends from it",
  booking: "Keeps your calendar free of double bookings",
};
function UsedBy({ one }: { one: Connection }) {
  const uses = useUses().filter((use) => one.uses.includes(use.id as Use));
  const automations = useAutomationsMark();
  if (uses.length + one.automations.length === 0)
    return (
      <Section title="Used by">
        <Nothing>Nothing uses it yet.</Nothing>
      </Section>
    );
  return (
    <Section title="Used by">
      <List label="Used by">
        {uses.map(({ id, name, mark }) => {
          const page = PAGE[id as Use];
          return (
            <ListRow key={id} inline media={mark} title={name} description={DOES[id as Use]}>
              {page && (
                <Button variant="outline" size="sm" onClick={() => openSettings(page)}>
                  Change
                </Button>
              )}
            </ListRow>
          );
        })}
        {one.automations.map((name) => (
          <ListRow key={name} inline media={automations} title={name} description="Automation" />
        ))}
      </List>
    </Section>
  );
}

function AskDisconnect({ one, close }: { one: Connection; close: () => void }) {
  const used = useUsedBy(one);
  const crm = useCrmAccount()?.id === one.id;
  const { emails, meetings } = held(useCrm());
  return (
    <Question
      title={`Disconnect ${one.app === "gmail" ? one.name : nameOf(one.app)}?`}
      text={
        <>
          {used ? `${used} stop using it at once.` : "Nothing uses it."}
          {crm &&
            ` ${String(emails)} emails and ${String(meetings)} meetings leave the CRM. Contacts, companies and notes stay.`}
        </>
      }
      action="Disconnect"
      destructive
      close={close}
      onConfirm={() => {
        close();
        openSettings(backOf(one));
        disconnect(one);
      }}
    />
  );
}

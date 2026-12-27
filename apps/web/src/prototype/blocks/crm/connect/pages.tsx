// PROTOTYPE ONLY. The page of connections in Settings: every account there is, a page for each of
// them, and the apps to connect. The tweak "Connections page" says how accounts and apps are laid out.
import { ArrowLeft, ChevronRight, Search } from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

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
  useAutomationsMark,
  useUsedBy,
  useUses,
  WhoCan,
} from "./parts";
import {
  changeOne,
  disconnect,
  held,
  isYours,
  nameOf,
  useCrmAccount,
  useList,
  type Connection,
  type Use,
} from "./store";
import { openConnect } from "./window";

/** What can be connected now: all apps, or only Google as in the first version. */
function useApps(): Connectable[] {
  return useTweak("crmApps") === "google" ? CONNECTABLE.slice(0, 1) : CONNECTABLE;
}

export function ConnectionsPage() {
  const rest = useProto((s) => s.settings)?.slice(ALL.length + 1) ?? "";
  const list = useList();
  const one = list.find((entry) => entry.id === rest);
  const app = rest.startsWith("app-") ? connectable(rest.slice(4)) : undefined;
  if (one) return <OnePage one={one} />;
  if (app) return <AppPage app={app} />;
  return <Everything forCrm={rest === "for-crm"} />;
}
export const GoogleAppPage = () => <GoogleApp />;

// ---------------------------------------------------------------- everything

function Everything({ forCrm }: { forCrm: boolean }) {
  const look = useTweak("crmConnections");
  const list = useList();
  const apps = useApps();
  const [only] = apps;
  const single = apps.length === 1 && only;
  const connect = (
    <Button
      variant={list.length === 0 ? "default" : "outline"}
      onClick={() => (single ? openConnect(single.id) : openWindow("connect", { name: "add" }))}
    >
      {single ? `Connect ${single.name}` : "Connect an app"}
    </Button>
  );
  return (
    <>
      {forCrm && <ForCrm />}
      {look === "cards" ? (
        <Apps title="Connections" apps={apps} list={list} />
      ) : (
        <>
          <Accounts list={list} {...(look === "rows" && !forCrm ? { action: connect } : {})} />
          {look === "both" && <Apps title="Connect an app" apps={apps} />}
        </>
      )}
    </>
  );
}

/** Somebody came from the CRM for an account, and goes back with one. */
function ForCrm() {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-(--space-2) rounded-xl bg-accent-soft px-(--space-4) py-(--space-3)">
      <p className="min-w-0 flex-1 basis-52 text-pretty">The CRM needs your mail and calendar.</p>
      <Button variant="outline" onClick={() => openSettings(IN_CRM)}>
        Back
      </Button>
      <Button onClick={() => openWindow("connect")}>Connect Google</Button>
    </div>
  );
}

function Accounts({ list, action }: { list: Connection[]; action?: ReactNode }) {
  const yours = list.filter(isYours);
  const shared = list.filter((one) => !isYours(one));
  const lines = (some: Connection[], label: string) => (
    <List label={label}>
      {some.map((one) => (
        <ConnectionLine key={one.id} one={one} />
      ))}
    </List>
  );
  return (
    <>
      <Section title="Your connections" {...(action ? { action } : {})}>
        {yours.length > 0 ? (
          lines(yours, "Your connections")
        ) : (
          <Nothing>Nothing is connected yet.</Nothing>
        )}
      </Section>
      {shared.length > 0 && <Section title="Shared">{lines(shared, "Shared connections")}</Section>}
    </>
  );
}

/** Apps side by side. With `list` each says how many accounts it has, and opens them. */
function Apps({ title, apps, list }: { title: string; apps: Connectable[]; list?: Connection[] }) {
  const [query, setQuery] = useState("");
  const found = findApps(apps, query);
  const of = (app: string) => (list ?? []).filter((one) => one.app === app);
  // An app somebody already uses comes first.
  const sorted = list
    ? found.toSorted((a, b) => Number(of(b.id).length > 0) - Number(of(a.id).length > 0))
    : found;
  return (
    <Section
      title={title}
      bare
      {...(apps.length > 1 ? { action: <FindApp query={query} onChange={setQuery} /> } : {})}
    >
      <AppGrid
        apps={sorted}
        query={query}
        onPick={(app) =>
          of(app.id).length > 0 ? openSettings(`${ALL}/app-${app.id}`) : openConnect(app.id)
        }
        state={(app) => {
          const accounts = of(app.id);
          if (accounts.length === 0) return undefined;
          if (accounts.some((one) => one.state === "lost"))
            return <Status tone="danger">Connect again</Status>;
          return (
            <Status tone="success">
              {accounts.length === 1
                ? (accounts[0] as Connection).name
                : `${String(accounts.length)} accounts`}
            </Status>
          );
        }}
      />
    </Section>
  );
}

export function findApps(apps: Connectable[], query: string): Connectable[] {
  const text = query.trim().toLowerCase();
  return text
    ? apps.filter((app) => `${app.name} ${app.about} ${app.also}`.toLowerCase().includes(text))
    : apps;
}
export function FindApp({
  query,
  onChange,
  autoFocus = false,
  className,
}: {
  query: string;
  onChange: (query: string) => void;
  autoFocus?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("relative w-44", className)}>
      <Search
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-icon"
      />
      <Input
        type="search"
        aria-label="Search apps"
        placeholder="Search apps"
        autoFocus={autoFocus}
        value={query}
        onChange={(event) => onChange(event.target.value)}
        className="pl-8.5"
      />
    </div>
  );
}

export function AppGrid({
  apps,
  query,
  onPick,
  state,
  own = true,
}: {
  apps: Connectable[];
  query: string;
  onPick: (app: Connectable) => void;
  /** What stands under the name in place of what the app is for. */
  state?: (app: Connectable) => ReactNode;
  /** Offer a server of one's own too. */
  own?: boolean;
}) {
  const more = useMore() && own;
  const card =
    "surface-card press flex min-h-16 items-center gap-3 rounded-xl px-(--space-3) py-(--space-2-5) text-left hover:bg-(--card-hover) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid";
  return (
    <>
      <ul aria-label="Apps" className="grid gap-(--space-2) sm:grid-cols-2">
        {apps.map((app) => (
          <li key={app.id} className="flex">
            <button type="button" onClick={() => onPick(app)} className={cn(card, "w-full")}>
              <ConnectionIcon app={app.id} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-medium">{app.name}</span>
                <span className="truncate text-text-2 *:max-w-full *:truncate">
                  {state?.(app) ?? app.about}
                </span>
              </span>
              <ChevronRight aria-hidden className="size-4 shrink-0 text-icon" />
            </button>
          </li>
        ))}
        {more && (
          <li className="flex">
            <button
              type="button"
              onClick={() => openWindow("connect", { name: "server" })}
              className={cn(card, "w-full")}
            >
              <ConnectionIcon app="" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-medium">Another app</span>
                <span className="truncate text-text-2">With an MCP address</span>
              </span>
              <ChevronRight aria-hidden className="size-4 shrink-0 text-icon" />
            </button>
          </li>
        )}
      </ul>
      {apps.length === 0 && (
        <p role="status" className="text-pretty text-text-2">
          No app is called “{query.trim()}”.{more ? " You can add it by its address." : ""}
        </p>
      )}
    </>
  );
}
const useMore = () => useTweak("crmApps") !== "google";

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

/** The accounts of one app, where apps stand side by side. */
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

function OnePage({ one }: { one: Connection }) {
  const manages = useManages();
  const [asking, setAsking] = useState(false);
  const cards = useTweak("crmConnections") === "cards";
  const mine = one.by === MY_ID;
  const can = mine || manages;
  const name = nameOf(one.app);
  return (
    <>
      <Back to={cards && connectable(one.app) ? `${ALL}/app-${one.app}` : ALL}>
        {cards ? name : "Connections"}
      </Back>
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
  const cards = useTweak("crmConnections") === "cards";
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
        openSettings(cards ? `${ALL}/app-${one.app}` : ALL);
        disconnect(one);
      }}
    />
  );
}

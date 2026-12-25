// PROTOTYPE ONLY. Settings, scope "You": your account on this instance, and what follows you.
import { ArrowRight } from "lucide-react";
import { useState } from "react";

import { AGENT } from "../data";
import { openOverlay, openSettings, setExternalDirect, useBlocks, useWorkspace } from "../nav";
import { FormWindow, Question, TextField } from "../shared/form-window";
import { ActorAvatar, BlockIcon } from "../shared/identity";
import { useProto } from "../state";
import { setTweak, useTweak } from "../tweaks";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import {
  List,
  ListRow,
  Nothing,
  Notice,
  Pick,
  Section,
  Segmented,
  SettingRow,
  SettingsCard,
} from "./settings-parts";

// ---------------------------------------------------------------- account

type Device = { id: string; name: string; since: string; current?: boolean };
const DEVICES: Device[] = [
  { id: "here", name: "This device", since: "21 Dec 2026, 08:04", current: true },
  { id: "phone", name: "Browser", since: "19 Dec 2026, 18:22" },
  { id: "terminal", name: "Terminal", since: "3 Dec 2026, 11:40" },
];

/** What the live app has under You, and the name and photo people see. */
export function AccountPage() {
  const { instance } = useWorkspace();
  const theme = useTweak("theme");
  const look = useTweak("look");
  const [email, setEmail] = useState(instance.account.email);
  const [name, setName] = useState(instance.account.name);
  const [asking, setAsking] = useState<"name" | "email" | "password">();
  const [notice, setNotice] = useState("");
  const [devices, setDevices] = useState(DEVICES);
  const [changes, setChanges] = useState([
    { what: "You changed your password", at: "14 Aug 2026, 10:31" },
  ]);
  const done = (what: string, said: string) => {
    setChanges((list) => [{ what, at: "Just now" }, ...list]);
    setNotice(said);
    setAsking(undefined);
  };
  return (
    <>
      <Section title="Appearance">
        <List>
          <SettingRow roomy label="Theme on this device">
            <Segmented
              label="Theme"
              value={theme}
              onChange={(next) => setTweak("theme", next)}
              options={[
                { value: "system", label: "System" },
                { value: "light", label: "Light" },
                { value: "dark", label: "Dark" },
              ]}
            />
          </SettingRow>
          <SettingRow roomy label="Look on this device">
            <Segmented
              label="Look"
              value={look === "compact" ? "compact" : "default"}
              onChange={(next) => setTweak("look", next)}
              options={[
                { value: "default", label: "Default" },
                { value: "compact", label: "Compact" },
              ]}
            />
          </SettingRow>
        </List>
      </Section>

      <div className="flex flex-col gap-(--space-2)">
        <p className="wrap-anywhere text-text-2">
          Signed in as <strong>{instance.account.username}</strong>
        </p>
        <Section title="You" bare>
          <SettingsCard>
            <List>
              <ListRow
                roomy
                media={<ActorAvatar who={{ type: "person", name: instance.account.username }} />}
                title="Photo"
              >
                <Button variant="outline" aria-label="Upload a photo">
                  Upload
                </Button>
              </ListRow>
              <ListRow roomy title="Name" description={name}>
                <Button
                  variant="outline"
                  aria-label="Change name"
                  onClick={() => setAsking("name")}
                >
                  Change
                </Button>
              </ListRow>
              <ListRow roomy title="Email address" description={email}>
                <Button
                  variant="outline"
                  aria-label="Change email address"
                  onClick={() => setAsking("email")}
                >
                  Change
                </Button>
              </ListRow>
              <ListRow
                roomy
                title="Password"
                description="Changing it logs you out everywhere else."
              >
                <Button
                  variant="outline"
                  aria-label="Change password"
                  onClick={() => setAsking("password")}
                >
                  Change
                </Button>
              </ListRow>
            </List>
            <Notice>{notice}</Notice>
          </SettingsCard>
          <SettingsCard>
            <h3 className="py-(--space-3) font-medium">Active sessions</h3>
            <ul>
              {devices.map((device) => (
                <li
                  key={device.id}
                  className="flex items-center justify-between gap-2 border-t border-hair py-(--space-3)"
                >
                  <div className="min-w-0">
                    <p className="font-medium">{device.name}</p>
                    <p className="text-xs text-text-2">{device.since}</p>
                  </div>
                  <Button
                    variant="outline"
                    aria-label={`Log out ${device.current ? "this device" : device.name}`}
                    onClick={() => {
                      if (device.current) openOverlay("entry/signin");
                      else setDevices((list) => list.filter((entry) => entry.id !== device.id));
                    }}
                  >
                    Log out
                  </Button>
                </li>
              ))}
            </ul>
          </SettingsCard>
          <SettingsCard className="pb-(--space-3)">
            <h3 className="py-(--space-3) font-medium">Recent changes</h3>
            <ul className="flex flex-col gap-(--space-2-5)">
              {changes.map(({ what, at }) => (
                <li key={what + at}>
                  <p className="text-pretty wrap-anywhere">{what}</p>
                  <p className="text-xs text-text-2">{at}</p>
                </li>
              ))}
            </ul>
            <p className="mt-(--space-3) text-pretty text-text-2">
              If one of these wasn’t you, change your password.
            </p>
          </SettingsCard>
        </Section>
      </div>
      {asking === "name" && (
        <ChangeName
          name={name}
          close={() => setAsking(undefined)}
          done={(next) => {
            setName(next);
            setNotice("Your name is changed.");
            setAsking(undefined);
          }}
        />
      )}
      {asking === "email" && (
        <ChangeEmail
          close={() => setAsking(undefined)}
          done={(next) => {
            setEmail(next);
            done("You changed your email address", "Your email address is changed.");
          }}
        />
      )}
      {asking === "password" && (
        <ChangePassword
          close={() => setAsking(undefined)}
          done={() => {
            setDevices((list) => list.filter((device) => device.current));
            done(
              "You changed your password",
              "Your password is changed. You’re logged out everywhere else.",
            );
          }}
        />
      )}
    </>
  );
}

function ChangeName({
  name,
  close,
  done,
}: {
  name: string;
  close: () => void;
  done: (name: string) => void;
}) {
  const [next, setNext] = useState(name);
  const [invalid, setInvalid] = useState(false);
  return (
    <FormWindow
      title="Change your name"
      description="People see it beside your username."
      submit="Save"
      close={close}
      onSubmit={() => {
        const clean = next.trim();
        if (!clean || clean.length > 100) setInvalid(true);
        else done(clean);
      }}
    >
      <TextField
        label="Name"
        value={next}
        onChange={(value) => {
          setNext(value);
          setInvalid(false);
        }}
        error={invalid && "Use 1 to 100 characters."}
      />
    </FormWindow>
  );
}

function ChangeEmail({ close, done }: { close: () => void; done: (email: string) => void }) {
  const [email, setEmail] = useState("");
  const [current, setCurrent] = useState("");
  const [wrong, setWrong] = useState(false);
  return (
    <Question
      title="Change your email address"
      text="From then on you sign in with the new one or your username."
      action="Change email address"
      close={close}
      onConfirm={() => {
        if (!/^\S+@\S+\.\S+$/.test(email)) setWrong(true);
        else if (current) done(email);
      }}
    >
      <TextField
        label="New email address"
        type="email"
        value={email}
        onChange={(next) => {
          setEmail(next);
          setWrong(false);
        }}
        error={wrong && "Enter an email address, like name@example.com."}
      />
      <TextField label="Current password" type="password" value={current} onChange={setCurrent} />
    </Question>
  );
}

function ChangePassword({ close, done }: { close: () => void; done: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [short, setShort] = useState(false);
  return (
    <Question
      title="Change your password"
      text="This logs you out everywhere else, and changes that aren’t saved there yet are lost."
      action="Change password"
      close={close}
      onConfirm={() => {
        if (next.length < 15) setShort(true);
        else if (current) done();
      }}
    >
      <TextField label="Current password" type="password" value={current} onChange={setCurrent} />
      <TextField
        label="New password"
        type="password"
        value={next}
        onChange={(value) => {
          setNext(value);
          setShort(false);
        }}
        hint="At least 15 characters."
        error={short && "Use at least 15 characters."}
      />
    </Question>
  );
}

// ---------------------------------------------------------------- preferences

export function PreferencesPage() {
  const externalDirect = useProto((s) => s.externalDirect);
  return (
    <>
      <Section title="Starting and opening">
        <List>
          <SettingRow id="pref-start" label="Start page">
            <Pick
              id="pref-start"
              defaultValue="resume"
              options={[
                { value: "home", label: "Home" },
                { value: "inbox", label: "Inbox" },
                { value: "resume", label: "Where I left off" },
              ]}
            />
          </SettingRow>
          <SettingRow id="pref-external-direct" label="Open external blocks straight away">
            <Switch
              id="pref-external-direct"
              checked={externalDirect}
              onCheckedChange={(next) => setExternalDirect(next)}
            />
          </SettingRow>
          <SettingRow id="pref-external" label="External blocks on a phone">
            <Switch id="pref-external" defaultChecked />
          </SettingRow>
          <SettingRow id="pref-motion" label="Reduce motion">
            <Switch id="pref-motion" />
          </SettingRow>
        </List>
      </Section>

      <Section title="Language and dates">
        <List>
          <SettingRow id="pref-language" label="Language">
            <Pick
              id="pref-language"
              options={[
                { value: "en", label: "English" },
                { value: "nl", label: "Nederlands" },
                { value: "de", label: "Deutsch" },
              ]}
            />
          </SettingRow>
          <SettingRow id="pref-week" label="Week starts on">
            <Pick
              id="pref-week"
              options={[
                { value: "mon", label: "Monday" },
                { value: "sun", label: "Sunday" },
              ]}
            />
          </SettingRow>
          <SettingRow label="Time">
            <Segmented
              label="Time"
              defaultValue="24"
              options={[
                { value: "24", label: "14:30" },
                { value: "12", label: "2:30 pm" },
              ]}
            />
          </SettingRow>
        </List>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- notifications

const BLOCK_SENDS: Record<string, string> = {
  leads: "Finished imports and research",
  outreach: "Replies, bounces and paused sequences",
  crm: "Changes to records you own, and notes left for you",
  booking: "New, moved and cancelled meetings",
  content: "Comments on your drafts",
  advertising: "Budgets that run out",
  knowledge: "Mentions",
  projects: "Work assigned to you, and mentions",
  automations: "One summary per automation run",
};

const SEND_OPTIONS = [
  { value: "all", label: "Everything" },
  { value: "direct", label: "Only what names me" },
  { value: "none", label: "Nothing" },
];

export function NotificationsPage() {
  const blocks = useBlocks();
  const senders = blocks.filter((block) => block.kind !== "external");
  return (
    <>
      <Section title="Needs you">
        <List>
          <ListRow inline title="Approvals and questions from automations">
            <span className="text-text-2">Always on</span>
          </ListRow>
          <ListRow inline title="Sign-ins that ran out">
            <span className="text-text-2">Always on</span>
          </ListRow>
        </List>
      </Section>

      <Section title="From blocks">
        {senders.length === 0 ? (
          <Nothing>This workspace has no blocks that send anything yet.</Nothing>
        ) : (
          <List>
            {senders.map((block) => (
              <ListRow
                key={block.id}
                media={<BlockIcon block={block} variant="tile" size="sm" />}
                title={block.name}
                note={BLOCK_SENDS[block.id] ?? "Updates from this block"}
              >
                <Pick
                  label={`What ${block.name} sends`}
                  defaultValue={block.id === "leads" || block.id === "content" ? "direct" : "all"}
                  options={SEND_OPTIONS}
                />
              </ListRow>
            ))}
          </List>
        )}
      </Section>

      <Section title="Your agent">
        <List>
          <ListRow
            media={<ActorAvatar who={{ type: "agent", name: AGENT.name }} />}
            title={`${AGENT.name} never notifies you`}
          >
            <Button variant="ghost" onClick={() => openSettings("you/agents")}>
              Recent activity
              <ArrowRight data-icon="inline-end" />
            </Button>
          </ListRow>
        </List>
      </Section>

      <Section title="Outside Snowblocks">
        <List>
          <SettingRow id="notify-desktop" label="Desktop notifications">
            <Switch id="notify-desktop" defaultChecked />
          </SettingRow>
        </List>
      </Section>
    </>
  );
}

// PROTOTYPE ONLY. The last page in the settings of a block: which account it uses. The accounts
// themselves are on the page of connections.
import { useState } from "react";

import { useAdministrator } from "../../../nav";
import { List, Pick, Section, SettingRow } from "../../../pages/settings-parts";
import { Question } from "../../../shared/form-window";
import { Button } from "../../../ui/button";
import { Switch } from "../../../ui/switch";
import { useCrm } from "../model";
import { NeverWindow } from "./never";
import { AccountSelect, Again, connectForCrm, ConnectionIcon } from "./parts";
import {
  held,
  isYours,
  readFrom,
  setShare,
  setUse,
  useConnections,
  useCrmAccount,
  useList,
  useMailbox,
  type Connection,
  type Share,
} from "./store";
import { openConnect } from "./window";

const SHARES: { value: Share; label: string }[] = [
  { value: "who", label: "Who and when" },
  { value: "subject", label: "Who, when and the subject" },
  { value: "all", label: "Everything" },
];

/** An administrator sets Google up on the way, so only the others have to ask for it. */
function useWaits(): boolean {
  const administrator = useAdministrator();
  return useMailbox() === "unset" && !administrator;
}
const Waits = () => (
  <span className="text-text-2">Ask an administrator to add your company’s Google app</span>
);

export function CrmConnections() {
  const mine = useList().filter((one) => one.app === "gmail" && isYours(one));
  const account = useCrmAccount();
  const { share, never, neverAll, reading } = useConnections();
  const waits = useWaits();
  const data = useCrm();
  const [editing, setEditing] = useState(false);
  // The account to read from now on, or null for none.
  const [next, setNext] = useState<Connection | null>();
  const blocked = [...never, ...neverAll];
  return (
    <Section title="Your mail and calendar">
      <List>
        <SettingRow id="crm-account" label="Google account">
          {waits ? (
            <Waits />
          ) : mine.length === 0 ? (
            <Button id="crm-account" onClick={connectForCrm}>
              Connect Google
            </Button>
          ) : (
            <>
              {account?.state === "lost" && <Again one={account} />}
              <AccountSelect
                id="crm-account"
                label="Google account"
                from={mine}
                value={account}
                onChange={(one) => (account ? setNext(one) : readFrom(one))}
                onConnect={connectForCrm}
                onStop={() => setNext(null)}
              />
            </>
          )}
        </SettingRow>
        {reading && !reading.finished && (
          <SettingRow label="Reading your mailbox">
            <span className="text-text-2 tabular-nums">{reading.done} %</span>
          </SettingRow>
        )}
        {account && (
          <>
            <SettingRow id="mail-share" label="Colleagues see">
              <Pick
                id="mail-share"
                value={share}
                onChange={(value) => setShare(value as Share)}
                options={SHARES}
              />
            </SettingRow>
            <SettingRow label="Never read">
              <Button variant="outline" className="font-normal" onClick={() => setEditing(true)}>
                {blocked.length === 0
                  ? "Nothing"
                  : `${String(blocked.length)} ${blocked.length === 1 ? "address" : "addresses"}`}
              </Button>
            </SettingRow>
          </>
        )}
      </List>
      {editing && <NeverWindow close={() => setEditing(false)} />}
      {next !== undefined && account && (
        <Question
          title={next ? `Read ${next.name} instead?` : "Stop reading your mail?"}
          text={`${String(held(data).emails)} emails and ${String(held(data).meetings)} meetings from ${account.name} leave the CRM. Contacts, companies and notes stay.`}
          action={next ? "Change account" : "Stop"}
          close={() => setNext(undefined)}
          onConfirm={() => {
            setNext(undefined);
            readFrom(next ?? undefined);
          }}
        />
      )}
    </Section>
  );
}

/** One account of your own whose calendar is kept free of double bookings. */
export function BookingConnections() {
  const mine = useList().filter((one) => one.app === "gmail" && isYours(one));
  const account = mine.find((one) => one.uses.includes("booking"));
  const waits = useWaits();
  const choose = (next: Connection | undefined) => {
    if (account) setUse(account, "booking", false);
    if (next) setUse(next, "booking", true);
  };
  return (
    <Section title="Your calendar">
      <List>
        <SettingRow id="booking-account" label="Google account">
          {waits ? (
            <Waits />
          ) : (
            <AccountSelect
              id="booking-account"
              label="Google account"
              from={mine}
              value={account}
              onChange={choose}
              onConnect={() => openConnect("gmail", (one) => setUse(one, "booking", true))}
              onStop={() => choose(undefined)}
            />
          )}
        </SettingRow>
      </List>
    </Section>
  );
}

/** Outreach sends from as many addresses as you let it. */
export function OutreachConnections() {
  const list = useList().filter((one) => one.app === "gmail");
  const waits = useWaits();
  return (
    <Section
      title="Send from"
      {...(waits
        ? {}
        : {
            action: (
              <Button
                variant="outline"
                onClick={() => openConnect("gmail", (one) => setUse(one, "outreach", true))}
              >
                Connect an account
              </Button>
            ),
          })}
    >
      {list.length === 0 ? (
        <p className="py-(--space-4) text-text-2">
          {waits ? <Waits /> : "No accounts are connected."}
        </p>
      ) : (
        <List label="Send from">
          {list.map((one) => (
            <SettingRow
              key={one.id}
              id={`send-${one.id}`}
              inline
              label={
                <span className="flex min-w-0 items-center gap-3">
                  <ConnectionIcon app={one.app} />
                  <span className="min-w-0 truncate">{one.name}</span>
                </span>
              }
            >
              {!isYours(one) && <span className="text-text-2 max-sm:hidden">Shared</span>}
              <Switch
                id={`send-${one.id}`}
                aria-label={`Send from ${one.name}`}
                checked={one.uses.includes("outreach")}
                onCheckedChange={(on) => setUse(one, "outreach", on)}
              />
            </SettingRow>
          ))}
        </List>
      )}
    </Section>
  );
}

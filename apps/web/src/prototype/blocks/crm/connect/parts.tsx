// PROTOTYPE ONLY. How a connection looks, wherever the tweak "Where connections are" puts it: one
// row that says whose account it is, who can use it, what uses it, whether it works, and how to
// end it.
import { Inbox, Lock, Plug, Workflow, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { appOf } from "../../../apps";
import { openSettings, useAdministrator, useBlocks, useManages } from "../../../nav";
import { useMembers } from "../../../pages/people";
import { List, ListRow, Status } from "../../../pages/settings-parts";
import { Question } from "../../../shared/form-window";
import { AppIcon, BlockIcon } from "../../../shared/identity";
import { getTweak } from "../../../tweaks";
import { Button } from "../../../ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "../../../ui/dropdown-menu";
import { Input } from "../../../ui/input";
import { openWindow } from "../actions";
import { firstName, SelectChevron } from "../marks";
import { MY_ID, useCrm } from "../model";
import {
  change,
  connections,
  disconnect,
  held,
  neverRead,
  readAddress,
  readAgain,
  useAccounts,
  useConnections,
  useMailbox,
  type Account,
  type Use,
} from "./store";

export const MY_ADDRESS = "mara@tidewater.example";

/** The settings page that shows one kind of connection. */
export function placeOf(what: "mine" | "shared" | "app" | "servers"): string {
  const where = getTweak("crmConnections");
  if (where === "page") return "connections/all";
  if (where === "blocks")
    return what === "servers"
      ? "blocks/automations/servers"
      : what === "shared"
        ? "blocks/outreach/accounts"
        : "blocks/crm/mail";
  return what === "mine" ? "you/connections" : "workspace/connections";
}

// ---------------------------------------------------------------- what uses it

const USES: Use[] = ["crm", "inbox", "outreach", "booking", "automations"];

/** What can use an account in this workspace, with its name and mark. */
type Shown = { id: Use; name: string; mark: ReactNode };
export function useUses(): Shown[] {
  const blocks = useBlocks();
  return USES.flatMap((id): Shown[] => {
    if (id === "inbox")
      return [{ id, name: "Inbox", mark: <Inbox aria-hidden className="size-3.5 text-icon" /> }];
    const block = blocks.find((entry) => entry.id === id && entry.kind === "native");
    if (block)
      return [{ id, name: block.name, mark: <BlockIcon block={block} className="size-3.5" /> }];
    return id === "automations"
      ? [{ id, name: "Automations", mark: <Workflow aria-hidden className="size-3.5 text-icon" /> }]
      : [];
  });
}

/** The blocks that use an account, by name. Pressed with `toggle`, one starts or stops using it. */
export function Uses({
  of,
  toggle,
  label,
}: {
  of: Use[];
  toggle?: (use: Use, on: boolean) => void;
  label: string;
}) {
  const all = useUses().filter((use) => (toggle ? use.id !== "automations" : of.includes(use.id)));
  if (all.length === 0) return <span className="text-xs text-text-2">Nothing uses it</span>;
  return (
    <ul aria-label={label} className="flex min-w-0 flex-wrap gap-x-3 gap-y-1">
      {all.map(({ id, name, mark }) => {
        const on = of.includes(id);
        return (
          <li key={id}>
            {toggle ? (
              <button
                type="button"
                aria-pressed={on}
                onClick={() => toggle(id, !on)}
                className={cn(
                  "press flex h-(--ctl-sm) items-center gap-1.5 rounded-lg border px-2 text-sm",
                  on
                    ? "border-hair-2 bg-card shadow-(--sh-card)"
                    : "border-dashed border-hair-2 text-text-2 hover:bg-(--wash-hover) hover:text-foreground",
                )}
              >
                <span className={cn("flex", !on && "opacity-50 grayscale")}>{mark}</span>
                {name}
                <span className="sr-only">{on ? "uses it" : "does not use it"}</span>
              </button>
            ) : (
              <span className="flex items-center gap-1 text-xs text-text-2">
                {mark}
                {name}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------- who can use it

/** The members who may use a shared connection. */
function WhoCan({
  name,
  only,
  onChange,
}: {
  name: string;
  only: string[] | undefined;
  onChange: (only: string[] | undefined) => void;
}) {
  const members = useMembers().map((member) => member.person);
  const chosen = only ?? members;
  const text = only
    ? only.map((id) => (id === MY_ID ? "You" : firstName(id))).join(", ") || "Nobody"
    : "Everyone";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            aria-label={`Who can use ${name}: ${text}`}
            className="-mx-1 inline-flex items-center gap-0.5 rounded-md px-1 text-foreground hover:bg-(--wash-on) aria-expanded:bg-(--wash-on)"
          />
        }
      >
        {text}
        <SelectChevron />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-44">
        <DropdownMenuCheckboxItem
          checked={only === undefined}
          onCheckedChange={(on) => onChange(on ? undefined : [MY_ID])}
        >
          Everyone
        </DropdownMenuCheckboxItem>
        {members.map((id) => (
          <DropdownMenuCheckboxItem
            key={id}
            checked={chosen.includes(id)}
            onCheckedChange={(on) => {
              const next = on ? [...chosen, id] : chosen.filter((one) => one !== id);
              onChange(next.length === members.length ? undefined : next);
            }}
          >
            {id === MY_ID ? `${firstName(id)} (you)` : firstName(id)}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ---------------------------------------------------------------- one row

function Row({
  app,
  name,
  state,
  line,
  below,
  children,
}: {
  app: string | undefined;
  name: string;
  state: "works" | "lost";
  /** Whose it is and who can use it. */
  line: ReactNode;
  below?: ReactNode;
  children?: ReactNode;
}) {
  const known = appOf(app);
  return (
    <ListRow
      roomy
      media={
        known ? (
          <AppIcon app={known} />
        ) : (
          <span className="plate grid size-(--mark-md) place-items-center rounded-lg">
            <Plug aria-hidden className="size-4 text-icon" />
          </span>
        )
      }
      title={
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2.5">
          <span className="min-w-0 wrap-anywhere">{name}</span>
          <Status tone={state === "works" ? "success" : "danger"} className="font-normal">
            {state === "works" ? "Works" : "Permission lost"}
          </Status>
        </span>
      }
      description={
        <span className="flex flex-col gap-(--space-1-5)">
          <span>{line}</span>
          {below}
        </span>
      }
    >
      {children}
    </ListRow>
  );
}

/** Your own Google account, or the way to connect one. */
export function MyAccount({
  chips = true,
  children,
}: {
  chips?: boolean;
  /** More rows about it, while it is connected. */
  children?: ReactNode;
}) {
  const own = useMailbox();
  const { uses } = useConnections();
  const [asking, setAsking] = useState(false);
  if (own === "off" || own === "unset") return <ConnectRow />;
  return (
    <List label="Your account">
      <Row
        app="gmail"
        name={MY_ADDRESS}
        state={own === "lost" ? "lost" : "works"}
        line="Only you can use it"
        below={!chips && <Uses of={uses} label={`What uses ${MY_ADDRESS}`} />}
      >
        {own === "lost" && (
          <Button onClick={() => openWindow("connect", { name: "again" })}>Connect again</Button>
        )}
        <Button variant="outline" className="max-sm:flex-none!" onClick={() => setAsking(true)}>
          Disconnect
        </Button>
      </Row>
      {chips && (
        <li className="flex min-h-(--item-h) flex-wrap items-center justify-between gap-x-6 gap-y-(--space-2) py-(--space-2-5)">
          <span>Used by</span>
          <Uses
            of={uses}
            label={`What uses ${MY_ADDRESS}`}
            toggle={(use, on) =>
              change({ uses: on ? [...uses, use] : uses.filter((one) => one !== use) })
            }
          />
        </li>
      )}
      {children}
      {asking && <AskDisconnect close={() => setAsking(false)} />}
    </List>
  );
}

function ConnectRow() {
  const own = useMailbox();
  const administrator = useAdministrator();
  const known = appOf("gmail");
  return (
    <List>
      <ListRow
        media={known && <AppIcon app={known} />}
        title="Google"
        description={
          own === "off"
            ? "Not connected"
            : administrator
              ? "Your company’s Google app comes first."
              : "Ask an administrator to add your company’s Google app."
        }
      >
        {own === "off" ? (
          <Button onClick={() => openWindow("connect")}>Connect Google</Button>
        ) : (
          administrator &&
          getTweak("crmConnections") === "places" && (
            <Button variant="outline" onClick={() => openSettings(placeOf("app"))}>
              Add it
            </Button>
          )
        )}
      </ListRow>
    </List>
  );
}

function AskDisconnect({ close }: { close: () => void }) {
  const { uses } = useConnections();
  const { emails, meetings } = held(useCrm());
  const names = useUses().flatMap((use) => (uses.includes(use.id) ? [use.name] : []));
  const without =
    names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}` : names[0];
  return (
    <Question
      title={`Disconnect ${MY_ADDRESS}?`}
      text={without ? `${without} stop using it at once.` : "Nothing uses it now."}
      action="Disconnect"
      destructive
      close={close}
      onConfirm={() => {
        close();
        disconnect();
      }}
    >
      <dl className="divide-y divide-hair rounded-xl border border-hair px-(--space-3)">
        {[
          ["Leaves the CRM", `${String(emails)} emails, ${String(meetings)} meetings`],
          ["Stays in the CRM", "Contacts, companies, notes, and calls you logged"],
          ["In Google", "Nothing changes"],
        ].map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4 py-(--space-2)">
            <dt className="shrink-0 text-text-2">{label}</dt>
            <dd className="text-right text-pretty">{value}</dd>
          </div>
        ))}
      </dl>
    </Question>
  );
}

/** What a colleague connected for themselves. It is seen here and used by nobody else. */
export function MemberAccounts({ use }: { use?: Use }) {
  const { members } = useAccounts();
  const manages = useManages();
  const [ending, setEnding] = useState<Account>();
  const shown = members.filter((one) => !use || one.uses.includes(use));
  if (shown.length === 0) return null;
  return (
    <List label="Your colleagues’ accounts">
      {shown.map((account) => (
        <Row
          key={account.id}
          app={account.app}
          name={account.name}
          state={account.state}
          line={`Only ${firstName(account.by)} can use it`}
          below={<Uses of={account.uses} label={`What uses ${account.name}`} />}
        >
          {account.state === "lost" && (
            <Button
              variant="outline"
              onClick={() =>
                toast(`${firstName(account.by)} was asked`, {
                  id: account.id,
                  description: "It is in their Inbox, with the button to connect again.",
                })
              }
            >
              Ask {firstName(account.by)}
            </Button>
          )}
          {manages && (
            <Button
              variant="outline"
              className="max-sm:flex-none!"
              onClick={() => setEnding(account)}
            >
              Disconnect
            </Button>
          )}
        </Row>
      ))}
      {ending && (
        <Question
          title={`Disconnect ${ending.name}?`}
          text={`Mail and meetings from it leave the CRM. ${firstName(ending.by)} can connect it again.`}
          action="Disconnect"
          destructive
          close={() => setEnding(undefined)}
          onConfirm={() => {
            change({ members: connections().members.filter((one) => one.id !== ending.id) });
            toast(`${ending.name} is disconnected`);
            setEnding(undefined);
          }}
        />
      )}
    </List>
  );
}

/** Accounts that belong to the team and to nobody alone. */
export function SharedAccounts({ use }: { use?: Use }) {
  const { shared } = useAccounts();
  const manages = useManages();
  const own = useMailbox();
  const [ending, setEnding] = useState<Account>();
  const shown = shared.filter((one) => !use || one.uses.includes(use));
  if (shown.length === 0)
    return (
      <p className="py-(--space-4) text-pretty text-text-2">
        {own === "unset"
          ? "No shared accounts. The company’s Google app has to be added first."
          : "No shared accounts yet."}
      </p>
    );
  return (
    <List label="Shared accounts">
      {shown.map((account) => (
        <Row
          key={account.id}
          app={account.app}
          name={account.name}
          state={account.state}
          line={
            <>
              Connected by {account.by === MY_ID ? "you" : firstName(account.by)}, for{" "}
              {manages ? (
                <WhoCan
                  name={account.name}
                  only={account.only}
                  onChange={(only) => {
                    const { only: _before, ...rest } = account;
                    change({
                      shared: connections().shared.map((one) =>
                        one.id === account.id ? { ...rest, ...(only ? { only } : {}) } : one,
                      ),
                    });
                  }}
                />
              ) : account.only ? (
                account.only.map(firstName).join(", ")
              ) : (
                "everyone"
              )}
            </>
          }
          below={<Uses of={account.uses} label={`What uses ${account.name}`} />}
        >
          {manages && (
            <Button
              variant="outline"
              className="max-sm:flex-none!"
              onClick={() => setEnding(account)}
            >
              Disconnect
            </Button>
          )}
        </Row>
      ))}
      {ending && (
        <Question
          title={`Disconnect ${ending.name}?`}
          text={
            ending.app === "slack"
              ? "Automations stop posting there. Nothing in Slack changes."
              : "Inbox stops reading it, and Outreach stops sending from it. Conversations that are here stay."
          }
          action="Disconnect"
          destructive
          close={() => setEnding(undefined)}
          onConfirm={() => {
            change({ shared: connections().shared.filter((one) => one.id !== ending.id) });
            toast(`${ending.name} is disconnected`);
            setEnding(undefined);
          }}
        />
      )}
    </List>
  );
}

export { Row as ConnectionRow, WhoCan };

// ---------------------------------------------------------------- never read

/** Addresses and domains whose mail and meetings never come in. */
export function NeverRead({ everyone, locked = false }: { everyone: boolean; locked?: boolean }) {
  const { never, neverAll } = useConnections();
  const [text, setText] = useState("");
  const [wrong, setWrong] = useState("");
  const list = everyone ? neverAll : never;
  const add = () => {
    const read = readAddress(text);
    if ("wrong" in read) return setWrong(read.wrong);
    if (never.includes(read.value) || neverAll.includes(read.value))
      return setWrong(`${read.value} is on the list already.`);
    neverRead(read.value, everyone);
    setText("");
  };
  return (
    <>
      {!locked && (
        <form
          noValidate
          className="flex flex-col gap-(--space-1-5) py-(--space-3)"
          onSubmit={(event) => {
            event.preventDefault();
            add();
          }}
        >
          <div className="flex gap-2">
            <Input
              aria-label={everyone ? "Never read in any mailbox" : "Never read from my mailbox"}
              placeholder="Address or domain"
              value={text}
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={!!wrong || undefined}
              onChange={(event) => {
                setText(event.target.value);
                setWrong("");
              }}
            />
            <Button type="submit" variant="outline">
              Add
            </Button>
          </div>
          {wrong && (
            <p role="alert" className="text-pretty text-destructive">
              {wrong}
            </p>
          )}
        </form>
      )}
      {list.length > 0 && (
        <List label="Never read" className={cn(!locked && "border-t border-hair")}>
          {list.map((entry) => (
            <Never key={entry} value={entry}>
              {!locked && (
                <RemoveButton
                  label={`Read ${entry} again`}
                  onClick={() => readAgain(entry, everyone)}
                />
              )}
            </Never>
          ))}
        </List>
      )}
      {!everyone && neverAll.length > 0 && (
        <List label="Never read in any mailbox" className="border-t border-hair">
          {neverAll.map((entry) => (
            <Never key={entry} value={entry}>
              <span className="flex items-center gap-1 text-xs text-text-2">
                <Lock aria-hidden className="size-3 text-icon" />
                For everyone
              </span>
            </Never>
          ))}
        </List>
      )}
      {locked && list.length === 0 && (
        <p className="py-(--space-4) text-text-2">Nothing is on this list.</p>
      )}
    </>
  );
}

function Never({ value, children }: { value: string; children: ReactNode }) {
  return (
    <li className="flex min-h-(--item-h) items-center gap-3 py-(--space-1)">
      <span className="min-w-0 flex-1 wrap-anywhere">
        {value.includes("@") ? value : <span>@{value}</span>}
      </span>
      {children}
    </li>
  );
}
export function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button variant="ghost" size="icon-sm" aria-label={label} title={label} onClick={onClick}>
      <X />
    </Button>
  );
}

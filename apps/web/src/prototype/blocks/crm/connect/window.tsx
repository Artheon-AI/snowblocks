// PROTOTYPE ONLY. Connecting an app from start to end in one window. For the CRM: the company's Google
// app if it is missing, Google asks (simulated), what colleagues see, and the first reading. For
// anything else: choose the app, and the app asks.
import { Calendar, Check, FolderOpen, Lock, Mail, Send, Wrench } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { closeOverlay, go, openSettings, useAdministrator } from "../../../nav";
import { store as shell } from "../../../state";
import { FormWindow, TextField } from "../../../shared/form-window";
import { useTweak } from "../../../tweaks";
import { Button } from "../../../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../../ui/dialog";
import { Input } from "../../../ui/input";
import { Progress } from "../../../ui/progress";
import { RadioGroup, RadioGroupItem } from "../../../ui/radio-group";
import { openWindow, type Ask } from "../actions";
import { MemberMark } from "../marks";
import { MY_ID } from "../model";
import { CAN, CONNECTABLE, connectable } from "./catalog";
import { EnterApp, Guide } from "./google-app";
import { RemoveButton } from "./never";
import { AppGrid, FindApp, findApps } from "./pages";
import { ALL, IN_CRM, pageOf } from "./parts";
import {
  addConnection,
  change,
  changeOne,
  connectAgain,
  connected,
  connections,
  endReading,
  isYours,
  nameOf,
  readAddress,
  startReading,
  useConnections,
  useList,
  useMailbox,
  type Can,
  type Connection,
  type Reading,
  type Share,
} from "./store";

// ---------------------------------------------------------------- which window

/** What happens with the new connection. Without it, its own page opens. */
let then: ((one: Connection) => void) | undefined;
/** Connect an account of one app, for something that is going to use it. */
export function openConnect(app: string, next?: (one: Connection) => void): void {
  then = next;
  openWindow("connect", { name: `add:${app}` });
}
function finish(app: string, name: string, patch: Partial<Connection>): void {
  const id = addConnection(app, name, patch);
  const one = connections().list.find((entry) => entry.id === id);
  const next = then;
  then = undefined;
  if (one && next) next(one);
  closeOverlay();
  if (!next) openSettings(pageOf({ id }));
  toast(`${nameOf(app)} is connected`, { description: name });
}

export function ConnectWindow({ ask }: { ask: Ask }) {
  const [what, setWhat] = useState(ask.name ?? "");
  const list = useList();
  const { reading } = useConnections();
  const setup = useMailbox() === "unset";
  const administrator = useAdministrator();
  const [verb, id = ""] = what.split(":");
  if (what === "server") return <AddServer />;
  if (what === "add") return <Choose onPick={(app) => setWhat(`add:${app}`)} />;
  // An account at Google needs the company's app, whatever it is for.
  if (setup && (!what || what === "add:gmail"))
    return (
      <Frame>
        <SetUp allowed={administrator} />
      </Frame>
    );
  if (verb === "add") return <Add app={id} />;
  if (verb === "again") {
    const one = list.find((entry) => (id ? entry.id === id : entry.uses.includes("crm")));
    return one ? <AgainWindow one={one} /> : null;
  }
  return <ForCrm reading={reading} />;
}

export function ConsentWindow({ close, children }: { close: () => void; children: ReactNode }) {
  return (
    <Frame bare close={close}>
      {children}
    </Frame>
  );
}
function Frame({
  bare = false,
  close = closeOverlay,
  children,
}: {
  /** The app's own page, which has no cross of ours. */
  bare?: boolean;
  close?: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent
        showCloseButton={!bare}
        className="max-h-[calc(100dvh-1rem)] max-w-[calc(100%-1rem)] overflow-y-auto sm:max-w-lg"
      >
        {children}
      </DialogContent>
    </Dialog>
  );
}

function Choose({ onPick }: { onPick: (app: string) => void }) {
  const [query, setQuery] = useState("");
  const apps = useTweak("crmApps") === "google" ? CONNECTABLE.slice(0, 1) : CONNECTABLE;
  return (
    <Frame>
      <DialogHeader>
        <DialogTitle>Connect an app</DialogTitle>
        <DialogDescription className="sr-only">Choose the app</DialogDescription>
      </DialogHeader>
      <FindApp query={query} onChange={setQuery} autoFocus className="w-full" />
      <div className="-mx-1 flex min-h-80 flex-col gap-(--space-2) p-1">
        <AppGrid apps={findApps(apps, query)} query={query} onPick={(app) => onPick(app.id)} />
      </div>
    </Frame>
  );
}

/** Once for the whole company, by an administrator, on the way to the first account. */
function SetUp({ allowed }: { allowed: boolean }) {
  return (
    <>
      <DialogHeader>
        <DialogTitle>Your company’s Google app</DialogTitle>
        <DialogDescription>
          {allowed
            ? "Needed once. After that everyone connects with one click."
            : "Ask an administrator to add it. After that you connect with one click."}
        </DialogDescription>
      </DialogHeader>
      {allowed ? (
        <>
          <div className="-mb-(--space-3)">
            <Guide />
          </div>
          <EnterApp there={false} />
        </>
      ) : (
        <DialogFooter>
          <Button
            onClick={() => {
              closeOverlay();
              toast("The administrators were asked", { description: "It is in their Inbox." });
            }}
          >
            Ask them
          </Button>
        </DialogFooter>
      )}
    </>
  );
}

const isYoursAtGoogle = (one: Connection) => one.app === "gmail" && isYours(one);
const MINE = ["mara@tidewater.example", "mara.voss@mail.example"];
const TEAM = ["hello@tidewater.example", "sales@tidewater.example"];

function Add({ app }: { app: string }) {
  const list = useList();
  const google = app === "gmail";
  const known = connectable(app);
  if (!known) return null;
  const free = [...MINE, ...TEAM].filter((address) => !list.some((one) => one.name === address));
  return (
    <Frame bare>
      <Consent
        app={app}
        accounts={google ? free : ["Tidewater Labs"]}
        wishes={
          google ? (["mail", "calendar"] as const).flatMap((can) => CAN[can].wishes) : undefined
        }
        cancel={closeOverlay}
        allow={(name) => finish(app, name, google ? { can: ["mail", "calendar"] } : { tools: 14 })}
      />
    </Frame>
  );
}

function AgainWindow({ one }: { one: Connection }) {
  return (
    <Frame bare>
      <Consent
        app={one.app}
        accounts={[one.name]}
        chosen
        wishes={one.can?.flatMap((can) => CAN[can].wishes)}
        cancel={closeOverlay}
        allow={() => {
          if (one.uses.includes("crm")) connectAgain();
          else {
            changeOne(one.id, { state: "works" });
            toast(`${nameOf(one.app)} is connected again`, { description: one.name });
          }
          closeOverlay();
        }}
      />
    </Frame>
  );
}

function ForCrm({ reading }: { reading: Reading | null }) {
  const [step, setStep] = useState<"google" | "sees" | "reading">(reading ? "reading" : "google");
  const list = useList();
  const free = [...MINE, "mara@vossworks.example"].filter(
    (address) => !list.some((one) => one.name === address),
  );
  const close = () => {
    // Allowed and closed in the middle: what was chosen so far counts, and the reading starts.
    if (step === "sees") startReading();
    if (reading?.finished) endReading();
    closeOverlay();
  };
  return (
    <Frame bare={step === "google"} close={close}>
      {step === "google" ? (
        <Consent
          app="gmail"
          accounts={list.some(isYoursAtGoogle) ? free : MINE}
          wishes={[...CAN.mail.wishes, ...CAN.calendar.wishes]}
          cancel={closeOverlay}
          allow={(address) => {
            connected(address);
            // Back to where the CRM asked for it.
            if (shell.get().settings?.startsWith(ALL)) shell.set({ settings: IN_CRM });
            setStep("sees");
          }}
        />
      ) : step === "sees" ? (
        <Sees
          next={() => {
            startReading();
            setStep("reading");
          }}
        />
      ) : (
        <FirstReading reading={reading} />
      )}
    </Frame>
  );
}

// ---------------------------------------------------------------- what the app shows

const HOST: Record<string, string> = { gmail: "accounts.google.com" };
const WISH: [RegExp, ReactNode][] = [
  [/^Read/, <Mail key="mail" />],
  [/^Send/, <Send key="send" />],
  [/calendar/, <Calendar key="calendar" />],
  [/files/, <FolderOpen key="files" />],
];

/** The page of the app itself: whose account it is, and what we ask for. */
export function Consent({
  app,
  accounts,
  chosen = false,
  wishes = [`Use ${nameOf(app)} as you`],
  cancel,
  allow,
}: {
  app: string;
  accounts: string[];
  /** The account is known, and only the permission is asked for. */
  chosen?: boolean;
  wishes?: string[] | undefined;
  cancel: () => void;
  allow: (account: string) => void;
}) {
  const [account, setAccount] = useState(chosen || accounts.length === 1 ? accounts[0] : undefined);
  return (
    <>
      <p className="-m-(--space-4) mb-0 flex items-center justify-center gap-1.5 border-b border-hair bg-(--wash) p-(--space-2) text-xs text-text-2">
        <Lock aria-hidden className="size-3 text-icon" />
        {HOST[app] ?? `${app}.com`}, in your browser
      </p>
      {account === undefined ? (
        <>
          <DialogHeader className="items-center py-(--space-2) text-center">
            <DialogTitle>Choose an account</DialogTitle>
            <DialogDescription>to continue to Snowblocks</DialogDescription>
          </DialogHeader>
          <ul className="divide-y divide-hair rounded-xl border border-hair">
            {accounts.map((address) => (
              <li key={address}>
                <button
                  type="button"
                  onClick={() => setAccount(address)}
                  className="flex w-full items-center gap-3 px-(--space-3) py-(--space-2-5) text-left hover:bg-(--wash-hover) focus-visible:outline-2 focus-visible:-outline-offset-2"
                >
                  <span
                    aria-hidden
                    className="grid size-7 place-items-center rounded-full bg-(--wash-press) text-xs font-medium uppercase"
                  >
                    {address[0]}
                  </span>
                  <span className="min-w-0 truncate">{address}</span>
                </button>
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button variant="outline" onClick={cancel}>
              Cancel
            </Button>
          </DialogFooter>
        </>
      ) : (
        <>
          <DialogHeader className="items-center py-(--space-2) text-center">
            <DialogTitle>Snowblocks wants to use your account</DialogTitle>
            <DialogDescription>{account}</DialogDescription>
          </DialogHeader>
          <ul className="divide-y divide-hair rounded-xl border border-hair px-(--space-3)">
            {wishes.map((wish) => (
              <li
                key={wish}
                className="flex items-center gap-2.5 py-(--space-2-5) [&_svg]:size-4 [&_svg]:text-icon"
              >
                {WISH.find(([test]) => test.test(wish))?.[1] ?? <Wrench />}
                {wish}
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button variant="outline" onClick={cancel}>
              Cancel
            </Button>
            <Button autoFocus onClick={() => allow(account)}>
              Allow
            </Button>
          </DialogFooter>
        </>
      )}
    </>
  );
}

/** Google asks once more, only for what is new. The account stays the same connection. */
export function MoreWindow({
  one,
  can,
  close,
  done,
}: {
  one: Connection;
  can: Can;
  close: () => void;
  done: () => void;
}) {
  return (
    <Frame bare close={close}>
      <Consent
        app={one.app}
        accounts={[one.name]}
        chosen
        wishes={CAN[can].wishes}
        cancel={close}
        allow={() => {
          changeOne(one.id, { can: [...(one.can ?? []), can] });
          done();
        }}
      />
    </Frame>
  );
}

/** An app that is not in the list, by the address of its MCP server. */
function AddServer() {
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [wrong, setWrong] = useState("");
  const parsed = URL.parse(url.trim().includes("://") ? url.trim() : `https://${url.trim()}`);
  const host = parsed?.host.includes(".") ? parsed.host : "";
  return (
    <FormWindow
      title="Connect another app"
      submit="Connect"
      close={closeOverlay}
      onSubmit={() => {
        if (!host) return setWrong("Type the address of the MCP server.");
        finish("mcp", name.trim() || host, { tools: 8 });
      }}
    >
      <TextField
        label="MCP address"
        value={url}
        onChange={(next) => {
          setUrl(next);
          setWrong("");
        }}
        placeholder="https://mcp.example.com"
        autoFocus
        error={wrong}
      />
      <TextField label="Name" value={name} onChange={setName} placeholder={host} />
      <TextField
        label="Key"
        type="password"
        value={key}
        onChange={setKey}
        hint="Only if the server asks for one"
      />
    </FormWindow>
  );
}

// ---------------------------------------------------------------- what colleagues see

const LEVELS: { id: Share; name: string }[] = [
  { id: "who", name: "Who and when" },
  { id: "subject", name: "Who, when and the subject" },
  { id: "all", name: "Everything" },
];

function Sees({ next }: { next: () => void }) {
  const { share } = useConnections();
  return (
    <form
      className="flex min-w-0 flex-col gap-(--space-5)"
      onSubmit={(event) => {
        event.preventDefault();
        next();
      }}
    >
      <DialogHeader>
        <DialogTitle>What do colleagues see of your mail?</DialogTitle>
        <DialogDescription>
          Only mail with contacts and companies. You can share a single conversation later.
        </DialogDescription>
      </DialogHeader>
      <RadioGroup
        aria-label="What colleagues see"
        value={share}
        onValueChange={(value) => change({ share: value as Share })}
        className="gap-0 divide-y divide-hair rounded-xl border border-hair"
      >
        {LEVELS.map(({ id, name }) => (
          <label
            key={id}
            className="flex cursor-pointer items-center gap-3 px-(--space-3) py-(--space-2-5) first:rounded-t-xl last:rounded-b-xl hover:bg-(--wash-hover) has-data-checked:font-medium"
          >
            <RadioGroupItem value={id} />
            {name}
          </label>
        ))}
      </RadioGroup>
      <figure className="flex flex-col gap-(--space-2)">
        <figcaption className="text-xs text-text-2">What Jonas sees at Halden Robotics</figcaption>
        <Seen share={share} />
      </figure>
      <NeverFirst />
      <DialogFooter>
        <Button type="submit">Read my mailbox</Button>
      </DialogFooter>
    </form>
  );
}

/** One conversation as a colleague finds it on the company's page. */
function Seen({ share }: { share: Share }) {
  return (
    <div className="flex items-start gap-(--space-3) rounded-xl bg-(--wash) px-(--space-3) py-(--space-2-5)">
      <MemberMark id={MY_ID} size="md" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex items-baseline gap-2">
          <span className={cn("min-w-0 truncate", share === "who" ? "text-text-2" : "font-medium")}>
            {share === "who" ? "Subject hidden" : "Pilot in one warehouse"}
          </span>
          <span className="ml-auto shrink-0 text-xs text-text-2">4 Dec, 16:21</span>
        </div>
        <span className="truncate text-text-2">Mara Voss to Ines Castell</span>
        <p
          className={cn("text-pretty", share !== "all" && "flex items-center gap-1.5 text-text-2")}
        >
          {share === "all" ? (
            "The team liked it. We would start with one warehouse and 25 people, six weeks."
          ) : (
            <>
              <Lock aria-hidden className="size-3.5 shrink-0 text-icon" />
              Only Mara can read this email.
            </>
          )}
        </p>
      </div>
    </div>
  );
}

/** Private addresses are named before anything is read, or it would be too late for them. */
function NeverFirst() {
  const { never } = useConnections();
  const [text, setText] = useState("");
  const [wrong, setWrong] = useState("");
  const add = () => {
    const read = readAddress(text);
    if ("wrong" in read) return setWrong(read.wrong);
    if (!never.includes(read.value)) change({ never: [read.value, ...connections().never] });
    setText("");
  };
  return (
    <div className="flex flex-col gap-(--space-1-5)">
      <label htmlFor="never-first" className="font-medium">
        Never read
      </label>
      <div className="flex gap-2">
        <Input
          id="never-first"
          value={text}
          placeholder="Address or domain, such as family.example"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={!!wrong || undefined}
          onChange={(event) => {
            setText(event.target.value);
            setWrong("");
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || !text.trim()) return;
            event.preventDefault();
            add();
          }}
        />
        <Button type="button" variant="outline" disabled={!text.trim()} onClick={add}>
          Add
        </Button>
      </div>
      {wrong && (
        <p role="alert" className="text-destructive">
          {wrong}
        </p>
      )}
      {never.length > 0 && (
        <ul className="flex flex-wrap gap-1">
          {never.map((entry) => (
            <li
              key={entry}
              className="flex items-center rounded-lg bg-(--wash-on) pl-2 text-sm wrap-anywhere"
            >
              {entry}
              <RemoveButton
                label={`Read ${entry}`}
                onClick={() =>
                  change({ never: connections().never.filter((one) => one !== entry) })
                }
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the first reading

export function Found({ reading }: { reading: Reading }) {
  const numbers: [string, number][] = [
    ["Contacts", reading.contacts],
    ["Companies", reading.companies],
    ["Emails", reading.mails],
    ["Meetings", reading.meetings],
  ];
  return (
    <dl className="grid grid-cols-2 gap-y-(--space-3) rounded-xl border border-hair py-(--space-3) sm:grid-cols-4">
      {numbers.map(([label, value]) => (
        <div key={label} className="flex flex-col border-hair px-(--space-4) not-first:sm:border-l">
          <dt className="text-xs text-text-2">{label}</dt>
          <dd className="type-title text-xl tabular-nums">{value.toLocaleString("en-US")}</dd>
        </div>
      ))}
    </dl>
  );
}

function FirstReading({ reading }: { reading: Reading | null }) {
  if (!reading) return null;
  const { finished, done, left } = reading;
  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          {finished && <Check aria-hidden className="size-4 text-mark-green" />}
          {finished ? "Your mailbox is in the CRM" : "Reading your mailbox"}
        </DialogTitle>
        <DialogDescription>
          {finished
            ? left > 0
              ? `${String(left)} senders were left out, because nobody here ever wrote back.`
              : "New mail and meetings come in by themselves."
            : "The last twelve months of mail and calendar. It goes on when you close this window."}
        </DialogDescription>
      </DialogHeader>
      {!finished && <Progress value={done} aria-label="Reading your mailbox" />}
      <Found reading={reading} />
      <DialogFooter>
        {finished ? (
          <>
            <Button
              variant="outline"
              onClick={() => {
                endReading();
                closeOverlay();
              }}
            >
              Close
            </Button>
            <Button
              onClick={() => {
                endReading();
                go("b/crm/contacts");
              }}
            >
              Show contacts
            </Button>
          </>
        ) : (
          <Button variant="outline" onClick={closeOverlay}>
            Close
          </Button>
        )}
      </DialogFooter>
    </>
  );
}

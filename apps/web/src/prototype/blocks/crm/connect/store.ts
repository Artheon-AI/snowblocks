// PROTOTYPE ONLY. Every connection of a workspace in one list: a sign-in at one app, by one person,
// for them or for the team. Blocks and automations choose from it. The company's own Google app and
// the rules for reading a mailbox stand beside it. Whether the account of the CRM works is the
// tweak "Mailbox".
import { useSyncExternalStore } from "react";
import { toast } from "sonner";

import { appOf } from "../../../apps";
import { store as shell, useProto, type ProtoState } from "../../../state";
import { getTweak, setTweak, useTweak } from "../../../tweaks";
import { NOW } from "../dates";
import {
  commit,
  crm,
  MY_ID,
  newId,
  recordIn,
  shareEmails,
  stamp,
  type Data,
  type Who,
} from "../model";
import { emailsOf, inOrder } from "../many";
import { seedFor } from "../seed";

export type Mailbox = "connected" | "lost" | "off" | "unset";
/** What uses an account. Inbox is a page and no block, but it reads the same mail. */
export type Use = "crm" | "inbox" | "outreach" | "booking";
/** What Google was asked for. More can be added to the same account later. */
export type Can = "mail" | "calendar" | "drive";
/** What colleagues see of your mail: who and when, the subject too, or all of it. */
export type Share = "who" | "subject" | "all";
/** Who becomes a contact out of a mailbox. */
export type Becomes = "met" | "writes" | "nobody";

export type Connection = {
  id: string;
  /** In apps.ts, for its logo and name. */
  app: string;
  /** What the account is called there: an address, or the name of a workspace. */
  name: string;
  /** The member who signed in. */
  by: string;
  /** Who can use it: whoever signed in, everyone, or these members. */
  open: "me" | "all" | string[];
  uses: Use[];
  /** Automations that use it, by name. */
  automations: string[];
  can?: Can[];
  /** How many tools it brings to automations. */
  tools?: number;
  state: "works" | "lost";
  since: string;
};
export type Reading = {
  /** 0 to 100. */
  done: number;
  mails: number;
  contacts: number;
  companies: number;
  meetings: number;
  /** Addresses that wrote and never got an answer. */
  left: number;
  finished: boolean;
};

export type Connections = {
  app: { id: string; secret: string };
  share: Share;
  never: string[];
  neverAll: string[];
  becomes: Becomes;
  list: Connection[];
  /** The account whose mail and calendar the CRM reads. */
  crm: string;
  /** Your accounts that stay when the CRM uses none of them. */
  kept: string[];
  since: string;
  /** It was connected here, where the CRM started empty. */
  here: boolean;
  reading: Reading | null;
  /** The list of first steps was put away. */
  setupClosed: boolean;
  /** Steps that leave nothing behind to tell by. */
  seen: string[];
};

/** You, as in the model, which is not loaded yet when this list is made. */
const ME = "mara";
const MINE: Connection = {
  id: "mara",
  app: "gmail",
  name: "mara@tidewater.example",
  by: ME,
  open: "me",
  uses: ["booking"],
  automations: [],
  can: ["mail", "calendar"],
  state: "works",
  since: "2026-06-18",
};
const FULL: Connections = {
  app: { id: "", secret: "" },
  share: "subject",
  never: ["family.example"],
  neverAll: ["payroll.example", "legal@brack-hale.example"],
  becomes: "met",
  crm: "mara",
  kept: [],
  since: "2026-06-18",
  here: false,
  reading: null,
  list: [
    MINE,
    {
      ...MINE,
      id: "voss",
      name: "mara.voss@mail.example",
      uses: [],
      can: ["calendar"],
      since: "2026-08-04",
    },
    {
      id: "linear",
      app: "linear",
      name: "Tidewater Labs",
      by: ME,
      open: "me",
      uses: [],
      automations: ["New lead research"],
      tools: 21,
      state: "works",
      since: "2026-09-21",
    },
    {
      id: "hello",
      app: "gmail",
      name: "hello@tidewater.example",
      by: "priya",
      open: "all",
      uses: ["inbox", "outreach"],
      automations: [],
      can: ["mail"],
      state: "works",
      since: "2026-09-02",
    },
    {
      id: "slack",
      app: "slack",
      name: "Tidewater Labs",
      by: "jonas",
      open: ["mara", "jonas"],
      uses: [],
      automations: ["Weekly follow-up", "Renewal reminders"],
      tools: 11,
      state: "works",
      since: "2026-10-11",
    },
    {
      id: "notion",
      app: "notion",
      name: "Tidewater Labs",
      by: "jonas",
      open: "all",
      uses: [],
      automations: ["Meeting follow-up"],
      tools: 14,
      state: "lost",
      since: "2026-10-14",
    },
  ],
  setupClosed: true,
  seen: [],
};
const FRESH: Connections = {
  ...FULL,
  never: [],
  neverAll: [],
  list: [],
  setupClosed: false,
};

// ---------------------------------------------------------------- the store

const books = new Map<string, Connections>();
const listeners = new Set<() => void>();

const startsEmpty = (s: Pick<ProtoState, "tweaks">) =>
  s.tweaks.scenario === "first" || s.tweaks.crmData === "empty";
function keyOf(s: Pick<ProtoState, "ws" | "tweaks">): string {
  const age =
    startsEmpty(s) || s.ws === "sandbox"
      ? "new"
      : s.tweaks.crmData === "imported"
        ? "imported"
        : "old";
  return `${s.ws}/${age}`;
}
const bookOf = (key: string): Connections => {
  let book = books.get(key);
  if (!book) {
    book = key.endsWith("/new")
      ? FRESH
      : key.endsWith("/imported")
        ? { ...FULL, list: [MINE], setupClosed: false }
        : key.startsWith("labs/")
          ? FULL
          : { ...FULL, list: [MINE], never: [], neverAll: [] };
    books.set(key, book);
  }
  return book;
};

export const connections = (): Connections => bookOf(keyOf(shell.get()));
export function useConnections(): Connections {
  const key = useProto(keyOf);
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => bookOf(key),
  );
}
function put(key: string, patch: Partial<Connections>): void {
  books.set(key, { ...bookOf(key), ...patch });
  for (const listener of listeners) listener();
}
export const change = (patch: Partial<Connections>): void => put(keyOf(shell.get()), patch);

// ---------------------------------------------------------------- your own account

/** An empty CRM has no mailbox behind it, until one is connected right there. */
const stateOf = (tweak: string, empty: boolean, here: boolean): Mailbox =>
  empty && !here && tweak !== "unset" ? "off" : (tweak as Mailbox);
export function useMailbox(): Mailbox {
  const tweak = useTweak("crmMail");
  const empty = useProto(startsEmpty);
  return stateOf(tweak, empty, useConnections().here);
}
export const mailbox = (): Mailbox =>
  stateOf(getTweak("crmMail"), startsEmpty(shell.get()), connections().here);

/** The account the CRM reads, as long as it reads one. */
const mailboxOf = (all: Connections): Connection =>
  all.list.find((one) => one.id === all.crm) ?? MINE;

/** What there is in the list for you, the way it stands now. */
function listOf(all: Connections, own: Mailbox, googleOnly: boolean): Connection[] {
  const reads = own === "connected" || own === "lost";
  const crm = mailboxOf(all);
  const list = reads && !all.list.includes(crm) ? [crm, ...all.list] : all.list;
  return list.flatMap((one): Connection[] => {
    const yours = one.by === MY_ID && one.open === "me";
    if (googleOnly && one.app !== "gmail") return [];
    if (one.app === "gmail" && own === "unset") return [];
    // Somebody else's own account is nobody's business.
    if (one.open === "me" && !yours) return [];
    if (one.app === "gmail" && yours && !reads && !all.kept.includes(one.id)) return [];
    const uses = one.uses.filter((use) => use !== "crm");
    return one === crm && reads
      ? [{ ...one, uses: ["crm", ...uses], state: own === "lost" ? "lost" : "works" }]
      : [{ ...one, uses }];
  });
}
export function useList(): Connection[] {
  const googleOnly = useTweak("crmApps") === "google";
  return listOf(useConnections(), useMailbox(), googleOnly);
}
export function useCrmAccount(): Connection | undefined {
  return useList().find((one) => one.uses.includes("crm"));
}

export const isYours = (one: Connection): boolean => one.by === MY_ID && one.open === "me";
export function changeOne(id: string, patch: Partial<Connection>): void {
  const { list } = connections();
  const all = list.some((one) => one.id === id) ? list : [mailboxOf(connections()), ...list];
  change({ list: all.map((one) => (one.id === id ? { ...one, ...patch } : one)) });
}
export function setUse(one: Connection, use: Use, on: boolean): void {
  const rest = one.uses.filter((entry) => entry !== use && entry !== "crm");
  changeOne(one.id, { uses: on ? [...rest, use] : rest });
}
/** Somebody signed in at an app. The same account twice is one connection. */
export function addConnection(app: string, name: string, patch: Partial<Connection> = {}): string {
  const now = connections();
  const known = now.list.find((one) => one.app === app && one.name === name);
  const id = known?.id ?? newId("connection");
  const kept = [...now.kept, id];
  if (known) {
    change({ kept });
    changeOne(id, { state: "works", ...patch });
  } else
    change({
      kept,
      list: [
        ...now.list,
        {
          id,
          app,
          name,
          by: MY_ID,
          open: "me",
          uses: [],
          automations: [],
          state: "works",
          since: NOW.slice(0, 10),
          ...patch,
        },
      ],
    });
  return id;
}

/** How many accounts go through the company's Google app. */
export const usersOf = (all: Connections, own: Mailbox): number =>
  listOf(all, own, false).filter((one) => one.app === "gmail").length;

// ---------------------------------------------------------------- never read

/** An address or a domain, or what is wrong with it. */
export function readAddress(text: string): { value: string } | { wrong: string } {
  const value = text
    .trim()
    .toLowerCase()
    .replace(/^@|^https?:\/\/(www\.)?|\/.*$/g, "");
  if (!value) return { wrong: "Type an address or a domain." };
  return /^([^\s@]+@)?[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(value)
    ? { value }
    : { wrong: "Type an address or a domain, such as “family.example”." };
}
export const isNever = (email: string, list: string[]): boolean =>
  list.some((entry) => (entry.includes("@") ? email === entry : email.endsWith(`@${entry}`)));

/**
 * Stop reading an address or a domain, and take out the mail with it that is here already.
 * Contacts stay, because somebody may have written about them.
 */
export function neverRead(value: string, everyone: boolean): void {
  const now = connections();
  const list = everyone ? now.neverAll : now.never;
  if (list.includes(value)) return;
  change(everyone ? { neverAll: [value, ...list] } : { never: [value, ...list] });
  const data = crm();
  const gone = Object.values(data.emails).filter(
    (mail) =>
      (everyone || mail.mailbox === MY_ID) &&
      [mail.from, ...mail.to].some((who) =>
        inOrder(recordIn(data, who)?.values ?? {}, "emails").some((one) => isNever(one, [value])),
      ),
  );
  if (gone.length > 0)
    commit(`Stopped reading ${value}`, (work) =>
      gone.forEach((mail) => work.drop("emails", mail.id)),
    );
  toast(`${value} is no longer read`, {
    ...(gone.length > 0
      ? {
          description: `${String(gone.length)} ${gone.length === 1 ? "email was" : "emails were"} taken out of the CRM.`,
        }
      : {}),
  });
}
export function readAgain(value: string, everyone: boolean): void {
  const now = connections();
  const without = (list: string[]) => list.filter((entry) => entry !== value);
  change(everyone ? { neverAll: without(now.neverAll) } : { never: without(now.never) });
}

export function setShare(share: Share): void {
  change({ share });
}
/** Conversations you opened to your colleagues one by one. */
export const openedBy = (data: Data): string[] =>
  Object.values(data.emails)
    .filter((mail) => mail.mailbox === MY_ID && mail.shared === "all")
    .map((mail) => mail.id);
export const closeOpened = (data: Data): string => shareEmails(openedBy(data), "subject");

// ---------------------------------------------------------------- the first reading

const MAILBOX: Who = { type: "mailbox", name: "Mara’s mailbox" };
/** Whom a mailbox that is read again after a while brings along. */
const NEWCOMERS = [
  [
    "alderfinch",
    "Alder & Finch",
    "alderfinch.example",
    "Beatrix Olin",
    "beatrix@alderfinch.example",
    "Your talk about rosters",
  ],
  [
    "quayline",
    "Quayline Storage",
    "quayline.example",
    "Marco Tellini",
    "marco@quayline.example",
    "Question about the pilot",
  ],
  [
    "quayline",
    "Quayline Storage",
    "quayline.example",
    "Sanne Wouda",
    "sanne@quayline.example",
    "Question about the pilot",
  ],
] as const;

/** Took out by disconnecting, and brought back by connecting again. */
const stash = new Map<string, Pick<Data, "emails" | "meetings">>();

/** What the mailbox brings into the CRM that is open, by the rules that are set. */
function harvest(settings: Connections): {
  counts: Omit<Reading, "done" | "finished">;
  bring: () => void;
} {
  const now = crm();
  const key = keyOf(shell.get());
  const kept = stash.get(key);
  const never = [...settings.never, ...settings.neverAll];
  const records = new Map<string, () => void>();
  const work: ((change: Parameters<Parameters<typeof commit>[1]>[0]) => void)[] = [];
  let contacts = 0;
  const made = new Set<string>();
  let mails = 0;
  let meetings = 0;

  const add = (
    ref: string,
    kind: "company" | "person",
    name: string,
    values: Data["records"][string]["values"],
  ) => {
    if (now.records[ref] || records.has(ref)) return;
    records.set(ref, () => undefined);
    if (kind === "company") made.add(ref);
    else contacts += 1;
    work.push((change) => {
      change.set("records", ref, {
        ref,
        kind,
        name,
        values: { ...(kind === "company" ? { status: "prospect" } : {}), owner: MY_ID, ...values },
        created: stamp(),
        by: change.who,
      });
      change.log({ ref, what: "created" });
    });
  };

  if (Object.keys(now.records).length > 0 && key.endsWith("/old")) {
    // It was read before: what was taken out comes back, and whoever wrote since then is new.
    for (const mail of Object.values(kept?.emails ?? {})) {
      mails += 1;
      work.push((change) => change.set("emails", mail.id, mail));
    }
    for (const meeting of Object.values(kept?.meetings ?? {})) {
      meetings += 1;
      work.push((change) => change.set("meetings", meeting.id, meeting));
    }
    if (settings.becomes !== "nobody")
      for (const [id, company, domain, name, email, subject] of NEWCOMERS) {
        if (isNever(email, never)) continue;
        add(`company:${id}`, "company", company, { domain });
        const ref = `person:${email.split("@")[0] ?? ""}-${id}`;
        const known = now.records[ref] !== undefined;
        add(ref, "person", name, {
          email,
          company: `company:${id}`,
        });
        if (known) continue;
        mails += 1;
        work.push((change) =>
          change.set("emails", `read-${ref}`, {
            id: `read-${ref}`,
            thread: `read-${id}`,
            subject,
            body: `Hi Mara,\n\nthank you, that helps. I will come back to you after the holidays.\n\n${name.split(" ")[0] ?? ""}`,
            from: ref,
            to: [MY_ID],
            at: "2026-12-15T17:05",
            mailbox: MY_ID,
            shared: "subject",
          }),
        );
      }
  } else {
    // The mailbox of somebody who has worked for half a year, read for the first time.
    const seed = seedFor("labs", "months");
    const takes = (ref: string, met: boolean): boolean => {
      const rec = seed.records[ref];
      if (!rec || rec.kind !== "person" || rec.deleted) return false;
      if (emailsOf(rec).some((one) => isNever(one, never))) return false;
      if (now.records[ref]) return true;
      if (settings.becomes === "nobody" || (settings.becomes === "met" && !met)) return false;
      const company = seed.records[String(rec.values.company ?? "")];
      if (company) add(company.ref, "company", company.name, { domain: company.values.domain });
      add(ref, "person", rec.name, {
        email: rec.values.email,
        ...(company ? { company: company.ref } : {}),
      });
      return true;
    };
    const mine = Object.values(seed.emails).filter((mail) => mail.mailbox === MY_ID);
    const answered = new Set(mine.filter((mail) => mail.from === MY_ID).flatMap((mail) => mail.to));
    // Nobody has asked to read any of it yet.
    for (const { asked: _asked, ...mail } of mine) {
      const others = [mail.from, ...mail.to].filter((who) => who.includes(":"));
      if (others.length === 0 || !others.map((who) => takes(who, answered.has(who))).some(Boolean))
        continue;
      mails += 1;
      if (!now.emails[mail.id])
        work.push((change) =>
          change.set("emails", mail.id, {
            ...mail,
            shared: settings.share === "all" ? "all" : "subject",
          }),
        );
    }
    for (const meeting of Object.values(seed.meetings)) {
      const others = meeting.with.filter((who) => who.includes(":"));
      if (!meeting.with.includes(MY_ID) || meeting.logged) continue;
      if (!others.map((who) => takes(who, true)).some(Boolean)) continue;
      meetings += 1;
      const { booking: _booking, summary: _summary, about: _about, ...plain } = meeting;
      if (!now.meetings[meeting.id])
        work.push((change) => change.set("meetings", meeting.id, plain));
    }
  }
  return {
    counts: {
      mails,
      contacts,
      companies: made.size,
      meetings,
      left: settings.becomes === "met" ? 38 : 0,
    },
    bring: () => {
      if (work.length > 0)
        commit(`Read ${MAILBOX.name}`, (change) => work.forEach((step) => step(change)), MAILBOX);
      stash.delete(keyOf(shell.get()));
    },
  };
}

const running = new Map<string, ReturnType<typeof setInterval>>();
const STEPS = 24;

/** Read the mailbox. It goes on behind a closed window, and the CRM fills when it is done. */
export function startReading(): void {
  const key = keyOf(shell.get());
  clearInterval(running.get(key));
  const { counts, bring } = harvest(connections());
  const part = (of: number, share: number) => Math.round(of * Math.min(1, share));
  let step = 0;
  const show = () => {
    const share = step / STEPS;
    put(key, {
      reading: {
        done: Math.round(share * 100),
        mails: part(counts.mails, share),
        contacts: part(counts.contacts, share * 1.05),
        companies: part(counts.companies, share * 1.1),
        meetings: part(counts.meetings, share * 1.4),
        left: part(counts.left, share),
        finished: false,
      },
    });
  };
  show();
  running.set(
    key,
    setInterval(() => {
      // Somebody who went to another workspace finds it where they left it.
      if (keyOf(shell.get()) !== key) return;
      step += 1;
      if (step < STEPS) return show();
      clearInterval(running.get(key));
      running.delete(key);
      bring();
      put(key, { reading: { ...counts, done: 100, finished: true } });
    }, 220),
  );
}
export const endReading = (): void => change({ reading: null });

/** Google said yes. The mailbox is still to be read. */
export function connected(address: string): void {
  const own = mailbox();
  const before = mailboxOf(connections());
  // The CRM reads one account of yours, so another one takes the place of the last.
  if ((own === "connected" || own === "lost") && before.name !== address) takeOut();
  const id = addConnection("gmail", address, { can: ["mail", "calendar"] });
  change({ crm: id, here: true, since: NOW.slice(0, 10) });
  setTweak("crmMail", "connected");
}
export function connectAgain(): void {
  change({ here: true, since: NOW.slice(0, 10) });
  setTweak("crmMail", "connected");
  toast("Google is connected again", { description: "Mail since yesterday is read now." });
}

/** Mail and meetings of the account go out of the CRM. Contacts and companies stay. */
function takeOut(): string {
  const key = keyOf(shell.get());
  const data = crm();
  const emails = Object.fromEntries(
    Object.entries(data.emails).filter(([, mail]) => mail.mailbox === MY_ID),
  );
  const meetings = Object.fromEntries(
    Object.entries(data.meetings).filter(
      ([, meeting]) => meeting.with.includes(MY_ID) && !meeting.logged && !meeting.booking,
    ),
  );
  stash.set(key, { emails, meetings });
  commit("Disconnected Google", (work) => {
    for (const id of Object.keys(emails)) work.drop("emails", id);
    for (const id of Object.keys(meetings)) work.drop("meetings", id);
  });
  clearInterval(running.get(key));
  put(key, { reading: null, here: false });
  return `${String(Object.keys(emails).length)} emails and ${String(Object.keys(meetings).length)} meetings left the CRM.`;
}

/** The CRM reads this account from now on, or none. The accounts themselves stay connected. */
export function readFrom(next: Connection | undefined): void {
  const own = mailbox();
  const yours = listOf(connections(), own, false)
    .filter(isYours)
    .map((one) => one.id);
  const left = own === "connected" || own === "lost" ? takeOut() : undefined;
  change({ kept: yours });
  if (!next) {
    setTweak("crmMail", "off");
    toast("The CRM reads no mail now", { ...(left ? { description: left } : {}) });
    return;
  }
  if (next.can && !next.can.includes("mail")) changeOne(next.id, { can: ["mail", ...next.can] });
  change({ crm: next.id, here: true, since: NOW.slice(0, 10) });
  setTweak("crmMail", "connected");
  startReading();
}

/** The sign-in ends, for everything that used it. */
export function disconnect(one: Connection): void {
  const name = nameOf(one.app);
  const kept = listOf(connections(), mailbox(), false)
    .filter((entry) => isYours(entry) && entry.id !== one.id)
    .map((entry) => entry.id);
  const left = one.uses.includes("crm") ? takeOut() : undefined;
  change({ kept, list: connections().list.filter((entry) => entry.id !== one.id) });
  if (left) setTweak("crmMail", "off");
  toast(`${name} is disconnected`, { description: left ?? one.name });
}
export const nameOf = (app: string): string =>
  app === "gmail" ? "Google" : (appOf(app)?.name ?? "MCP server");

/** What disconnecting would take out, for the question before it. */
export function held(data: Data): { emails: number; meetings: number } {
  return {
    emails: Object.values(data.emails).filter((mail) => mail.mailbox === MY_ID).length,
    meetings: Object.values(data.meetings).filter(
      (meeting) => meeting.with.includes(MY_ID) && !meeting.logged && !meeting.booking,
    ).length,
  };
}

// ---------------------------------------------------------------- the company's Google app

/** What Google answers to a client ID and secret. */
export function testApp(id: string, secret: string): string | null {
  if (!id.trim().endsWith(".apps.googleusercontent.com"))
    return "This is not a client ID. It ends in “.apps.googleusercontent.com”.";
  if (secret.trim().length < 8) return "Google refused this secret. Copy it once more.";
  return null;
}
export function saveApp(id: string, secret: string): void {
  change({ app: { id: id.trim(), secret: secret.trim() } });
  if (getTweak("crmMail") === "unset") setTweak("crmMail", "off");
}
export function removeApp(): void {
  change({
    app: { id: "", secret: "" },
    here: false,
    list: connections().list.filter((one) => one.app !== "gmail"),
  });
  setTweak("crmMail", "unset");
}
/** The app is there from the start wherever the mailbox can be connected. */
export const googleApp = (all: Connections): { id: string; secret: string } =>
  all.app.id
    ? all.app
    : { id: "704118332561-tidewater.apps.googleusercontent.com", secret: "prototype" };

// ---------------------------------------------------------------- when somebody leaves

export type Leaves = "all" | "who" | "nothing";
/** Hand over what a member had, and keep or drop what came from their mailbox. */
export function leaver(member: string, heir: string, keep: Leaves): void {
  commit(`Handed over what ${member} had`, (work) => {
    for (const rec of Object.values(work.all("records")))
      if (rec.values.owner === member) {
        work.set("records", rec.ref, { ...rec, values: { ...rec.values, owner: heir } });
        work.log({ ref: rec.ref, what: "changed", field: "owner", from: member, to: heir });
      }
    for (const task of Object.values(work.all("tasks")))
      if (task.owner === member && !task.done) work.set("tasks", task.id, { ...task, owner: heir });
    for (const mail of Object.values(work.all("emails"))) {
      if (mail.mailbox !== member) continue;
      if (keep === "nothing") {
        work.drop("emails", mail.id);
        // The day of the last contact stays, because the team still needs to know it.
        for (const ref of [mail.from, ...mail.to]) {
          const rec = work.all("records")[ref];
          if (rec && (rec.met ?? "") < mail.at) work.set("records", ref, { ...rec, met: mail.at });
        }
      } else if (keep === "who" && mail.shared === "all")
        work.set("emails", mail.id, { ...mail, shared: "subject" });
    }
  });
  // What was theirs alone goes, and what the team uses stays with whoever takes over.
  change({
    list: connections().list.flatMap((one) =>
      one.by !== member ? [one] : one.open === "me" ? [] : [{ ...one, by: heir }],
    ),
  });
}
/** How much of a member is in the CRM. */
export function shareOf(data: Data, member: string): { records: number; mails: number } {
  return {
    records: Object.values(data.records).filter(
      (rec) => rec.values.owner === member && !rec.deleted && !rec.merged,
    ).length,
    mails: Object.values(data.emails).filter((mail) => mail.mailbox === member).length,
  };
}

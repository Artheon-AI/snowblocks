// PROTOTYPE ONLY. What a workspace is connected to: the company's Google app, everybody's Google
// account, accounts the team shares, and MCP servers. One store, so that every place which shows
// a connection shows the same one. Whether your own account works is the tweak "Mailbox".
import { useSyncExternalStore } from "react";
import { toast } from "sonner";

import { store as shell, useProto, type ProtoState } from "../../../state";
import { getTweak, setTweak, useTweak } from "../../../tweaks";
import { NOW } from "../dates";
import { commit, crm, MY_ID, recordIn, shareEmails, stamp, type Data, type Who } from "../model";
import { seedFor } from "../seed";

export type Mailbox = "connected" | "lost" | "off" | "unset";
/** What uses an account. Inbox is a page and no block, but it reads the same mail. */
export type Use = "crm" | "inbox" | "outreach" | "booking" | "automations";
/** What colleagues see of your mail: who and when, the subject too, or all of it. */
export type Share = "who" | "subject" | "all";
/** Who becomes a contact out of a mailbox. */
export type Becomes = "met" | "writes" | "nobody";

export type Account = {
  id: string;
  /** In apps.ts, for its logo. */
  app: string;
  /** What it is known by there: an address, or the name of a workspace. */
  name: string;
  /** The member who connected it. */
  by: string;
  uses: Use[];
  state: "works" | "lost";
  since: string;
  /** Members who may use a shared account. Everyone, unless it says so. */
  only?: string[];
};
export type Server = {
  id: string;
  app?: string;
  name: string;
  url: string;
  by: string;
  tools: number;
  automations: number;
  state: "works" | "lost";
  only?: string[];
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
  addCompany: boolean;
  uses: Use[];
  since: string;
  /** It was connected here, where the CRM started empty. */
  here: boolean;
  reading: Reading | null;
  members: Account[];
  shared: Account[];
  servers: Server[];
  /** The list of first steps was put away. */
  setupClosed: boolean;
  /** Steps that leave nothing behind to tell by. */
  seen: string[];
};

const FULL: Connections = {
  app: { id: "", secret: "" },
  share: "subject",
  never: ["family.example"],
  neverAll: ["payroll.example", "legal@brack-hale.example"],
  becomes: "met",
  addCompany: true,
  uses: ["crm", "inbox", "booking"],
  since: "2026-06-18",
  here: false,
  reading: null,
  members: [
    {
      id: "jonas",
      app: "gmail",
      name: "jonas@tidewater.example",
      by: "jonas",
      uses: ["crm", "inbox", "outreach", "booking"],
      state: "works",
      since: "2026-06-18",
    },
    {
      id: "priya",
      app: "gmail",
      name: "priya@tidewater.example",
      by: "priya",
      uses: ["crm", "booking"],
      state: "lost",
      since: "2026-09-02",
    },
  ],
  shared: [
    {
      id: "hello",
      app: "gmail",
      name: "hello@tidewater.example",
      by: "priya",
      uses: ["inbox", "outreach"],
      state: "works",
      since: "2026-09-02",
    },
    {
      id: "slack",
      app: "slack",
      name: "Tidewater Labs",
      by: "jonas",
      uses: ["automations"],
      state: "works",
      since: "2026-10-11",
      only: ["mara", "jonas"],
    },
  ],
  servers: [
    {
      id: "linear",
      app: "linear",
      name: "Linear",
      url: "https://mcp.linear.app",
      by: "mara",
      tools: 21,
      automations: 2,
      state: "works",
    },
    {
      id: "notion",
      app: "notion",
      name: "Notion",
      url: "https://mcp.notion.com",
      by: "jonas",
      tools: 14,
      automations: 1,
      state: "lost",
      only: ["jonas"],
    },
  ],
  setupClosed: true,
  seen: [],
};
const FRESH: Connections = {
  ...FULL,
  never: [],
  neverAll: [],
  uses: ["crm", "inbox", "booking"],
  members: [],
  shared: [],
  servers: [],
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
        ? { ...FULL, members: [], shared: [], servers: [], setupClosed: false }
        : key.startsWith("labs/")
          ? FULL
          : { ...FULL, members: [], shared: [], servers: [], never: [], neverAll: [] };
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

/** Without the company's Google app no Google account is there. */
export function useAccounts(): Pick<Connections, "members" | "shared"> {
  const { members, shared } = useConnections();
  const unset = useMailbox() === "unset";
  return unset
    ? { members: [], shared: shared.filter((one) => one.app !== "gmail") }
    : { members, shared };
}

/** How many people's accounts go through the company's Google app. */
export const usersOf = (all: Connections, own: Mailbox): number =>
  all.members.length +
  all.shared.filter((one) => one.app === "gmail").length +
  (own === "connected" || own === "lost" ? 1 : 0);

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
    : { wrong: "This is neither an address nor a domain, such as “family.example”." };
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
        isNever(String(recordIn(data, who)?.values.email ?? ""), [value]),
      ),
  );
  if (gone.length > 0)
    commit(`Stopped reading ${value}`, (work) =>
      gone.forEach((mail) => work.drop("emails", mail.id)),
    );
  toast(`${value} is not read any more`, {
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
        if (settings.addCompany) add(`company:${id}`, "company", company, { domain });
        const ref = `person:${email.split("@")[0] ?? ""}-${id}`;
        const known = now.records[ref] !== undefined;
        add(ref, "person", name, {
          email,
          ...(settings.addCompany ? { company: `company:${id}` } : {}),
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
      if (isNever(String(rec.values.email ?? ""), never)) return false;
      if (now.records[ref]) return true;
      if (settings.becomes === "nobody" || (settings.becomes === "met" && !met)) return false;
      const company = seed.records[String(rec.values.company ?? "")];
      if (company && settings.addCompany)
        add(company.ref, "company", company.name, { domain: company.values.domain });
      add(ref, "person", rec.name, {
        email: rec.values.email,
        ...(company && (settings.addCompany || now.records[company.ref])
          ? { company: company.ref }
          : {}),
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

/** Google said yes. The mailbox is still to be read, unless it only lost its permission. */
export function connected(): void {
  change({ here: true, since: NOW.slice(0, 10) });
  setTweak("crmMail", "connected");
}
export function connectAgain(): void {
  connected();
  toast("Google is connected again", { description: "Mail since yesterday is read now." });
}

/** Everything that came out of the mailbox and calendar goes, contacts and companies stay. */
export function disconnect(): void {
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
  setTweak("crmMail", "off");
  toast("Google is disconnected", {
    description: `${String(Object.keys(emails).length)} emails and ${String(Object.keys(meetings).length)} meetings left the CRM.`,
  });
}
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
    members: [],
    shared: connections().shared.filter((one) => one.app !== "gmail"),
  });
  setTweak("crmMail", "unset");
}
/** The app is there from the start wherever the mailbox can be connected. */
export const appOf = (all: Connections): { id: string; secret: string } =>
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
      if (keep === "nothing") work.drop("emails", mail.id);
      else if (keep === "who" && mail.shared === "all")
        work.set("emails", mail.id, { ...mail, shared: "subject" });
    }
  });
  const { members, shared } = connections();
  change({
    members: members.filter((one) => one.by !== member),
    // A shared account stays with whoever takes over.
    shared: shared.map((one) => (one.by === member ? { ...one, by: heir } : one)),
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

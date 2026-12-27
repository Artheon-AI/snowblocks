// PROTOTYPE ONLY. The CRM a workspace starts with. `state` is the "Records" tweak: "months" is a
// team that has used it for half a year, "imported" an hour after a first import, "empty" nothing.
import { addMonths, at, TODAY } from "../dates";
import type { CrmList, Data, Entry, Kind, Rec, Task, Value, Who } from "../model";
import { CONFIG, READY_VIEWS } from "../schema";
import { ADVISORY } from "./advisory";
import { COMPANIES } from "./companies";
import { CONTACTS, MORE } from "./contacts";
import { DEALS, TASKS } from "./deals";
import { LISTS } from "./lists";
import { FILES, LINES, MAILS, MEETINGS, NOTES, type MailMore } from "./stories";

const MEMBERS: Record<string, string> = {
  mara: "Mara Voss",
  jonas: "Jonas Reiter",
  priya: "Priya Nair",
  teo: "Teo Almeida",
};
const member = (id: string): Who => ({ type: "person", name: MEMBERS[id] ?? id });

export const emptyData = (): Data => ({
  records: {},
  tasks: {},
  notes: {},
  emails: {},
  meetings: {},
  files: {},
  history: {},
  lists: {},
  views: {},
  imports: {},
  trash: {},
  config: { all: CONFIG },
});

export function seedFor(ws: string, state: string): Data {
  if (state === "empty" || (ws !== "labs" && ws !== "advisory")) return emptyData();
  if (state === "imported") return imported();
  if (state === "large" && ws === "labs") return large();
  return ws === "advisory" ? ADVISORY(builder) : labs();
}

/** Puts things into a CRM with ids that are the same on every load. */
export function builder(data: Data = emptyData()) {
  let line = 0;
  const log = (entry: Omit<Entry, "id">) => {
    const id = `s${String((line += 1))}`;
    data.history[id] = { ...entry, id };
  };
  return {
    data,
    log,
    record(
      kind: Kind,
      id: string,
      name: string,
      values: Record<string, Value>,
      made: { at: string; by: Who; links?: string[]; stageSince?: string },
    ): Rec {
      const ref = `${kind}:${id}`;
      const { at: created, by, links, stageSince } = made;
      const record: Rec = {
        ref,
        kind,
        name,
        values,
        created,
        by,
        ...(links ? { links } : {}),
        ...(stageSince ? { stageSince } : {}),
      };
      data.records[ref] = record;
      log({ ref, at: created, who: by, what: "created" });
      return record;
    },
    task(title: string, about: string[], due: number | null, owner: string, done?: number): Task {
      const id = `t${String(Object.keys(data.tasks).length + 1)}`;
      const task: Task = {
        id,
        title,
        about,
        owner,
        due: due === null ? undefined : at(due),
        created: at(Math.min(-1, (due ?? 0) - 9), "09:00"),
        by: member(owner),
        ...(done === undefined ? {} : { done: at(-done, "16:20") }),
      };
      data.tasks[id] = task;
      return task;
    },
    mail(
      thread: string,
      subject: string,
      from: string,
      to: string[],
      when: string,
      body: string,
      shared: "all" | "subject" = "subject",
      more: MailMore = {},
    ) {
      const id = `m${String(Object.keys(data.emails).length + 1)}`;
      const mailbox = [from, ...to].find((who) => who in MEMBERS) ?? "mara";
      data.emails[id] = { id, thread, subject, from, to, at: when, body, mailbox, shared, ...more };
    },
    meet(
      title: string,
      start: string,
      minutes: number,
      people: string[],
      place: string,
      about?: string[],
      summary?: string,
      booking?: string,
    ) {
      const id = `g${String(Object.keys(data.meetings).length + 1)}`;
      data.meetings[id] = {
        id,
        title,
        start,
        minutes,
        with: people,
        place,
        ...(about ? { about } : {}),
        ...(summary ? { summary } : {}),
        ...(booking ? { booking } : {}),
        ...(place === "Phone" ? { logged: "call" as const } : {}),
      };
    },
    note(
      id: string,
      title: string,
      body: string,
      about: string[],
      by: Who,
      when: string,
      list?: string,
      meeting?: string,
    ) {
      data.notes[id] = {
        id,
        title,
        body,
        about,
        by,
        created: when,
        updated: when,
        ...(list ? { list } : {}),
        ...(meeting ? { meeting } : {}),
      };
    },
    file(name: string, size: string, about: string[], by: Who, when: string) {
      const id = `f${String(Object.keys(data.files).length + 1)}`;
      data.files[id] = { id, name, size, about, by, at: when };
    },
    list(list: Omit<CrmList, "order">) {
      data.lists[list.id] = { ...list, order: Object.keys(data.lists).length };
    },
  };
}
export type Builder = typeof builder;

// ---------------------------------------------------------------- Tidewater Labs, six months in

/** What other blocks know about them. */
const LINKS: Record<string, string[]> = {
  "company:halden": [
    "lead:ines",
    "sequence:pilot",
    "meeting:halden-intro",
    "project:halden-onboarding",
    "doc:pricing",
  ],
  "company:kestrel": ["lead:tomas", "sequence:fintech"],
  "person:ines": ["lead:ines", "meeting:halden-intro"],
  "person:tomas": ["lead:tomas"],
  "deal:halden-pilot": ["project:halden-onboarding", "doc:pricing"],
};

const importedFrom = (file: string): Who => ({ type: "import", name: file });
const BLOCKS: Record<string, string> = { Leads: "leads", Outreach: "outreach" };
const maker = (source: string, owner: string): Who =>
  BLOCKS[source]
    ? { type: "block", name: source, block: BLOCKS[source] }
    : source === "Import"
      ? importedFrom("contacts-2026.csv")
      : member(owner);

/** Mail with everybody who has no story of their own. */
const THREADS: [subject: string, ours: string, theirs: string][] = [
  [
    "Rotas and overtime",
    "Hi {name},\n\nThank you for your time. I have written down what we said about overtime and who approves it. Did I miss anything?",
    "Hi,\n\nThat is all of it. I will show it to the others this week and come back to you.",
  ],
  [
    "Prices for your team",
    "Hi {name},\n\nHere are the prices for the number of people you named. It gets cheaper from 50 on.",
    "Thank you. That is about what we expected. Let me check it with Finance.",
  ],
  [
    "How others plan nights",
    "Hi {name},\n\nYou asked how others plan nights and weekends. The short answer: with a fixed pattern and swaps on top of it.",
    "Good to know. Could we see that with our own shifts?",
  ],
  [
    "Moving over from spreadsheets",
    "Hi {name},\n\nWe can read your spreadsheet as it is, so nobody has to type anything twice.",
    "That would help a lot. I will send you last month's file.",
  ],
];

/**
 * What an import leaves behind: a company and a contact that are there twice, so that Duplicates has
 * something to show.
 */
function twice(data: Data): void {
  const again = (ref: string, name: string, values: Record<string, Value>) => {
    const rec = data.records[ref];
    if (rec) data.records[ref] = { ...rec, name, values: { ...rec.values, ...values } };
  };
  const domain = "stonecroft-homes.example";
  again("company:dunmore", "Stonecroft Homes Ltd", {
    domain,
    place: "York, United Kingdom",
    ...(data.records["company:dunmore"]?.values.about
      ? { about: "Care homes in and around York.", industry: "Healthcare", employees: 260 }
      : {}),
  });
  for (const id of ["declan-kearney", "sinead-hanlon"]) {
    const rec = data.records[`person:${id}`];
    if (rec) again(rec.ref, rec.name, { email: `${id.split("-")[0] ?? id}@${domain}` });
  }
  again("person:sanne", "Lotte Vermeer", { title: "COO", email: "l.vermeer@brakel.example" });
}

/** 5,000 companies, to feel how a long table behaves. `&crmData=large` in the address opens it. */
function large(): Data {
  const data = labs();
  for (let nth = COMPANIES.length; nth < 5000; nth += 1) {
    const one = COMPANIES[nth % COMPANIES.length];
    const from = one && data.records[`company:${one.id}`];
    if (!one || !from) continue;
    const ref = `company:long-${String(nth)}`;
    const name = `${one.name} ${String(Math.floor(nth / COMPANIES.length) + 1)}`;
    data.records[ref] = {
      ...from,
      ref,
      name,
      values: {
        ...from.values,
        owner: ["mara", "jonas", "priya"][(nth * 7) % 3] ?? "mara",
        employees: 5 + ((nth * 37) % 480),
        domain: `long-${String(nth)}.example`,
      },
      created: at(-(nth % 400), "09:00"),
    };
  }
  return data;
}

function labs(): Data {
  const build = builder();
  const { data } = build;

  for (const one of COMPANIES) {
    const ref = `company:${one.id}`;
    const links = LINKS[ref];
    build.record(
      "company",
      one.id,
      one.name,
      {
        status: one.status,
        owner: one.owner,
        about: one.about,
        domain: one.domain,
        industry: one.industry,
        employees: one.employees,
        place: `${one.city}, ${one.country}`,
        source: one.source,
      },
      {
        at: at(-one.added, "08:39"),
        by: maker(one.source, one.owner),
        ...(links ? { links } : {}),
      },
    );
  }
  const people: Record<string, string[]> = {};
  for (const [index, one] of CONTACTS.entries()) {
    const company = COMPANIES.find((entry) => entry.id === one.company);
    const ref = `person:${one.id}`;
    const links = LINKS[ref];
    const owner = one.owner ?? company?.owner ?? "mara";
    const source = one.source ?? company?.source ?? "Website";
    if (company) (people[company.id] ??= []).push(ref);
    build.record(
      "person",
      one.id,
      one.name,
      {
        title: one.title,
        email: one.email,
        owner,
        place: one.place,
        source,
        ...(one.phone ? { phone: one.phone } : {}),
        ...(company
          ? { company: `company:${company.id}` }
          : { status: one.title.includes("investor") ? "partner" : "prospect" }),
        ...(index % 3 !== 2 ? { linkedin: `linkedin.example/in/${one.id}` } : {}),
      },
      {
        at: at(-Math.max(1, (one.added ?? company?.added ?? 20) - (index % 4)), "08:39"),
        by: maker(source, owner),
        ...(links ? { links } : {}),
      },
    );
  }

  for (const [id, { emails, phones, also }] of Object.entries(MORE)) {
    const rec = data.records[`person:${id}`];
    if (!rec) continue;
    const { email, phone, company } = rec.values;
    const all = (first: Value, rest: string[]) => [String(first), ...rest];
    const refs = also?.map((one) => `company:${one.company}`);
    data.records[rec.ref] = {
      ...rec,
      values: {
        ...rec.values,
        ...(emails ? { emails: all(email, emails) } : {}),
        ...(phones ? { phones: all(phone, phones) } : {}),
        ...(refs ? { companies: all(company, refs) } : {}),
      },
      ...(also
        ? {
            titles: Object.fromEntries(also.map((one) => [`company:${one.company}`, one.title])),
          }
        : {}),
    };
  }
  twice(data);
  for (const mail of MAILS) build.mail(...mail);
  for (const meeting of MEETINGS) build.meet(...meeting);
  const written = new Set(["halden", "kestrel", "northgate", "lumen"]);
  for (const [index, company] of COMPANIES.entries()) {
    const [first, second] = people[company.id] ?? [];
    if (!first || written.has(company.id)) continue;
    const name = data.records[first]?.name.split(" ")[0] ?? "";
    const owner = company.owner;
    const { last } = company;
    if (last !== undefined) {
      const rounds = company.status === "customer" ? 3 : last < 15 ? 2 : 1;
      for (let round = 0; round < rounds; round += 1) {
        const [subject = "", ours = "", theirs = ""] =
          THREADS[(index + round) % THREADS.length] ?? [];
        const day = last + round * 17;
        if (day > company.added) break;
        const thread = `${company.id}-${String(round)}`;
        const whom = round === 1 && second ? second : first;
        const to = data.records[whom]?.name.split(" ")[0] ?? name;
        build.mail(
          thread,
          subject,
          owner,
          [whom],
          at(-day - 1, "09:4" + String(index % 10)),
          `${ours.replace("{name}", to)}\n\n${MEMBERS[owner]?.split(" ")[0] ?? ""}`,
        );
        if (index % 5 !== 4)
          build.mail(
            thread,
            subject,
            whom,
            [owner],
            at(-day, "14:1" + String(index % 10)),
            `${theirs}\n\n${to}`,
          );
      }
      if (company.status === "customer" || last < 10)
        build.meet(
          company.status === "customer"
            ? `Review with ${company.name}`
            : `First call with ${company.name}`,
          at(-Math.min(company.added, last + 6), "11:00"),
          30,
          [owner, first, ...(second && index % 2 ? [second] : [])],
          "Video",
          [`company:${company.id}`],
          company.status === "customer"
            ? "Everything runs. They asked for a view of who is off next month."
            : "They plan in spreadsheets and lose a day a week to it. Interested, not in a hurry.",
        );
    }
    if (company.next !== undefined) {
      // Nobody meets between Christmas and the first days of January.
      const next = company.next >= 8 && company.next <= 18 ? company.next + 12 : company.next;
      build.meet(
        `Call with ${name}, ${company.name}`,
        at(next, "10:30"),
        30,
        [owner, first],
        "Video",
        [`company:${company.id}`],
      );
    }
  }

  const order = ["new", "meeting", "proposal", "negotiation"];
  for (const deal of DEALS) {
    const ref = `deal:${deal.id}`;
    const contacts =
      deal.contacts.length > 0
        ? deal.contacts.map((id) => `person:${id}`)
        : (people[deal.company ?? ""] ?? []).slice(0, 1);
    const links = LINKS[ref];
    build.record(
      "deal",
      deal.id,
      deal.name,
      {
        stage: deal.stage,
        value: deal.value,
        owner: deal.owner,
        company: `company:${deal.company ?? ""}`,
        contacts,
        type: deal.type,
        source: deal.source,
        close: at(deal.close),
        ...(deal.stage === "won" || deal.stage === "lost" ? { closed: at(-deal.since) } : {}),
        ...(deal.paused === undefined ? {} : { pausedUntil: at(deal.paused) }),
        ...(deal.again === undefined ? {} : { tryAgain: at(deal.again) }),
        ...deal.extra,
      },
      {
        at: at(-deal.added, "10:20"),
        by: member(deal.owner),
        stageSince: at(-deal.since),
        ...(links ? { links } : {}),
      },
    );
    const made = build.data.records[ref];
    if (made && deal.roles)
      made.roles = Object.fromEntries(
        Object.entries(deal.roles).map(([who, role]) => [`person:${who}`, role]),
      );
    if (made && deal.before) {
      const { reason, note, days } = deal.before;
      made.lostBefore = { reason, note, on: at(-days), from: "meeting" };
      const turn = (day: number, from: string, to: string) =>
        build.log({
          ref,
          at: at(-day, "11:05"),
          who: member(deal.owner),
          what: "changed",
          field: "stage",
          from,
          to,
        });
      turn(deal.added - 12, "new", "meeting");
      turn(days, "meeting", "lost");
      turn(deal.since, "lost", deal.stage);
    }
    // The way it came, one stage after another.
    const reached = order.indexOf(deal.stage);
    const path =
      reached === -1
        ? [...order.slice(0, deal.stage === "won" ? 4 : (deal.got ?? 3)), deal.stage]
        : order.slice(0, reached + 1);
    for (let step = 1; step < path.length; step += 1) {
      const share = (path.length - 1 - step) / Math.max(1, path.length - 1);
      const day = Math.round(deal.since + (deal.added - deal.since) * share);
      const last = step === path.length - 1;
      build.log({
        ref,
        at: at(-day, last && deal.since === 0 ? "08:15" : "15:1" + String(step)),
        who: member(deal.owner),
        what: "changed",
        field: "stage",
        from: path[step - 1],
        to: path[step],
      });
    }
  }
  for (const task of TASKS) build.task(...task);
  // Won for twelve months, so a month before it ends its owner is asked to renew it.
  const line = data.records["deal:rivetworks-line"];
  if (line) {
    const renew = build.task(`Renew: ${line.name}`, [line.ref], 1, "mara");
    const won = String(line.values.closed);
    Object.assign(renew, { renew: true, due: addMonths(won, 11), created: `${won}T15:13` });
  }
  for (const note of NOTES) build.note(...note);
  for (const file of FILES) build.file(...file);
  for (const [ref, when, who, what] of LINES)
    build.log(
      "text" in what
        ? { ref, at: when, who, what: "block", text: what.text }
        : { ref, at: when, who, what: "changed", ...what },
    );
  for (const list of LISTS) {
    build.list(list);
    for (const entry of list.entries)
      build.log({
        ref: entry.ref,
        at: entry.added,
        who: entry.by,
        what: "listed",
        list: list.id,
        text: list.name,
      });
  }
  // One company is in the trash, so the trash has something to show.
  build.record(
    "company",
    "test-company",
    "Test company",
    { status: "prospect", owner: "jonas" },
    { at: at(-30, "09:00"), by: member("jonas") },
  );
  const test = data.records["company:test-company"];
  if (test) data.records[test.ref] = { ...test, deleted: at(-4, "17:05") };
  data.trash["note-old"] = {
    id: "note-old",
    at: "notes",
    name: "Questions for the spring event",
    deleted: at(-2, "09:20"),
    thing: {
      id: "note-old",
      title: "Questions for the spring event",
      body: "Who speaks first, and how many chairs do we need?",
      about: [],
      by: member("mara"),
      created: at(-12, "14:00"),
      updated: at(-12, "14:00"),
    },
  };
  data.config = {
    all: { ...data.config.all, currencies: [{ id: "GBP" }, { id: "USD", rate: 0.9 }] },
  };
  // The one view somebody made for themselves.
  const ready = READY_VIEWS.find((view) => view.id === "companies-prospects");
  if (ready)
    data.views["view-benelux"] = {
      ...ready,
      id: "view-benelux",
      name: "Warehouses",
      ready: false,
      filters: [
        { id: "industry", field: "industry", op: "is", value: ["Warehousing", "Cold storage"] },
      ],
      order: 20,
    };
  return data;
}

// ---------------------------------------------------------------- an hour after the first import

function imported(): Data {
  const build = builder();
  const file = "contacts-2026.csv";
  const by = importedFrom(file);
  const when = `${TODAY}T11:20`;
  for (const one of COMPANIES)
    build.record(
      "company",
      one.id,
      one.name,
      {
        status: "prospect",
        owner: "mara",
        domain: one.domain,
        place: `${one.city}, ${one.country}`,
        source: "Import",
      },
      { at: when, by },
    );
  for (const one of CONTACTS)
    build.record(
      "person",
      one.id,
      one.name,
      {
        title: one.title,
        email: one.email,
        owner: "mara",
        source: "Import",
        ...(one.phone ? { phone: one.phone } : {}),
        ...(one.company ? { company: `company:${one.company}` } : {}),
      },
      { at: when, by },
    );
  twice(build.data);
  build.data.imports.first = {
    id: "first",
    file,
    at: when,
    made: COMPANIES.length + CONTACTS.length,
    updated: 0,
    commit: "",
  };
  return build.data;
}

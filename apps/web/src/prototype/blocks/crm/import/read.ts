// PROTOTYPE ONLY. Reading a file, guessing what its columns are, and finding out what each row
// would do before anything is done.
import { readCell } from "../cells";
import { twinOf } from "../duplicates";
import { inOrder, listOf, MANY, manyOf } from "../many";
import {
  blank,
  newId,
  recordsOf,
  same,
  TONES,
  type Data,
  type Field,
  type FieldType,
  type Kind,
  type NewRecord,
  type Rec,
  type Value,
} from "../model";
import { companyDomain, domainIn, nameOfDomain, nameOfEmail, plainName } from "../naming";
import { fieldAt, fieldsOf } from "../schema";
import { readValue } from "../values";

export type Sheet = { head: string[]; rows: string[][] };

/** Commas, semicolons or tabs, with quoted cells. */
function cellsOf(text: string): string[][] {
  const start = text.slice(0, 2000);
  const by =
    ["\t", ";", ","]
      .map((mark) => ({ mark, count: start.split(mark).length }))
      .sort((a, b) => b.count - a.count)[0]?.mark ?? ",";
  const rows: string[][] = [[]];
  let cell = "";
  let quoted = false;
  const all = text
    .replace(/^\uFEFF/, "")
    .replaceAll("\r", "")
    .trimEnd();
  const push = () => {
    rows.at(-1)?.push(cell.trim());
    cell = "";
  };
  for (let i = 0; i < all.length; i += 1) {
    const char = all[i];
    if (quoted) {
      if (char === '"' && all[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell === "") quoted = true;
    else if (char === by) push();
    else if (char === "\n") {
      push();
      rows.push([]);
    } else cell += char;
  }
  push();
  return rows;
}

/** Some exports begin with a few lines of notes, so the headings are the first full line. */
export function readSheet(text: string): Sheet {
  const rows = cellsOf(text);
  const wide = Math.max(...rows.slice(0, 12).map((row) => row.filter(Boolean).length));
  const at = Math.max(
    0,
    rows.slice(0, 12).findIndex((row) => row.filter(Boolean).length === wide),
  );
  return {
    head: (rows[at] ?? []).map((name, index) => name || `Column ${String(index + 1)}`),
    rows: rows.slice(at + 1).filter((row) => row.some(Boolean)),
  };
}

// ---------------------------------------------------------------- what the columns are

/** Two parts of a name that some files keep apart. */
export const FIRST = "first-name";
export const LAST = "last-name";

/** What other programs call the things a CRM knows, without case and punctuation. */
const WORDS: Record<string, string[]> = {
  [FIRST]: ["first name", "given name", "firstname"],
  [LAST]: ["last name", "family name", "surname", "lastname"],
  name: [
    "name",
    "full name",
    "display name",
    "company name",
    "deal name",
    "record",
    "account name",
  ],
  company: [
    "company",
    "company name",
    "organisation",
    "organization",
    "organization name",
    "organization 1 name",
    "account",
    "account name",
    "associated company",
    "current company",
    "employer",
  ],
  email: [
    "email",
    "e mail",
    "mail",
    "email address",
    "e mail address",
    "e mail 1 value",
    "work email",
    "primary email",
    "email addresses",
  ],
  phone: [
    "phone",
    "telephone",
    "mobile",
    "phone number",
    "mobile phone",
    "business phone",
    "phone 1 value",
    "company phone",
    "phone numbers",
    "main phone",
  ],
  domain: ["website", "domain", "url", "company domain name", "domains", "web page", "website url"],
  title: ["job title", "role", "position", "organization title", "organization 1 title", "title"],
  employees: ["employees", "size", "staff", "number of employees", "headcount", "employee range"],
  place: ["location", "city", "place", "primary location", "business city", "address 1 city"],
  industry: ["industry", "sector", "categories"],
  status: ["status", "lifecycle stage", "relationship type"],
  linkedin: [
    "linkedin",
    "linkedin url",
    "person linkedin url",
    "company linkedin url",
    "profile",
    "profile url",
  ],
  owner: [
    "owner",
    "account manager",
    "contact owner",
    "company owner",
    "deal owner",
    "assigned to",
    "account owner",
    "record owner",
  ],
  about: ["description", "about", "notes", "about us"],
  source: ["source", "lead source", "original source"],
  value: ["value", "amount", "deal value", "price", "deal amount"],
  stage: ["stage", "deal stage", "pipeline stage"],
  close: ["close date", "expected close", "expected close date", "closing date"],
  type: ["type", "deal type"],
  "list.stage": ["stage", "status"],
};
const plain = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Programs whose files are known by their headings. */
const PROGRAMS: { name: string; heads: string[] }[] = [
  { name: "Google Contacts", heads: ["e mail 1 value"] },
  { name: "Outlook", heads: ["e mail address", "business phone"] },
  { name: "LinkedIn", heads: ["connected on", "position"] },
];
export const programOf = (head: string[]): string | undefined => {
  const said = new Set(head.map(plain));
  return PROGRAMS.find((program) => program.heads.every((name) => said.has(name)))?.name;
};

/** Contacts have an address or two names, deals an amount or a stage. */
export function kindFor(head: string[], start: Kind): Kind {
  const said = head.map(plain);
  const has = (id: string) => said.some((name) => WORDS[id]?.includes(name));
  if (has("email") || has(FIRST)) return "person";
  if (
    said.some((name) => ["amount", "deal", "deal name", "deal stage", "close date"].includes(name))
  )
    return "deal";
  return said.some((name) => ["company", "company name", "employees", "sector"].includes(name)) ||
    has("domain")
    ? "company"
    : start;
}

const NEVER = new Set(["contacts", "lostReason", "lostNote", "tryAgain", "pausedUntil"]);
export const canImport = (field: Field): boolean => !field.computed && !NEVER.has(field.id);

/** The path for each column, or nothing where nobody knows. */
export function guess(data: Data, kind: Kind, head: string[], listId?: string): (string | null)[] {
  const list = listId ? data.lists[listId] : undefined;
  const paths = [
    ...(list?.fields.map((field) => `list.${field.id}`) ?? []),
    ...fieldsOf(data, kind)
      .filter(canImport)
      .map((field) => field.id),
    ...(kind === "person" ? [FIRST, LAST] : []),
    ...(list ? ["list.stage"] : []),
  ];
  const taken = new Set<string>();
  const connections = kind === "person" && programOf(head) === "LinkedIn";
  const nameOf = (path: string) => plain(fieldAt(data, kind, path, listId)?.name ?? "");
  return head.map((name) => {
    const said = plain(name);
    const fits = (path: string) => !taken.has(path);
    // Its own name says it best. "Company" in a file of companies is their name.
    const found =
      // Its file calls the address of a profile only "URL".
      (connections && said === "url" ? "linkedin" : undefined) ??
      paths.find((path) => fits(path) && nameOf(path) === said) ??
      paths.find(
        (path) =>
          fits(path) &&
          WORDS[path]?.includes(said) &&
          // On a file of contacts the company's name is not the contact's.
          !(path === "name" && kind !== "company" && /company|account/.test(said)),
      ) ??
      (kind === "company" && ["company", "organisation", "organization", "account"].includes(said)
        ? "name"
        : undefined);
    if (!found || taken.has(found)) return null;
    taken.add(found);
    return found;
  });
}

/** What the values of a column look like, for a field that is made for it. */
export function fieldFor(name: string, values: string[]): Field {
  const said = values.filter(Boolean);
  const every = (test: (text: string) => boolean) => said.length > 0 && said.every(test);
  const kinds = [...new Set(said)];
  const type: FieldType = every((text) => /^(yes|no|true|false)$/i.test(text))
    ? "check"
    : every((text) => /^[€$£]/.test(text))
      ? "money"
      : every((text) => /^-?\d[\d\s,.]*$/.test(text))
        ? "number"
        : every(
              (text) =>
                readValue({ id: "", name: "", type: "date" }, text) !== undefined &&
                /\d/.test(text),
            )
          ? "date"
          : every((text) => /^https?:\/\//.test(text))
            ? "link"
            : kinds.length <= 8 && kinds.length < said.length && every((text) => text.length < 28)
              ? "select"
              : "text";
  return {
    id: `own-${newId("f")}`,
    name,
    type,
    own: true,
    width: 140,
    ...(type === "select"
      ? {
          options: kinds.map((text, index) => ({
            id: newId("o"),
            name: text,
            tone: TONES[index % TONES.length] ?? "slate",
          })),
        }
      : {}),
  };
}

// ---------------------------------------------------------------- what would happen

/** What happens to a record that is there already. */
export type Mode = "fill" | "overwrite" | "leave";
export type Failed = { row: number; text: string; cells: string[] };
export type Plan = {
  /** With the new fields and choices in it, which the values are read against. */
  data: Data;
  records: NewRecord[];
  made: { name: string; note: string }[];
  changed: { ref: string; name: string; values: Record<string, Value>; note: string }[];
  left: { name: string; note: string }[];
  failed: Failed[];
  /** New companies that contacts or deals belong to. */
  companies: string[];
  /** Values that no field takes, which are left out while the row comes in. */
  lost: { field: string; text: string; count: number }[];
  /** Choices that own fields get. */
  added: { field: string; names: string[] }[];
  entries: { ref: string; values: Record<string, Value> }[];
  /** Rows that look like a record that is there. Each is a new one unless somebody says otherwise. */
  maybe: { row: number; name: string; note: string; rec: Rec; why: string }[];
};

/** The CRM as it will be: with the fields that are made for columns, and choices nobody had yet. */
function grown(
  data: Data,
  kind: Kind,
  listId: string | undefined,
  sheet: Sheet,
  columns: (string | null)[],
  fresh: Field[],
): { data: Data; added: Plan["added"] } {
  const added: Plan["added"] = [];
  const grow = (field: Field, path: string): Field => {
    const at = columns.indexOf(path);
    if (at === -1 || !field.own || (field.type !== "select" && field.type !== "multi"))
      return field;
    const known = new Set(field.options?.map((option) => plain(option.name)));
    const names: string[] = [];
    for (const row of sheet.rows)
      for (const name of (row[at] ?? "").split(field.type === "multi" ? /\s*[,;]\s*/ : /\n/)) {
        if (!name.trim() || known.has(plain(name))) continue;
        known.add(plain(name));
        names.push(name.trim());
      }
    if (names.length === 0) return field;
    added.push({ field: field.name, names });
    const options = field.options ?? [];
    return {
      ...field,
      options: [
        ...options,
        ...names.map((name, index) => ({
          id: newId("o"),
          name,
          tone: TONES[(options.length + index) % TONES.length] ?? ("slate" as const),
        })),
      ],
    };
  };
  const { all } = data.config;
  const list = listId ? data.lists[listId] : undefined;
  return {
    added,
    data: {
      ...data,
      config: {
        all: {
          ...all,
          fields: {
            ...all.fields,
            [kind]: [...all.fields[kind], ...fresh].map((field) => grow(field, field.id)),
          },
        },
      },
      lists: list
        ? {
            ...data.lists,
            [list.id]: {
              ...list,
              fields: list.fields.map((field) => grow(field, `list.${field.id}`)),
            },
          }
        : data.lists,
    },
  };
}

export function planOf(
  before: Data,
  kind: Kind,
  sheet: Sheet,
  columns: (string | null)[],
  mode: Mode,
  listId?: string,
  fresh: Field[] = [],
  /** The rows of `maybe` that somebody said are the same. */
  chosen: ReadonlySet<number> = new Set(),
): Plan {
  const { data, added } = grown(
    before,
    kind,
    listId,
    sheet,
    columns,
    fresh.filter((field) => columns.includes(field.id)),
  );
  const plan: Plan = {
    data,
    records: [],
    made: [],
    changed: [],
    left: [],
    failed: [],
    companies: [],
    lost: [],
    added,
    entries: [],
    maybe: [],
  };
  const fields = columns.map((path) =>
    path && path !== FIRST && path !== LAST ? fieldAt(data, kind, path, listId) : undefined,
  );
  const known = recordsOf(data, "company");
  const companies = new Map<string, string>();
  for (const rec of known) companies.set(plainName(rec.name), rec.ref);
  const domains = new Map(known.map((rec) => [String(rec.values.domain ?? ""), rec.ref]));
  const lose = (field: string, text: string) => {
    const there = plan.lost.find((one) => one.field === field && one.text === text);
    if (there) there.count += 1;
    else plan.lost.push({ field, text, count: 1 });
  };
  /** The company with this name, which is made when nobody has it yet. */
  const companyFor = (name: string, domain?: string): string => {
    const there = (domain && domains.get(domain)) || companies.get(plainName(name));
    if (there) return there;
    const ref = `#${String(plan.records.length)}`;
    plan.records.push({
      kind: "company",
      name,
      values: { source: "Import", ...(domain ? { domain } : {}) },
    });
    plan.companies.push(name);
    companies.set(plainName(name), ref);
    if (domain) domains.set(domain, ref);
    return ref;
  };

  const seen = new Set<string>();
  sheet.rows.forEach((row, index) => {
    const values: Record<string, Value> = {};
    const own: Record<string, Value> = {};
    let [name, first, last, company, wrong] = ["", "", "", "", ""];
    columns.forEach((path, at) => {
      const text = row[at]?.trim() ?? "";
      if (!path || !text) return;
      const field = fields[at];
      if (path === FIRST) first = text;
      else if (path === LAST) last = text;
      else if (path === "name") name = text;
      else if (path === "company") company = text;
      else if (field) {
        // Several addresses in one cell are common in exports. The first is the main one.
        const many = kind === "person" ? manyOf(path) : undefined;
        const [said = "", ...others] =
          field.type === "email" || field.id === "phone"
            ? text.split(/\s*(?::::|[,;])\s*/).filter(Boolean)
            : [text];
        const more = others.flatMap((one) => listOf(readCell(data, field, one)));
        if (many && more.length > 0) values[many] = more;
        const value =
          field.id === "domain" ? (domainIn(said) ?? undefined) : readCell(data, field, said);
        if (value === undefined) {
          if (field.type === "email") wrong = `“${text}” is not an email address`;
          else lose(field.name, text);
        } else if (path.startsWith("list.")) own[path.slice(5)] = value;
        else values[path] = value;
      }
    });
    for (const many of ["emails", "phones"]) if (values[many]) values[many] = inOrder(values, many);
    const email = String(values.email ?? "");
    name ||= [first, last].filter(Boolean).join(" ");
    name ||= email ? nameOfEmail(email) : nameOfDomain(String(values.domain ?? ""));
    if (!name) wrong ||= "It has no name";
    if (wrong) {
      plan.failed.push({ row: index + 2, text: wrong, cells: row });
      return;
    }
    const domain = companyDomain(email);
    if (kind !== "company" && company)
      values.company =
        companies.get(plainName(company)) ??
        (domain && plainName(nameOfDomain(domain)) === plainName(company)
          ? domains.get(domain)
          : undefined) ??
        `?${company}`;
    else if (kind === "person" && domain && domains.has(domain))
      values.company = domains.get(domain);
    const twin = twinOf(data, kind, name, values);
    // Only an address, a profile or a website says for sure that it is the same one. A name or a phone
    // number only looks like it, and then somebody decides.
    if (twin && !twin.sure)
      plan.maybe.push({
        row: index,
        name,
        note: email || String(values.domain ?? "") || company,
        rec: twin.rec,
        why: twin.why,
      });
    const found = twin && (twin.sure || chosen.has(index)) ? twin.rec : undefined;
    const signs = [
      ...(found ? [found.ref] : []),
      ...inOrder(values, "emails"),
      ...listOf(values.domain),
      ...listOf(values.linkedin),
    ].map((sign) => sign.toLowerCase());
    const keys = signs.length > 0 ? signs : [row.join("\n")];
    if (keys.some((key) => seen.has(key))) {
      plan.left.push({ name, note: "Twice in the file" });
      return;
    }
    for (const key of keys) seen.add(key);
    // Only for a value that is kept is it sure that somebody needs the company.
    const real = (all: Record<string, Value>): Record<string, Value> => {
      const said = all.company;
      return typeof said === "string" && said.startsWith("?")
        ? { ...all, company: companyFor(said.slice(1), domain) }
        : all;
    };
    if (!found) {
      const filled = real(values);
      const ref = `#${String(plan.records.length)}`;
      plan.records.push({
        kind,
        name,
        values: { ...filled, source: filled.source ?? "Import" },
      });
      plan.made.push({ name, note: email || String(values.domain ?? "") || company });
      if (listId) plan.entries.push({ ref, values: own });
      return;
    }
    if (listId) plan.entries.push({ ref: found.ref, values: own });
    // Addresses and numbers are added to those that are there, so none is lost.
    const several = (kind === "person" ? ["emails", "phones"] : []).flatMap(
      (many): [string, Value][] => {
        const now = inOrder(found.values, many);
        const more = inOrder(values, many).filter((one) => !now.includes(one));
        return more.length > 0 && (mode === "overwrite" || (mode === "fill" && now.length === 0))
          ? [[many, [...now, ...more]]]
          : [];
      },
    );
    const news = Object.entries(mode === "leave" ? {} : values).filter(([field, value]) => {
      if (kind === "person" && (field in MANY || field === "email" || field === "phone"))
        return false;
      const now = found.values[field];
      return (
        field !== "source" &&
        !blank(value) &&
        !same(now, value) &&
        (mode === "overwrite" || blank(now))
      );
    });
    news.push(...several);
    if (news.length > 0)
      plan.changed.push({
        ref: found.ref,
        name: found.name,
        values: real(Object.fromEntries(news)),
        note: news.map(([field]) => fieldAt(data, kind, field)?.name ?? field).join(", "),
      });
    else
      plan.left.push({ name: found.name, note: mode === "leave" ? "Already here" : "Nothing new" });
  });
  return plan;
}

/** The rows that did not come in, with the reason, to put right and import again. */
export const failedSheet = (sheet: Sheet, failed: Failed[]): string => {
  const quote = (text: string) => (/[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);
  return [
    [...sheet.head, "What is wrong"],
    ...failed.map((one) => [...sheet.head.map((_name, at) => one.cells[at] ?? ""), one.text]),
  ]
    .map((row) => row.map(quote).join(","))
    .join("\n");
};

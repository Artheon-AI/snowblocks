// PROTOTYPE ONLY. The fields each kind of record comes with, the pipeline and the ready-made views.
// Fields a team adds stand in `config.fields` (see model.ts). `fieldsOf` returns both.
import type {
  Calc,
  Column,
  Config,
  Data,
  Field,
  Filter,
  Kind,
  Money,
  PageId,
  Sort,
  View,
} from "./model";

const field = (
  id: string,
  name: string,
  type: Field["type"],
  extra: Partial<Field> = {},
): Field => ({ id, name, type, ...extra });

export const INDUSTRIES = [
  "Warehousing",
  "Freight",
  "Cold storage",
  "Food",
  "Retail",
  "Healthcare",
  "Fintech",
  "Manufacturing",
  "Services",
].map((name) => ({ id: name, name }));

export const CONFIG: Config = {
  stages: [
    { id: "new", name: "New", tone: "slate", chance: 10, target: 7 },
    { id: "meeting", name: "Meeting", tone: "blue", chance: 30, target: 14 },
    { id: "proposal", name: "Proposal", tone: "violet", chance: 50, target: 21 },
    { id: "negotiation", name: "Negotiation", tone: "amber", chance: 80, target: 14 },
    { id: "won", name: "Won", tone: "green", chance: 100, end: "won" },
    { id: "lost", name: "Lost", tone: "red", chance: 0, end: "lost" },
  ],
  statuses: [
    { id: "prospect", name: "Prospect", tone: "blue" },
    { id: "customer", name: "Customer", tone: "green" },
    { id: "former", name: "Former customer", tone: "slate" },
    { id: "partner", name: "Partner", tone: "violet" },
  ],
  sources: ["Leads", "Outreach", "Website", "Referral", "Event", "Import"].map((name) => ({
    id: name,
    name,
  })),
  // A renewal is a deal of this type, and the view "Renewals" shows them.
  dealTypes: ["New business", "Expansion", "Renewal"].map((name) => ({ id: name, name })),
  lostReasons: ["Price", "Timing", "Chose another product", "No answer", "Missing feature"].map(
    (name) => ({ id: name, name }),
  ),
  roles: ["Decides", "Signs", "Uses it", "On our side", "Introduced us"].map((name) => ({
    id: name,
    name,
  })),
  fields: { company: [], person: [], deal: [] },
};

/** What everyone sees worked out from mail, meetings and tasks. */
const CONTACT_DATES = [
  field("last", "Last contact", "date", { computed: true, behind: true, width: 128 }),
  field("next", "Next contact", "date", { computed: true, width: 128 }),
  field("strength", "Relationship", "strength", { computed: true, width: 120 }),
];
const CREATED = field("created", "Created", "date", { computed: true, behind: true, width: 112 });
/** A person, or the file of an import. */
const ADDED_BY = field("by", "Added by", "text", { computed: true, width: 140 });

const FIELDS: Record<Kind, (config: Config) => Field[]> = {
  company: ({ statuses, sources }) => [
    field("name", "Company", "text", { width: 240 }),
    field("status", "Status", "status", { options: statuses, width: 140 }),
    field("owner", "Owner", "user", { width: 112 }),
    field("about", "Description", "long", { width: 240 }),
    field("domain", "Website", "link", { width: 180 }),
    field("industry", "Industry", "select", { options: INDUSTRIES, width: 130 }),
    field("employees", "Employees", "number", { width: 104 }),
    field("place", "Location", "text", { width: 160 }),
    field("phone", "Phone", "phone", { width: 140 }),
    field("linkedin", "LinkedIn", "link", { width: 180 }),
    field("source", "Source", "select", { options: sources, width: 112 }),
    field("value", "Open deals", "money", { computed: true, width: 116 }),
    ...CONTACT_DATES,
    CREATED,
    ADDED_BY,
  ],
  person: ({ statuses, sources }) => [
    field("name", "Contact", "text", { width: 220 }),
    field("title", "Job title", "text", { width: 190 }),
    field("company", "Company", "record", { to: "company", width: 190 }),
    field("email", "Email", "email", { width: 220 }),
    field("phone", "Phone", "phone", { width: 140 }),
    field("owner", "Owner", "user", { width: 112 }),
    field("status", "Status", "status", { options: statuses, width: 140 }),
    field("place", "Location", "text", { width: 150 }),
    field("linkedin", "LinkedIn", "link", { width: 200 }),
    field("source", "Source", "select", { options: sources, width: 112 }),
    ...CONTACT_DATES,
    CREATED,
    ADDED_BY,
  ],
  deal: ({ stages, sources, dealTypes, lostReasons }) => [
    field("name", "Deal", "text", { width: 260 }),
    field("stage", "Stage", "status", { options: stages, width: 130 }),
    field("value", "Value", "value", { width: 112 }),
    field("step", "Next step", "step", { computed: true, width: 240 }),
    field("close", "Expected close", "date", { width: 124 }),
    field("owner", "Owner", "user", { width: 112 }),
    field("company", "Company", "record", { to: "company", width: 190 }),
    field("contacts", "Contacts", "records", { to: "person", width: 200 }),
    field("type", "Type", "select", { options: dealTypes, width: 128 }),
    field("source", "Source", "select", { options: sources, width: 112 }),
    field("days", "Days in stage", "days", { computed: true, width: 112 }),
    field("weighted", "Expected value", "money", { computed: true, width: 124 }),
    field("pausedUntil", "Paused until", "date", { width: 120 }),
    field("lostReason", "Lost because", "select", { options: lostReasons, width: 150 }),
    field("lostNote", "Note on losing", "long", { width: 220 }),
    field("lostIn", "Lost in", "status", {
      options: stages.filter((stage) => !stage.end),
      computed: true,
      width: 128,
    }),
    field("tryAgain", "Try again on", "date", { width: 120 }),
    field("closed", "Closed", "date", { computed: true, behind: true, width: 112 }),
    field("ends", "Runs until", "date", { computed: true, width: 112 }),
    ...CONTACT_DATES.slice(0, 2),
    CREATED,
    ADDED_BY,
  ],
};

/**
 * What a contact has several of, each with the first as the main one. The main one stands in the
 * field of its own ("email"), and these paths are the whole list, for the history and the details.
 */
const LISTS: Record<string, Field> = {
  emails: field("emails", "Email addresses", "text"),
  phones: field("phones", "Phone numbers", "text"),
  companies: field("companies", "Companies", "records", { to: "company" }),
};
/** "title@company:kestrel" is the job title at a company that is not the main one. */
export const TITLE_AT = "title@";

const known = new WeakMap<Config, Record<Kind, Field[]>>();
/** The fields of a kind in the order the CRM lists them, with the team's own at the end. */
export function fieldsOf(data: Data, kind: Kind): Field[] {
  const config = data.config.all;
  let all = known.get(config);
  if (!all) {
    all = {
      company: [...FIELDS.company(config), ...config.fields.company],
      person: [...FIELDS.person(config), ...config.fields.person],
      deal: [...FIELDS.deal(config), ...config.fields.deal],
    };
    known.set(config, all);
  }
  return all[kind];
}

/**
 * A field by its path. "status" is the record's own, "company.status" that of its company, and
 * "list.stage" or "list.<id>" belong to the list the page shows.
 */
export function fieldAt(data: Data, kind: Kind, path: string, listId?: string): Field | undefined {
  if (path.startsWith(TITLE_AT)) {
    const company = data.records[path.slice(TITLE_AT.length)];
    return { id: path, name: `Job title at ${company?.name ?? "a company"}`, type: "text" };
  }
  if (kind === "person" && LISTS[path]) return LISTS[path];
  if (path.startsWith("list.")) {
    const list = listId ? data.lists[listId] : undefined;
    const id = path.slice(5);
    if (!list) return undefined;
    if (id === "stage")
      return { id: path, name: "Stage", type: "status", options: list.stages, width: 130 };
    if (id === "added")
      return { id: path, name: "Added", type: "date", computed: true, behind: true, width: 112 };
    const own = list.fields.find((entry) => entry.id === id);
    return own && { ...own, id: path };
  }
  const dot = path.indexOf(".");
  if (dot !== -1) {
    const via = fieldsOf(data, kind).find((entry) => entry.id === path.slice(0, dot));
    const end = via?.to && fieldsOf(data, via.to).find((entry) => entry.id === path.slice(dot + 1));
    return via && end ? { ...end, id: path, name: `${via.name} › ${end.name}` } : undefined;
  }
  return fieldsOf(data, kind).find((entry) => entry.id === path);
}

// ---------------------------------------------------------------- money

export const NO_MONEY: Money = { once: 0, monthly: 0, months: 12 };
export const isMoney = (value: unknown): value is Money =>
  typeof value === "object" && value !== null && "monthly" in value;
/** What an amount comes to, in the currency it is in. */
export const total = (value: unknown): number =>
  isMoney(value) ? value.once + value.monthly * value.months : Number(value) || 0;

export const CURRENCIES = [
  { id: "EUR", name: "Euro", sign: "€" },
  { id: "USD", name: "US dollar", sign: "$" },
  { id: "GBP", name: "Pound", sign: "£" },
  { id: "CHF", name: "Swiss franc", sign: "CHF " },
  { id: "CZK", name: "Czech koruna", sign: "Kč " },
];
/** What one of each is worth in euros today. In the product these come in every day. */
const DAILY: Record<string, number> = { EUR: 1, USD: 0.86, GBP: 1.15, CHF: 1.07, CZK: 0.041 };

type Rates = Pick<Config, "currency" | "currencies">;
export const currencyOf = (config: Rates): string => config.currency ?? "EUR";
/** The rate of the day, in the currency of the workspace. */
export const dailyRate = (id: string, base: string): number =>
  Number(((DAILY[id] ?? 1) / (DAILY[base] ?? 1)).toPrecision(4));
/** What one of a currency is worth in the workspace's: as somebody typed it, or that of the day. */
export const rateOf = (config: Rates, id: string): number =>
  id === currencyOf(config)
    ? 1
    : (config.currencies?.find((one) => one.id === id)?.rate ?? dailyRate(id, currencyOf(config)));

let shown: Rates = {};
/** Every amount after this is shown, and added up, in the currency of the CRM that is open. */
export function showCurrency(config: Rates): void {
  shown = config;
}
export const ourCurrency = (): string => currencyOf(shown);
/** The workspace's currency and the others the team uses. */
export const usedCurrencies = (): string[] => [
  ourCurrency(),
  ...(shown.currencies ?? []).map((one) => one.id),
];
/** The currency of a deal, which is the workspace's unless it says another. */
export const currencyIn = (value: unknown): string =>
  (isMoney(value) ? value.currency : undefined) ?? ourCurrency();
export const isForeign = (value: unknown): boolean => currencyIn(value) !== ourCurrency();
/** The rate of a deal: that of today, or the one it was won or lost at. */
export const rateNow = (value: Money): number => value.rate ?? rateOf(shown, currencyIn(value));
/** In the currency of the workspace, in which everything is added up. */
export const ours = (value: unknown): number =>
  isForeign(value) && isMoney(value) ? total(value) * rateNow(value) : total(value);

const signOf = (id: string) => CURRENCIES.find((entry) => entry.id === id)?.sign ?? `${id} `;
export const euro = (value: number, currency = ourCurrency()): string =>
  `${signOf(currency)}${Math.round(value).toLocaleString("en-GB")}`;
/** What a deal is worth, in its own currency. */
export const price = (value: unknown): string => euro(total(value), currencyIn(value));
const SAID: [RegExp, string][] = [
  [/€|\beur(os?)?\b/i, "EUR"],
  [/\$|\busd\b/i, "USD"],
  [/£|\bgbp\b/i, "GBP"],
  [/\bchf\b/i, "CHF"],
  [/kč|\bczk\b/i, "CZK"],
];
/** Which currency somebody typed beside an amount, and the text without it. */
export function currencySaid(text: string): { currency?: string; rest: string } {
  const [mark, id] = SAID.find(([test]) => test.test(text)) ?? [];
  if (!mark || !id) return { rest: text };
  const rest = text.replace(new RegExp(mark.source, "gi"), " ").trim();
  return id === ourCurrency() ? { rest } : { currency: id, rest };
}
/** For the head of a column, where a whole number would crowd: €85.2k. */
export const euroShort = (value: number): string => {
  const sign = signOf(ourCurrency());
  return value >= 1_000_000
    ? `${sign}${(value / 1_000_000).toFixed(1).replace(/\.0$/, "")}m`
    : value >= 1000
      ? `${sign}${(value / 1000).toFixed(1).replace(/\.0$/, "")}k`
      : euro(value);
};

// ---------------------------------------------------------------- ready-made views

const view = (
  page: PageId,
  id: string,
  name: string,
  columns: string[],
  extra: Partial<View> = {},
): View => ({
  id: `${page}-${id}`,
  page,
  name,
  scope: "everyone",
  layout: "table",
  filters: [],
  sort: [],
  columns: columns.map((entry): Column => ({ field: entry })),
  calcs: { name: "count" },
  ready: true,
  order: 0,
  ...extra,
});
const where = (path: string, op: Filter["op"], value: Filter["value"] = null): Filter => ({
  id: `${path}-${op}`,
  field: path,
  op,
  value,
});
const by = (path: string, dir: Sort["dir"] = "up"): Sort[] => [{ field: path, dir }];
const SUMS: Record<string, Calc> = { name: "count", value: "sum" };

const COMPANY = ["name", "status", "owner", "value", "last", "next", "strength", "industry"];
const PERSON = ["name", "title", "company", "status", "email", "last", "strength", "owner"];
const DEAL = ["name", "stage", "value", "step", "close", "owner", "days", "type"];
const OPEN = where("stage", "not", ["won", "lost"]);

export const READY_VIEWS: View[] = [
  view("companies", "all", "All companies", COMPANY, { calcs: SUMS, sort: by("last", "down") }),
  view("companies", "customers", "Customers", COMPANY, {
    calcs: SUMS,
    filters: [where("status", "is", ["customer"])],
    sort: by("name"),
  }),
  view("companies", "prospects", "Prospects", COMPANY, {
    calcs: SUMS,
    filters: [where("status", "is", ["prospect"])],
    sort: by("last", "down"),
  }),
  view("companies", "mine", "Mine", COMPANY, {
    calcs: SUMS,
    scope: "mine",
    filters: [where("owner", "is", ["mara"])],
    sort: by("last", "down"),
  }),
  view("contacts", "all", "All contacts", PERSON, { sort: by("last", "down") }),
  view("contacts", "customers", "At customers", PERSON, {
    filters: [where("status", "is", ["customer"])],
    sort: by("company"),
  }),
  view("contacts", "quiet", "Not heard from in 60 days", PERSON, {
    filters: [where("last", "before", -60)],
    sort: by("last"),
  }),
  view("deals", "pipeline", "Pipeline", DEAL, {
    layout: "board",
    calcs: SUMS,
    filters: [OPEN],
  }),
  view("deals", "open", "Open deals", DEAL, { calcs: SUMS, filters: [OPEN], sort: by("close") }),
  view(
    "deals",
    "nostep",
    "No next step",
    ["name", "step", "last", "days", "stage", "value", "owner"],
    {
      calcs: SUMS,
      filters: [OPEN, where("step", "empty"), where("pausedUntil", "empty")],
      sort: by("days", "down"),
    },
  ),
  view("deals", "quiet", "Gone quiet", ["name", "last", "step", "stage", "value", "owner"], {
    calcs: SUMS,
    filters: [OPEN, where("last", "before", -14), where("pausedUntil", "empty")],
    sort: by("last"),
  }),
  view("deals", "renewals", "Renewals", DEAL, {
    calcs: SUMS,
    filters: [OPEN, where("type", "is", ["Renewal"])],
    sort: by("close"),
  }),
  view("deals", "won", "Won", ["name", "value", "closed", "company", "owner", "type"], {
    calcs: SUMS,
    filters: [where("stage", "is", ["won"])],
    sort: by("closed", "down"),
  }),
  view(
    "deals",
    "lost",
    "Lost",
    ["name", "lostReason", "lostIn", "value", "closed", "tryAgain", "owner"],
    {
      calcs: SUMS,
      filters: [where("stage", "is", ["lost"])],
      sort: by("closed", "down"),
    },
  ),
].map((entry, order) => ({ ...entry, order }));

/** A list starts with a table and a board of its own stages. */
export function listViews(id: string, of: Kind, fields: string[] = []): View[] {
  const page = `list-${id}`;
  const own = fields.map((entry) => `list.${entry}`);
  const after =
    of === "deal" ? ["value", "owner"] : of === "person" ? ["company", "last"] : ["status", "last"];
  const columns = ["name", "list.stage", ...own, "list.added", ...after];
  return [
    view(page, "table", "Table", columns),
    view(page, "board", "Board", columns, { layout: "board", order: 1 }),
  ];
}
const EARLY: Record<string, string[]> = {
  companies: ["name", "status", "owner", "domain", "place", "by", "created"],
  contacts: ["name", "title", "company", "status", "email", "phone", "owner", "by"],
};
/**
 * Before the first email or meeting there is no last contact, so a table of them would be half
 * empty. Until then the views show what an import brings.
 */
const early = (data: Data, view: View): View => {
  const columns = EARLY[view.page];
  if (!columns || Object.keys(data.emails).length + Object.keys(data.meetings).length > 0)
    return view;
  return {
    ...view,
    columns: columns.map((field) => ({ field })),
    sort: view.sort.some((one) => one.field === "last") ? by("name") : view.sort,
  };
};

export const viewsOf = (data: Data, page: PageId): View[] => {
  const saved = Object.values(data.views).filter((entry) => entry.page === page);
  const list = page.startsWith("list-") ? data.lists[page.slice(5)] : undefined;
  const ready = list
    ? listViews(
        list.id,
        list.of,
        list.fields.map((entry) => entry.id),
      )
    : READY_VIEWS.filter((entry) => entry.page === page);
  // A ready-made view that was changed or saved again is stored under the same id.
  const { gone = [], viewOrder } = data.config.all;
  // One that came later stands after those that were put in order.
  const order = viewOrder?.[page] ?? [];
  const rank = (view: View) => (order.includes(view.id) ? order.indexOf(view.id) : order.length);
  return [
    ...ready
      .filter((entry) => !gone.includes(entry.id))
      .map((entry) => saved.find((one) => one.id === entry.id) ?? early(data, entry)),
    ...saved.filter((entry) => !ready.some((one) => one.id === entry.id)),
  ].sort((a, b) => rank(a) - rank(b) || a.order - b.order);
};

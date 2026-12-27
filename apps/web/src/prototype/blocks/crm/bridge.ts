// PROTOTYPE ONLY. How the rest of Snowblocks sees the CRM: its records in the shape every block
// shares, its pages with their counts, and one line for Home. data.ts reads all of it from here,
// so nothing about a contact, company or deal is written down twice.
import type { RecordItem, Section } from "../../data";
import { agoLabel, dayAndTime, dayLabel } from "./dates";
import { around, nextStep, openDeals, statusOf } from "./derive";
import { companiesOf, emailsOf, phonesOf } from "./many";
import { crmOf, recordIn, recordsOf, stageOf, type Data, type Rec } from "./model";
import { euro, ours, price, showCurrency } from "./schema";

const PAGE = { company: "companies", person: "contacts", deal: "deals" } as const;
const TYPE = { company: "company", person: "contact", deal: "deal" } as const;
const MEMBERS: Record<string, string> = {
  mara: "Mara Voss",
  jonas: "Jonas Reiter",
  priya: "Priya Nair",
  teo: "Teo Almeida",
};

const seen = new WeakMap<Rec, { data: Data; item: RecordItem }>();

function itemOf(ws: string, data: Data, rec: Rec): RecordItem {
  const cached = seen.get(rec);
  if (cached?.data === data) return cached.item;
  const { values } = rec;
  const near = around(data, rec.ref);
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  const company = recordIn(data, text(values.company));
  const status = data.config.all.statuses.find((entry) => entry.id === statusOf(data, rec))?.name;
  const stage = stageOf(data, values.stage)?.name ?? "";
  const step = nextStep(data, rec.ref);
  const owner = text(values.owner);
  const fields: [string, string | undefined][] =
    rec.kind === "company"
      ? [
          ["Status", status],
          ["Owner", MEMBERS[owner]],
          ["Website", text(values.domain)],
          ["Employees", values.employees ? String(values.employees) : undefined],
          [
            "Open deals",
            openDeals(data, rec.ref).length
              ? euro(
                  openDeals(data, rec.ref).reduce((sum, deal) => sum + ours(deal.values.value), 0),
                )
              : undefined,
          ],
          ["Last contact", near.last && agoLabel(near.last)],
          ["Next contact", near.next && dayAndTime(near.next)],
        ]
      : rec.kind === "person"
        ? [
            ["Email", emailsOf(rec).join(", ")],
            ["Phone", phonesOf(rec).join(", ")],
            [
              "Company",
              companiesOf(rec)
                .flatMap((ref) => recordIn(data, ref)?.name ?? [])
                .join(", "),
            ],
            ["Status", status],
            ["Owner", MEMBERS[owner]],
            ["Last contact", near.last && agoLabel(near.last)],
          ]
        : [
            ["Stage", stage],
            ["Value", price(values.value)],
            [
              "Next step",
              step
                ? [step.title, step.due && dayLabel(step.due)].filter(Boolean).join(", ")
                : undefined,
            ],
            ["Expected close", text(values.close) && dayLabel(text(values.close))],
            ["Owner", MEMBERS[owner]],
          ];
  const item: RecordItem = {
    ref: rec.ref,
    ws,
    block: "crm",
    section: PAGE[rec.kind],
    type: TYPE[rec.kind],
    title: rec.name,
    subtitle:
      rec.kind === "company"
        ? [text(values.industry), text(values.place).split(",")[0]].filter(Boolean).join(", ")
        : rec.kind === "person"
          ? [text(values.title), company?.name].filter(Boolean).join(", ")
          : `${stage}, ${price(values.value)}`,
    fields: fields.filter((field): field is [string, string] => !!field[1]),
    links: [
      ...(company ? [company.ref] : []),
      ...near.contacts.map((contact) => contact.ref),
      ...near.deals.map((deal) => deal.ref),
      ...(rec.links ?? []),
    ],
    updated: agoLabel(near.history[0]?.at ?? rec.created),
    ...(status || stage ? { status: rec.kind === "deal" ? stage : (status ?? "") } : {}),
    ...(owner ? { owner } : {}),
  };
  seen.set(rec, { data, item });
  return item;
}

const isOurs = (ref: string) => /^(company|person|deal):/.test(ref);

/** One record, or undefined when it is not a record of the CRM or is not there. */
export function crmRecord(ws: string, ref: string): RecordItem | undefined {
  if (!isOurs(ref)) return undefined;
  const data = crmOf(ws);
  const rec = recordIn(data, ref);
  return rec && !rec.deleted ? itemOf(ws, data, rec) : undefined;
}

/** Every record of a workspace's CRM that is not in the trash. */
export function crmRecords(ws: string): RecordItem[] {
  const data = crmOf(ws);
  return (["company", "person", "deal"] as const).flatMap((kind) =>
    recordsOf(data, kind).map((rec) => itemOf(ws, data, rec)),
  );
}

const open = (data: Data) =>
  recordsOf(data, "deal").filter((deal) => !stageOf(data, deal.values.stage)?.end);

/** The CRM's pages. An empty CRM has no counts, because a column of zeros says nothing. */
export function crmSections(ws: string): Section[] {
  const data = crmOf(ws);
  showCurrency(data.config.all);
  const page = (id: string, name: string, count: number): Section =>
    count > 0 ? { id, name, count } : { id, name };
  return [
    page("companies", "Companies", recordsOf(data, "company").length),
    page("contacts", "Contacts", recordsOf(data, "person").length),
    page("deals", "Deals", open(data).length),
    page(
      "tasks",
      "Tasks",
      Object.values(data.tasks).filter((task) => !task.done && task.owner === "mara").length,
    ),
    page("notes", "Notes", Object.keys(data.notes).length),
    { id: "results", name: "Results" },
    ...Object.values(data.lists)
      .sort((a, b) => a.order - b.order)
      .map((list) => ({
        ...page(`list-${list.id}`, list.name, list.entries.length),
        under: "Lists",
      })),
  ];
}

/** "19 open, €142,000", for the card on Home. */
export function openDealsLine(ws: string): string {
  const deals = open(crmOf(ws));
  const sum = deals.reduce((all, deal) => all + ours(deal.values.value), 0);
  return deals.length > 0 ? `${String(deals.length)} open, ${euro(sum)}` : "None open";
}

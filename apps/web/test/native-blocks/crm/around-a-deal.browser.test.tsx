import { useState } from "react";
import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { kinds } from "@/features/native-blocks/crm/kinds";
import { RecordPage } from "@/features/native-blocks/crm/record-page";
import type { RecordKind } from "@/lib/place";
import { createRecords } from "@/sync/records/records";
import type { Change, EditField, Field, Query, RecordData } from "@/sync/records/types";
import "@/styles/globals.css";
import { jobTitle } from "../../records/job-title";
import { InCrm, type Opened } from "./in-crm";

const about = (field: string, name: string, more: Partial<Field> = {}) => ({
  ...{ field, name, needed: false, made: false, operators: [] },
  ...more,
});
const option = (id: string, name: string, more: object = {}) => ({
  ...{ id, name, colour: "blue" as const },
  ...more,
});
const line = { type: "text", longest: 200, lines: false } as const;
const role = {
  ...{ ...about("contacts.role", "Role"), type: "choice", called: "role" },
  ...{ add: "Add a role", reads: "{record}, {part}" },
  options: [
    option("decides", "Decides"),
    option("signs", "Signs"),
    option("old", "Blocks it", { removed: true }),
  ],
} as unknown as typeof jobTitle;
const fields: Record<string, Field[]> = {
  deal: [
    { ...about("name", "Name"), ...line },
    {
      ...{ ...about("stage", "Stage"), type: "choice", operators: ["is", "is_not"] },
      options: [
        option("new", "New", { numbers: { chance: 10 } }),
        option("won", "Won", { means: "won" }),
        option("lost", "Lost", { means: "lost" }),
      ],
    },
    { ...about("value", "Value"), type: "money", currencies: ["EUR", "GBP"] },
    { ...about("expected_close", "Expected close"), type: "date" },
    { ...about("company", "Company"), type: "link", kind: "company" },
    { ...about("contacts", "Contacts"), type: "link", kind: "contact", most: 50, parts: [role] },
    { ...about("lost_because", "Lost because"), type: "choice", options: [option("p", "Price")] },
    {
      ...{ ...about("lost_in", "Lost in", { made: true }), type: "choice" },
      options: [option("new", "New")],
    },
    { ...about("paused_until", "Paused until"), type: "date" },
    { ...about("closed", "Closed"), type: "date" },
  ],
  company: [
    { ...about("name", "Name"), ...line },
    { ...about("domains", "Domains"), type: "domain", most: 20 },
    { ...about("main_domain", "Main domain"), type: "main", of: "domains" },
    { ...about("description", "Description"), ...line, lines: true },
  ],
  contact: [
    { ...about("first_name", "First name"), ...line },
    {
      ...{ ...about("companies", "Companies"), type: "link", kind: "company", most: 20 },
      parts: [jobTitle],
    },
    { ...about("main_company", "Main company"), type: "main", of: "companies" },
    { ...about("emails", "Email addresses"), type: "email", most: 20 },
    { ...about("main_email", "Main email address"), type: "main", of: "emails" },
  ],
};
type Told = RecordData & Record<string, unknown>;
const at = (id: string, job_title?: string) => ({
  companies: [{ id, ...(job_title && { job_title }) }],
  main_company: id,
});
const others: Told[] = [
  { kind: "company", id: "holm", version: 1, name: "Holm" },
  { kind: "company", id: "berg", version: 1, name: "Berg" },
  { kind: "contact", id: "ada", version: 1, name: "Ada Lind", ...at("holm", "Buyer") },
  { kind: "contact", id: "bo", version: 1, name: "Bo Vik", ...at("berg", "Head of IT") },
];
const euros = (once: string) => ({ currency: "EUR", once });
const deal = (id: string, stage: string, more: object = {}): Told => ({
  ...{ kind: "deal", id, version: 1, name: `Holm, ${id}`, stage, company: { id: "holm" } },
  ...{ days_in_stage: { since: new Date(Date.now() - 6 * 864e5).toISOString() }, ...more },
});

function fits(one: Told, { field, is, value }: NonNullable<Query["where"]>[number]) {
  const has = [one[field] ?? []].flat().map((v) => (v as { id?: string }).id ?? v);
  return [value].flat().some((v) => has.includes(v as string)) === (is === "is");
}
/** The page of one record, and a server that saves what it is sent. */
async function open(
  kind: RecordKind,
  id: string,
  deals: Told[],
  {
    canEdit = true,
    width = 1100,
    history = [] as object[],
    older = 0,
  }: { canEdit?: boolean; width?: number; history?: object[]; older?: number } = {},
) {
  let revision = 1;
  const point = () => ({ revision, mark: `at-${String(revision)}` });
  const nobody = { linked: others, people: [] };
  const nothing = () => Promise.resolve(undefined);
  const sent: EditField[] = [];
  const records = createRecords(
    kinds,
    {
      ...{
        ids: nothing,
        hits: nothing,
        erase: nothing,
        run: nothing,
        keepRun: nothing,
        large: nothing,
        job: nothing,
        stopJob: nothing,
        trashedFields: nothing,
        countedFields: nothing,
        option: nothing,
        field: nothing,
        mentions: nothing,
        stays: nothing,
        subjects: nothing,
        move: nothing,
        undo: nothing,
      },
      ...{
        board: nothing,
        put: nothing,
        column: nothing,
        add: nothing,
        similar: nothing,
        change: nothing,
      },
      list(query) {
        const all = [...deals, ...others].filter((one) => one.kind === query.kind);
        const found = all.filter((one) => (query.where ?? []).every((asked) => fits(one, asked)));
        const worth = (one: Told) => Number((one["value"] as { once?: string })?.once ?? 0);
        const total = String(found.reduce((sum, one) => sum + worth(one), 0));
        return Promise.resolve({
          ...{ ...point(), ...nobody, depends_on: [query.kind], next: null },
          ...{ count: found.length, records: found },
          sums: { currency: "EUR", total, expected: "0", without_rate: 0 },
        });
      },
      read: (ids) =>
        Promise.resolve({
          ...{ ...point(), ...nobody },
          records: [...deals, ...others].filter((one) => ids.includes(one.id)),
        }),
      history: () =>
        Promise.resolve({
          ...{ entries: history as Change[], linked: [...others, ...deals], people: [] },
          ...{ ...point(), older, next: older ? "more" : null },
        }),
      fields: (kind) => Promise.resolve(fields[kind]),
      save(_, __, id, edit) {
        sent.push(...edit);
        const apply = (one: Told): Told => {
          const contacts = [...((one["contacts"] ?? []) as { id: string }[])];
          for (const { saw, want } of edit) {
            const [from, to] = [saw, want] as ({ id: string } | null)[];
            const place = contacts.findIndex((has) => has.id === from?.id);
            contacts.splice(
              place < 0 ? contacts.length : place,
              place < 0 ? 0 : 1,
              ...(to ? [to] : []),
            );
          }
          return { ...one, contacts, version: one.version + 1 };
        };
        deals = deals.map((one) => (one.id === id ? apply(one) : one));
        revision++;
        const { version } = deals.find((one) => one.id === id)!;
        return Promise.resolve({ ...point(), version });
      },
    },
    { restored: () => {}, unsaved: () => {} },
  );
  records.show([id]);
  const opened: Opened[] = [];
  function Page() {
    const [part, setPart] = useState<string>();
    return (
      <div className="flex h-180" style={{ width }}>
        <RecordPage
          {...{ kind, id, part, setPart, isCovered: false, showRun: () => {} }}
          {...{ under: "page", leave: () => {}, toAll: () => {} }}
        />
      </div>
    );
  }
  await page.viewport(1200, 800);
  await render(
    <InCrm {...{ records, canEdit, opened }} place="crm-deals">
      <Page />
    </InCrm>,
  );
  return {
    ...{ sent, opened },
    /** Somebody else changes the deals. */
    other(next: Told[]) {
      deals = next;
      revision++;
      const changed = next.map((one) => ({ kind: "deal", id: one.id }));
      records.hear(records.point(), { ...point(), known: true, changed, many: [] });
    },
  };
}
const tab = (name: string) => page.getByRole("tab", { name: new RegExp(`^${name}`) });
const lines = (label: string) =>
  [...document.querySelectorAll(`ul[aria-label="${label}"] li`)].map((one) =>
    // The mark of a contact is a letter, and says nothing more.
    (one as HTMLElement).innerText.split("\n").filter((text) => text.length > 1),
  );
const figure = (name: string) =>
  page
    .getByRole("tabpanel")
    .getByText(name, { exact: true })
    .element()
    .parentElement!.innerText.replace("\u00a0", "")
    .trim();

it("says what the open deals of a company are worth, also after somebody changed one", async () => {
  const deals = [
    deal("first", "new", { value: euros("900") }),
    deal("second", "new"),
    deal("old", "won", { value: euros("3600") }),
  ];
  const p = await open("company", "holm", deals);
  await expect.element(tab("Overview")).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => figure("Open deals")).toBe("Open deals\n€900\n2 deals");
  await expect
    .poll(() => lines("Deals"))
    .toEqual([
      ["Holm, first", "New", "€900"],
      ["Holm, second", "New", "€0"],
    ]);
  await page.getByRole("button", { name: /^Open deals/ }).click();
  await expect.element(tab("Deals")).toHaveTextContent("Deals3");
  await expect.element(page.getByText("2 open, €900")).toBeVisible();
  // Those that are over come after the open ones.
  await expect.poll(() => lines("Closed deals")).toEqual([["Holm, old", "Won", "€3,600"]]);
  p.other(deals.map((one) => ({ ...one, stage: "won", version: 2 })));
  await expect.element(page.getByText("None open")).toBeVisible();
  await tab("Overview").click();
  await expect.poll(() => figure("Open deals")).toBe("Open deals\nNone\n€4,500 won before");
});

it("has no part for deals or contacts where there are none", async () => {
  await open("company", "berg", []);
  await expect.poll(() => figure("Open deals")).toBe("Open deals\nNone");
  expect(page.getByRole("region", { name: "Deals" }).query()).toBeNull();
  await tab("Deals").click();
  await expect.element(page.getByText("No deals yet")).toBeVisible();
});

it("says in a narrow page what a deal is worth, and when it closes or how it ended", async () => {
  const months = { currency: "EUR", monthly: "640", months: 12, once: "1500" };
  await open("deal", "a", [deal("a", "new", { value: months, expected_close: "2020-01-15" })], {
    width: 500,
  });
  await expect.poll(() => figure("Value")).toBe("Value\n€9,180\n€640 a month and €1,500 once");
  expect(figure("Expected close")).toBe("Expected close\n15 Jan 2020\nNew for 6 days");
});
it("says when a deal was lost and why", async () => {
  const lost = { closed: "2020-01-15", lost_because: "p" };
  await open("deal", "a", [deal("a", "lost", lost)], { width: 500 });
  await expect.poll(() => figure("Value")).toBe("Value\nNot set");
  expect(figure("Lost")).toBe("Lost\n15 Jan 2020\nPrice");
});

it("shows what everybody does in a deal, and changes it", async () => {
  const contacts = [
    { id: "ada", role: "decides" },
    { id: "bo", role: "old" },
  ];
  const p = await open("deal", "a", [deal("a", "new", { contacts })]);
  await tab("Contacts").click();
  // Another company than that of the deal has its name there, and a removed role is still read.
  await expect
    .poll(() => lines("Contacts"))
    .toEqual([
      ["Ada Lind", "Buyer", "Decides"],
      ["Bo Vik", "Head of IT at Berg", "Blocks it"],
    ]);
  await page.getByRole("button", { name: /^What Ada Lind does/ }).click();
  await expect.element(page.getByRole("option", { name: "No role" })).toBeVisible();
  expect(page.getByRole("option", { name: "Blocks it" }).query()).toBeNull();
  await page.getByRole("option", { name: "Signs" }).click();
  await expect.poll(() => lines("Contacts")[0]).toEqual(["Ada Lind", "Buyer", "Signs"]);
  await page.getByRole("button", { name: /^What Ada Lind does/ }).click();
  // Whoever chooses what is there already takes nothing away.
  await page.getByRole("option", { name: "Signs" }).click();
  await expect.element(page.getByRole("option", { name: "Signs" })).not.toBeInTheDocument();
  expect(lines("Contacts")[0]).toEqual(["Ada Lind", "Buyer", "Signs"]);
  await page.getByRole("button", { name: /What Ada Lind does/ }).click();
  await page.getByRole("option", { name: "No role" }).click();
  await expect.poll(() => lines("Contacts")[0]).toEqual(["Ada Lind", "Buyer", "Add a role"]);
  await expect.poll(() => p.sent.length).toBe(2);
  await page.getByRole("link", { name: /Ada Lind Buyer/ }).click();
  expect(p.opened).toEqual([{ place: "record-contact-ada" }]);
});

it("takes a contact out of a deal, but not the last one of a deal without a company", async () => {
  const contacts = [{ id: "ada" }, { id: "bo" }];
  const p = await open("deal", "a", [deal("a", "new", { company: null, contacts })]);
  await tab("Contacts").click();
  await page.getByRole("button", { name: "Remove Ada Lind from the deal" }).click();
  await expect.element(page.getByText("Ada Lind removed from the deal")).toBeVisible();
  // Whoever goes on with the keys is at the line that took its place.
  await expect.element(page.getByRole("link", { name: /^Bo Vik/ }).first()).toHaveFocus();
  expect(p.sent).toHaveLength(1);
  await page.getByRole("button", { name: "Remove Bo Vik from the deal" }).click();
  await expect.element(page.getByText("Choose a company or a contact.")).toBeVisible();
  expect(p.sent).toHaveLength(1);
  expect(lines("Contacts")).toHaveLength(1);
});

it("offers a Viewer nothing to change", async () => {
  const contacts = [{ id: "ada", role: "decides" }, { id: "bo" }];
  await open("deal", "a", [deal("a", "new", { contacts })], { canEdit: false });
  await tab("Contacts").click();
  await expect
    .poll(() => lines("Contacts"))
    .toEqual([
      ["Ada Lind", "Buyer", "Decides"],
      ["Bo Vik", "Head of IT at Berg"],
    ]);
  expect(page.getByRole("tabpanel").getByRole("button").elements()).toEqual([]);
});

it("tells at a company what happened to its deals, with the day and the reason of a loss", async () => {
  const change = (at: number, all: [string, unknown, unknown][], more: object = {}) => ({
    ...{ id: String(at), revision: 100 - at, entry: "change", kind: "deal", record_id: "a" },
    ...{ at: new Date(Date.now() - at * 864e5).toISOString(), in_force: true, count: 1 },
    ...{ person: { name: "Nora Berg", username: "nora" }, what: "edited", version: 1 },
    ...{ fields: all.map(([field, before, after]) => ({ field, before, after })), ...more },
  });
  const loss: [string, unknown, unknown][] = [
    ["stage", "new", "lost"],
    ["closed", null, "2026-01-03"],
    ["lost_because", null, "p"],
    ["lost_in", null, "new"],
  ];
  const back = loss.map(([field, before, after]) => [field, after, before]) as typeof loss;
  const history = [
    change(1, back),
    change(2, loss),
    change(3, [["paused_until", null, "2026-01-24"]]),
    change(4, [["paused_until", "2026-01-24", null]]),
    change(5, [["value", null, euros("18000")]]),
    change(6, [["closed", "2026-01-03", "2026-01-04"]]),
    change(7, [["contacts", { id: "ada" }, { id: "ada", role: "signs" }]]),
  ];
  await open("company", "holm", [deal("a", "new")], { history, older: 475 });
  const said = () =>
    [...document.querySelectorAll('[aria-label="Activity"] p')].map((one) => one.textContent);
  const all = [
    "Nora Berg moved Holm, a from Lost to New",
    "Nora Berg moved Holm, a from New to Lost, closed 3 Jan 2026, reason Price",
    "Nora Berg paused Holm, a until 24 Jan 2026",
    "Nora Berg ended the pause of Holm, a, which was until 24 Jan 2026",
    "Nora Berg set the value of Holm, a to €18,000",
    "Nora Berg changed the closing day of Holm, a from 3 Jan 2026 to 4 Jan 2026",
    "Nora Berg set the role of Holm, a for Ada Lind to Signs",
  ];
  // The overview has the last six, and the tab all of them.
  await expect.poll(said).toEqual(all.slice(0, 6));
  await page.getByRole("button", { name: "All activity" }).click();
  await expect.poll(said).toEqual(all);
  await expect.element(page.getByRole("button", { name: "Show older, 475 more" })).toBeVisible();
});

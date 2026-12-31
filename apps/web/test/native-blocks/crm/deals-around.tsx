import { StrictMode, useState } from "react";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { CrmPage } from "@/features/native-blocks/crm/crm-page";
import { kinds } from "@/features/native-blocks/crm/kinds";
import type { TableLayout } from "@/features/records/table/layout";
import { createViews } from "@/features/records/table/views";
import {
  activeTab,
  lastOf,
  move,
  newTab,
  updateTab,
  visit,
  type Tabs,
} from "@/features/tabs/model";
import type { Navigation } from "@/features/tabs/use-navigation";
import { today } from "@/lib/days";
import type { Place } from "@/lib/place";
import { createRecords } from "@/sync/records/records";
import type {
  Added,
  Adding,
  Field,
  Putting,
  PutProblem,
  Query,
  RecordData,
} from "@/sync/records/types";
import "@/styles/globals.css";
import { taskFields } from "../../records/tasks";
import { contactFields, role } from "./contact-fields";
import { InCrm } from "./in-crm";

const about = (field: string, name: string, more: Partial<Field> = {}) => ({
  ...{ field, name, needed: false, made: false, operators: [] },
  ...more,
});
const option = (id: string, name: string, more: object = {}) => ({
  ...{ id, name, colour: "blue" as const },
  ...more,
});
export const fields: Field[] = [
  {
    ...{ ...about("name", "Name"), type: "text", longest: 200, lines: false, needed: true },
    operators: ["contains"],
  },
  {
    ...{ ...about("stage", "Stage"), type: "choice", needed: true, operators: ["is", "is_not"] },
    options: [
      option("new", "New", { numbers: { most_days: 7, chance: 10 } }),
      option("talks", "Talks", { numbers: { chance: 50 } }),
      option("won", "Signed", { means: "won" }),
      option("lost", "Lost", { means: "lost" }),
    ],
  },
  { ...about("value", "Value"), type: "money", currencies: ["EUR", "GBP"] },
  { ...about("expected_close", "Expected close"), type: "date" },
  { ...about("owner", "Owner"), type: "person" },
  { ...about("company", "Company"), type: "link", kind: "company", adds: "name" },
  {
    ...{ ...about("contacts", "Contacts"), type: "link", kind: "contact", most: 50, adds: "name" },
    parts: [role],
  },
  {
    ...{ ...about("type", "Type"), type: "choice", operators: ["is", "is_not"] },
    options: [option("fresh", "New business"), option("again", "Extension", { means: "renewal" })],
  },
  { ...about("days_in_stage", "Days in stage", { made: true }), type: "days" },
  { ...about("lost_because", "Lost because"), type: "choice", options: [option("price", "Price")] },
  {
    ...{ ...about("lost_in", "Lost in", { made: true }), type: "choice" },
    options: [option("new", "New")],
  },
  { ...about("try_again_on", "Try again on"), type: "date" },
  { ...about("closed", "Closed"), type: "date" },
  { ...about("paused_until", "Paused until"), type: "date" },
  { ...about("lost_before", "Lost before", { made: true }), type: "date" },
  {
    ...{ ...about("lost_before_because", "Lost before because", { made: true }), type: "choice" },
    options: [option("price", "Price")],
  },
];
export const companyFields: Field[] = [
  fields[0]!,
  { ...about("description", "Description"), type: "text", longest: 2000, lines: true },
  { ...about("domains", "Domains"), type: "domain", most: 20 },
  { ...about("main_domain", "Main domain"), type: "main", of: "domains" },
  { ...about("location", "Location"), type: "text", longest: 200, lines: false },
];
/** A deal as the server tells it. */
export type Told = RecordData & { stage: string };
export const ago = (days: number) => new Date(Date.now() - days * 24 * 3600_000).toISOString();
export const id = (at: number) => `${String(at).padStart(8, "0")}-0000-4000-8000-000000000000`;
const pounds = { currency: "GBP", once: "1200", monthly: "450", months: 12 };
/** Two open deals, one that is won and one that is lost. */
export const all: Told[] = [
  {
    ...{ name: "Holm, pilot", stage: "new", type: "fresh", expected_close: "2020-01-15" },
    ...{ value: pounds, days_in_stage: { since: ago(9) } },
  },
  {
    ...{ name: "Lind, second year", stage: "new", type: "again", expected_close: "2090-03-01" },
    ...{ value: { currency: "EUR", once: "900" }, days_in_stage: { since: ago(2) } },
  },
  {
    ...{ name: "Berg, starter", stage: "won", type: "fresh", closed: "2026-01-02" },
    ...{ value: { currency: "EUR", once: "100" }, days_in_stage: { since: ago(400) } },
  },
  {
    ...{ name: "Vik, drivers", stage: "lost", type: "fresh", closed: "2026-01-03" },
    ...{ lost_because: "price", lost_in: "new", expected_close: "2020-01-15" },
  },
].map((deal, at) => ({ ...deal, kind: "deal", id: id(at), version: 1 }));

/** Whether a deal fits, by the few ways in which these tests ask. */
function fits(deal: object, { field, is, value }: NonNullable<Query["where"]>[number]) {
  const said = (deal as Record<string, { id: string } | string | undefined>)[field];
  const has = typeof said === "object" ? said.id : String(said);
  if (is === "contains") return has.toLowerCase().includes(String(value).toLowerCase());
  return [value].flat().includes(has) === (is === "is");
}

const sumsOf = (deals: Told[], chance = 0) => {
  const worth = (deal: Told) => Number((deal["value"] as { once?: string } | undefined)?.once ?? 0);
  const total = deals.reduce((sum, deal) => sum + worth(deal), 0);
  const expected = String((total * chance) / 100);
  return { currency: "EUR", total: String(total), expected, without_rate: 0 };
};
/** The page of the deals in one tab, which goes its way as in the app. */
export async function open({
  place = "crm-deals" as Place,
  canEdit = true,
  deals = all,
  linked = [] as RecordData[],
  members = [] as object[],
  /** What the server says to a save that adds something, if it does not add it. */
  refuses = (() => undefined) as (all: Adding[]) => Added | "silent" | undefined,
} = {}) {
  const nobody = { linked, people: [] };
  const nothing = () => Promise.resolve(undefined);
  let revision = 1;
  const now = () => ({ revision, mark: `at ${String(revision)}` });
  /** The cards of a board: by their order in here, and what ended by its day. */
  const cardsOf = (asked: Query, stage: string) =>
    deals.filter(
      (deal) =>
        deal.stage === stage &&
        (asked.where ?? []).every(
          (one) => (one.field === "stage" && one.is === "is_not") || fits(deal, one),
        ) &&
        deal.name.toLowerCase().includes((asked.search ?? "").toLowerCase()),
    );
  const boards: Query[] = [];
  let isOffline = false;
  /** Every save of cards that arrived. */
  const puts: Putting[][] = [];
  /** Every save of new records that arrived. */
  const adds: { operation: string; all: Adding[] }[] = [];
  const back = new Map<string, Told[]>();
  /** Who put a deal where it is, if it was somebody else. */
  const authors = new Map<string, string>();
  function put(all: Putting[], worth = false) {
    puts.push(all);
    const problems = all.flatMap(({ id, edit }, at): PutProblem[] => {
      const { stage = "" } = deals.find((one) => one.id === id) ?? {};
      const [{ saw, want } = {}] = edit;
      const about = { at, id, kind: "deal", field: "stage" };
      if (stage === saw || stage === want) return [];
      const name = authors.get(id) ?? "Nora Berg";
      const changed = { at: "", person: { name, username: name } };
      return [{ ...about, reason: "changed", saved: stage, changed }];
    });
    if (problems.length) return { problem: "changed" as const, problems };
    const before = deals;
    const records = all.map(({ id, edit, place }) => {
      const now = deals.find((one) => one.id === id)!;
      const column = deals.filter(({ stage }) => stage === now.stage);
      const [above, below] = [-1, 1].map((by) => column[column.indexOf(now) + by]?.id);
      const stage = edit[0]!.want as string;
      const isOther = stage !== now.stage;
      const isEnd = stage === "won" || stage === "lost";
      const closed = isEnd ? ago(0).slice(0, 10) : null;
      const moved = isOther && { closed, days_in_stage: { since: ago(0) }, paused_until: null };
      const said = Object.fromEntries(edit.map(({ field, want }) => [field, want]));
      const isSame = !isOther && edit.length < 2;
      const next = isSame ? now : { ...now, ...moved, ...said, stage, version: now.version + 1 };
      const rest = deals.filter((one) => one !== now);
      const beside = place && ("below" in place ? place.below : place.above);
      const at = rest.findIndex((one) => one.id === beside);
      deals = rest.toSpliced(at < 0 ? 0 : "below" in place! ? at + 1 : at, 0, next);
      const stood = above ? { below: above } : below ? { above: below } : undefined;
      return { id, version: next.version, ...(stood && { stood }) };
    });
    revision++;
    back.set(now().mark, before);
    const sums = sumsOf(deals.filter(({ id }) => all.some((one) => one.id === id)));
    return { ...now(), records, ...(worth && { sums }) };
  }
  /** The last list with an order of its own, which is that of the table. */
  let query: Query | undefined;
  const records = createRecords(
    kinds,
    {
      ...{
        ids: nothing,
        hits: nothing,
        change: nothing,
        erase: nothing,
        run: nothing,
        keepRun: nothing,
        option: nothing,
        mentions: nothing,
        stays: nothing,
      },
      move: nothing,
      save(_, __, id, edit) {
        const said = Object.fromEntries(edit.map(({ field, want }) => [field, want]));
        const version = deals.find((one) => one.id === id)!.version + 1;
        back.set(`at ${String(++revision)}`, deals);
        deals = deals.map((one) => (one.id === id ? { ...one, ...said, version } : one));
        return Promise.resolve({ ...now(), version });
      },
      similar: () => Promise.resolve({ similar: [], links_to: null }),
      add(operation, all) {
        adds.push({ operation, all });
        const no = refuses(all);
        if (no) return Promise.resolve(no === "silent" ? undefined : no);
        const made = all.map(({ kind, id, add }) => ({ version: 1, name: "", ...add, kind, id }));
        const wins = all.filter(({ add }) => add["stage"] === "won");
        const follows = wins.flatMap(({ add }) => {
          const { id } = (add["company"] ?? {}) as { id?: string };
          return id ? [{ kind: "company", id, fields: ["status"] }] : [];
        });
        const told = made.filter(({ kind }) => kind !== "task");
        deals = [...told.map((one) => ({ stage: "new", ...one }) as Told), ...deals];
        revision++;
        return Promise.resolve({ also: [], follows, ...now() });
      },
      put: (_, all, worth) => (isOffline ? nothing() : Promise.resolve(put(all, worth))),
      undo(undo, id) {
        const before = back.get(id)!;
        deals = before.map((one) => ({ ...one, version: one.version + 5 }));
        revision++;
        const count = { changes: 1, records: 1, left: 0, stayed: [], stayed_count: 0 };
        return Promise.resolve({ undo, ...now(), ...nobody, ...count });
      },
      board(asked) {
        boards.push(asked);
        if (isOffline) return nothing();
        const stages = ["new", "talks", "won", "lost"].map((stage) => {
          const cards = cardsOf(asked, stage);
          const isEnd = stage === "won" || stage === "lost";
          return {
            ...{ stage, count: cards.length, ids: cards.slice(0, 20).map((deal) => deal.id) },
            ...{ sums: sumsOf(cards, 10), next: cards.length > 20 ? "20" : null },
            ...(isEnd && {
              ended: {
                all: cards.length + 3,
                month: { count: cards.length, sums: sumsOf(cards) },
              },
            }),
          };
        });
        const ids = stages.flatMap((one) => one.ids);
        const found = deals.filter((deal) => ids.includes(deal.id));
        return Promise.resolve({
          ...{ ...now(), ...nobody, worth: {}, depends_on: ["deal"] },
          ...{ stages, records: found, lost_because: [] },
          // What was won this month goes by the day.
          for_day: today(),
        });
      },
      column(asked, stage, cursor) {
        if (isOffline) return nothing();
        const [cards, from] = [cardsOf(asked, stage), Number(cursor)];
        return Promise.resolve({
          ...{ ...now(), depends_on: ["deal"] },
          next: cards.length > from + 1000 ? String(from + 1000) : null,
          ids: cards.slice(from, from + 1000).map((deal) => deal.id),
        });
      },
      list(asked) {
        if (asked.sort) query = asked;
        const search = (asked.search ?? "").toLowerCase();
        const others = linked.filter(
          (one) =>
            one.kind === asked.kind &&
            (asked.search !== undefined || !!asked.any) &&
            one.name.toLowerCase().includes(search) &&
            (!asked.any || asked.any.some((any) => fits(one, any))),
        );
        const found = [...others, ...deals].filter(
          (deal) =>
            others.includes(deal) ||
            (asked.kind === "deal" &&
              (asked.where ?? []).every((one) => fits(deal, one)) &&
              (!asked.any || asked.any.some((one) => fits(deal, one)))),
        );
        return Promise.resolve({
          ...{ ...now(), ...nobody, depends_on: ["deal"], next: null },
          ...{ count: found.length, records: found, worth: { [id(0)]: "7590" } },
          sums: {
            currency: "EUR",
            total: `${String(found.length)}000.4`,
            expected: "0",
            without_rate: 0,
          },
        });
      },
      read: (ids) =>
        Promise.resolve({
          ...{ ...now(), ...nobody, worth: { [id(0)]: "7590" } },
          records: deals.filter((deal) => ids.includes(deal.id)),
        }),
      history: () => Promise.resolve({ entries: [], ...nobody }),
      fields: (kind) =>
        Promise.resolve(
          {
            ...{ deal: fields, contact: contactFields, company: companyFields, task: taskFields },
          }[kind as "deal"] ?? [],
        ),
    },
    { restored: () => {}, unsaved: () => {} },
  );
  await Promise.all(["deal", "company", "contact"].map(records.learn));
  const views = createViews();
  const start = newTab(place);
  const seen: { place?: Place; tables?: Record<string, TableLayout> } = {};
  function Page() {
    const [layout, show] = useState<Tabs>({ tabs: [start], active: start.id });
    const [tables, setTables] = useState<Record<string, TableLayout>>({});
    const [headEnd, setHeadEnd] = useState<HTMLElement | null>(null);
    const [side, setSide] = useState<HTMLElement | null>(null);
    const tab = activeTab(layout);
    Object.assign(seen, { place: tab.place, tables });
    const to = (next: Tabs) => {
      show(next);
      return activeTab(next);
    };
    const nav = {
      ...{ ...layout, tab, tables },
      arrange: (key: string, change: TableLayout) =>
        setTables((all) => ({ ...all, [key]: { ...all[key], ...change } })),
      go: (page: Place) => to(visit(layout, { place: lastOf(tab, page), isOpened: true })),
      beside: (peek: Place, over = tab.place) => to(visit(layout, { place: over, peek })),
      closePeek: () => void to(visit(layout, { place: tab.place })),
      leave: () => void to(updateTab(layout, move(tab, "back", 1))),
    } as unknown as Navigation;
    const shown = { nav, records, views, headEnd, side, covered: false, trash: () => {} };
    return (
      <InCrm {...{ records, nav, views, canEdit, members }}>
        <header ref={setHeadEnd} />
        <button onClick={() => nav.go("crm-deals")}>Deals</button>
        <div className="flex h-150 w-300">
          <div className="flex min-w-0 flex-1 flex-col">
            <CrmPage {...shown} />
          </div>
          <div ref={setSide} className="contents" />
        </div>
      </InCrm>
    );
  }
  await page.viewport(1300, 700);
  // As in the app, where React does everything twice while it is developed.
  await render(
    <StrictMode>
      <Page />
    </StrictMode>,
  );
  return {
    now: seen,
    asked: () => query,
    boards,
    puts,
    adds,
    /** Somebody else moves a card to another column. */
    async moves(name: string, id: string, stage: string) {
      authors.set(id, name);
      await this.other(
        deals.map((one) => (one.id === id ? { ...one, stage, version: one.version + 1 } : one)),
      );
    },
    offline: (is: boolean) => void (isOffline = is),
    /** Somebody else changes the deals, and the page hears of it. */
    async other(next: Told[], others = linked) {
      nobody.linked = others;
      const changed = [...next, ...deals]
        .filter((deal) => !deals.includes(deal) || !next.includes(deal))
        .map((deal) => ({ kind: "deal", id: deal.id }));
      deals = next;
      revision++;
      const news = { ...now(), known: true, changed, many: [] };
      records.hear(records.point(), news);
      await Promise.resolve();
    },
  };
}

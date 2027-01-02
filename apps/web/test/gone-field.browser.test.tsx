import { createClientWith } from "@snowblocks/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ComponentProps } from "react";
import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { CrmAround } from "@/features/native-blocks/crm/around";
import { kinds } from "@/features/native-blocks/crm/kinds";
import { RecordsPage } from "@/features/native-blocks/crm/records-page";
import type { Filter } from "@/features/records/table/condition";
import type { TableLayout } from "@/features/records/table/layout";
import { createViews, useAsked } from "@/features/records/table/views";
import type { RecordKind } from "@/lib/place";
import { createRecords } from "@/sync/records/records";
import type { Field, Query, RecordData } from "@/sync/records/types";
import "@/styles/globals.css";

const field = (name: string, label: string, more: object) =>
  ({
    ...{ field: name, name: label, needed: false, made: false, operators: [] },
    ...{ type: "text", longest: 200, lines: false },
    ...more,
  }) as Field;
const option = (id: string, name: string, means?: string) => ({
  ...{ id, name, colour: "blue" },
  ...(means && { means }),
});
const nickname = field("own.nick", "Nickname", { operators: ["contains", "empty", "filled"] });
const stages = [option("new", "New"), option("won", "Won", "won"), option("lost", "Lost", "lost")];
const fieldsOf: Record<string, Field[]> = {
  contact: [
    field("first_name", "First name", {}),
    field("last_name", "Last name", {}),
    field("status", "Status", { type: "choice", options: [option("p", "Prospect")] }),
  ],
  deal: [
    field("title", "Name", {}),
    field("stage", "Stage", { type: "choice", options: stages, operators: ["is", "is_not"] }),
    field("value", "Value", { type: "money", currencies: ["EUR"] }),
  ],
};
const sums = { currency: "EUR", total: "9000", expected: null, without_rate: 0 };

/** A page with three records, of which one is called Zed, and a server with the fields of now. */
async function open(kind: RecordKind, isBoard: boolean, filters: Filter[], hasNickname = true) {
  await page.viewport(1200, 800);
  let revision = 1;
  const all = ["Ada Holm", "Bea Lind", "Cleo Vik"].map((name, at) => ({
    ...{ kind, id: `id-${String(at)}`, version: 1, name, title: name, stage: "new", status: "p" },
    ...(at === 1 && { "own.nick": "Zed" }),
  })) as RecordData[];
  const around = () => ({ revision, mark: "one", linked: [], people: [], depends_on: [kind] });
  /** What the page asked for. Like the real server this refuses what names no field. */
  const asked: Query[] = [];
  function found<T>(query: Query, answer: (fits: RecordData[]) => T) {
    asked.push(query);
    const where = [...(query.where ?? []), ...(query.any ?? [])];
    const isOurs = where.some((one) => one.field === "own.nick");
    if (isOurs && !hasNickname) return Promise.resolve(null);
    const fits = all.filter((one) => !isOurs || "own.nick" in one);
    return Promise.resolve({ ...around(), ...answer(fits) });
  }
  const nothing = () => Promise.resolve(undefined);
  const records = createRecords(
    kinds,
    {
      ...{ similar: nothing, add: nothing, move: nothing, undo: nothing, change: nothing },
      ...{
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
      },
      ...{ stays: nothing, subjects: nothing, put: nothing, save: nothing, history: nothing },
      list: (query) =>
        found(query, (records) => ({ records, count: records.length, next: null, sums })),
      ids: (query) => found(query, () => ({ ids: [], next: null })),
      hits: (query) =>
        found(query, (fits) => ({
          ...{ hits: fits.map(({ id }) => ({ id, fields: [0] })), count: fits.length },
          next: null,
        })),
      board: (query) =>
        found(query, (fits) => ({
          records: fits,
          stages: [
            { stage: "new", count: fits.length, ids: fits.map(({ id }) => id), sums },
            ...["won", "lost"].map((stage) => ({
              ...{ stage, count: 0, ids: [], sums },
              ended: { all: 0, month: { count: 0, sums } },
            })),
          ],
        })),
      column: (query) => found(query, () => ({ ids: [], next: null })),
      read: (ids) =>
        Promise.resolve({ ...around(), records: all.filter(({ id }) => ids.includes(id)) }),
      fields: (of) =>
        Promise.resolve([
          ...(fieldsOf[of] ?? []),
          ...(of === kind && hasNickname ? [nickname] : []),
        ]),
    } as Parameters<typeof createRecords>[1],
    { restored: () => {}, unsaved: () => {} },
  );
  await Promise.all(["company", "contact", "deal", "task"].map(records.learn));
  const workspace = { workspace_id: "north", role: "owner", time_zone: "Europe/Prague" };
  const people = {
    client: createClientWith("https://north.example.test", () =>
      Promise.resolve(Response.json([])),
    ),
    ...{ actor: { instance_id: "one", account_id: "nora" }, workspace },
    ...{ signedOut: () => {}, recheck: () => {} },
  } as unknown as ComponentProps<typeof CrmAround>["people"];
  const tab = { id: "tab", step: "one", place: "crm-contacts" };
  const nav = { active: "tab", tab } as unknown as ComponentProps<typeof CrmAround>["nav"];
  const views = createViews();
  views.ask("tab", kind, { filters });
  function Shown() {
    const looked = useAsked(views, "tab", kind);
    const [layout, setLayout] = useState<TableLayout>({
      ...{ board: isBoard, columns: [{ name: "name", width: 200 }] },
    });
    return (
      <RecordsPage
        {...{ kind, layout, asked: looked }}
        arrange={(change) => setLayout((now) => ({ ...now, ...change }))}
        ask={(change) => views.ask("tab", kind, change)}
        {...{ start: undefined, opened: undefined, closePeek: undefined }}
        {...{ leave: () => {}, trash: () => {}, showView: () => {} }}
      />
    );
  }
  await render(
    <QueryClientProvider client={new QueryClient()}>
      <CrmAround {...{ records, people, nav, views, windows: {} as never, onTimeline: {} }}>
        <div className="flex h-120 w-250 flex-col">
          <Shown />
        </div>
      </CrmAround>
    </QueryClientProvider>,
  );
  return {
    asked,
    /** Somebody deletes the field, or brings it back. */
    async has(is: boolean) {
      const before = { revision, mark: "one", seen: [] };
      hasNickname = is;
      revision++;
      const news = { known: true, options: true, changed: [], many: [] };
      records.hear(before, { revision, mark: "one", ...news });
      await expect
        .poll(() => records.fields(kind)?.some((one) => one.field === "own.nick"))
        .toBe(is);
    },
  };
}
const byNickname = { id: "1", field: "own.nick", is: "contains", value: "Zed" } as const;
const says = page.getByText("This filter asks for a field that is not there.");
const name = (text: string) => page.getByText(text, { exact: true }).first();

it("lists nobody in a table once the field of a filter is gone, and says why", async () => {
  const p = await open("contact", false, [byNickname]);
  await expect.element(name("Bea Lind")).toBeVisible();
  await page.getByRole("checkbox").last().click();
  await expect.element(page.getByText("1 selected")).toBeVisible();

  await p.has(false);
  await expect.element(says).toBeVisible();
  for (const gone of ["Ada Holm", "Bea Lind", "Cleo Vik"])
    await expect.element(name(gone)).not.toBeInTheDocument();
  await expect.element(page.getByText("Count")).not.toBeInTheDocument();
  // Nothing is left that changes many.
  await expect.element(page.getByRole("toolbar")).not.toBeInTheDocument();
  await expect.element(page.getByRole("checkbox")).not.toBeInTheDocument();
  await expect.element(page.getByRole("button", { name: /^Remove the filter/ })).toBeVisible();

  await p.has(true);
  await expect.element(name("Bea Lind")).toBeVisible();
  await expect.element(name("Ada Holm")).not.toBeInTheDocument();
  await expect.element(says).not.toBeInTheDocument();
  // Nobody was ever asked for without the condition.
  expect(p.asked.filter(({ where, trash }) => !where?.length && !trash)).toEqual([]);
});

it("shows no cards and no sums on a board once the field of a filter is gone", async () => {
  const p = await open("deal", true, [byNickname]);
  await expect.element(name("Bea Lind")).toBeVisible();
  await expect.element(page.getByText(/9,000|€9k/).first()).toBeVisible();

  await p.has(false);
  await expect.element(says).toBeVisible();
  for (const gone of ["Ada Holm", "Bea Lind", "Cleo Vik"])
    await expect.element(name(gone)).not.toBeInTheDocument();
  await expect.element(page.getByText(/9,000|€9k/)).not.toBeInTheDocument();
  await p.has(true);
  await expect.element(name("Bea Lind")).toBeVisible();
  await expect.element(name("Ada Holm")).not.toBeInTheDocument();
});

it("lists nobody either where one of several conditions would be enough", async () => {
  const other: Filter = { id: "2", field: "status", is: "is", value: ["p"] };
  const p = await open("contact", false, [byNickname, other]);
  await p.has(false);
  await expect.element(says).toBeVisible();
  await expect.element(name("Ada Holm")).not.toBeInTheDocument();
});

it("lists nobody for whoever comes when the field is gone already", async () => {
  await open("contact", false, [byNickname], false);
  await expect.element(says).toBeVisible();
  await expect.element(name("Ada Holm")).not.toBeInTheDocument();
});

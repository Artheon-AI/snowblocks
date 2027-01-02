import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { kinds } from "@/features/native-blocks/crm/kinds";
import { RecordPage } from "@/features/native-blocks/crm/record-page";
import { createRecords } from "@/sync/records/records";
import type { Field, RecordData } from "@/sync/records/types";
import "@/styles/globals.css";
import { InCrm } from "./in-crm";
import { jobTitle } from "../../records/job-title";

const about = { needed: false, made: false, operators: [] };
const line = { type: "text", longest: 200, lines: false } as const;
const fields: Field[] = [
  { field: "first_name", name: "First name", ...about, ...line },
  {
    field: "companies",
    name: "Companies",
    ...about,
    type: "link",
    kind: "company",
    most: 20,
    parts: [jobTitle],
  },
  { field: "main_company", name: "Main company", ...about, type: "main", of: "companies" },
  { field: "location", name: "Location", ...about, ...line },
];
const DAY = 86_400_000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY).toISOString();

/** The page of Ada, who works at Berg, and what somebody else does to them meanwhile. */
async function open({ canEdit = true } = {}) {
  let revision = 1;
  const ada = { kind: "contact", id: "ada", version: 1, name: "Ada Holm", location: "Oslo" };
  const now = new Map<string, RecordData>([
    ["ada", { ...ada, companies: [{ id: "berg" }], main_company: "berg" } as RecordData],
    ["berg", { kind: "company", id: "berg", version: 1, name: "Berg" }],
  ]);
  const point = () => ({ revision, mark: String(revision), linked: [], people: [] });
  const moved: unknown[] = [];
  const nothing = () => Promise.resolve(undefined);
  const change = (id: string, record: object | undefined) => {
    const before = { revision, mark: String(revision), seen: [] };
    revision++;
    if (record) now.set(id, { ...now.get(id)!, version: revision, ...record });
    else now.delete(id);
    const changed = [{ kind: id === "ada" ? "contact" : "company", id }];
    records.hear(before, { ...point(), known: true, changed, many: [] } as never);
  };
  const records = createRecords(
    kinds,
    {
      ...{
        list: nothing,
        ids: nothing,
        hits: nothing,
        board: nothing,
        column: nothing,
        similar: nothing,
        add: nothing,
        undo: nothing,
        change: nothing,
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
        put: nothing,
      },
      read: (ids) =>
        Promise.resolve({ ...point(), records: ids.flatMap((id) => now.get(id) ?? []) }),
      save: () => Promise.resolve({ problem: "trashed" }),
      history: () => Promise.resolve({ ...point(), entries: [], linked: [], people: [] }),
      fields: () => Promise.resolve(fields),
      move: (_, [record], to) => {
        moved.push([record, to]);
        change("ada", { trashed_at: to === "trash" ? daysAgo(0) : undefined });
        return Promise.resolve({ revision, mark: String(revision), taken: [] });
      },
    },
    { restored: () => {}, unsaved: () => {} },
  );
  records.show(["ada"]);
  await page.viewport(1200, 700);
  await render(
    <InCrm {...{ records, canEdit }}>
      <div className="flex h-150 w-250 flex-col">
        <RecordPage
          {...{
            kind: "contact",
            id: "ada",
            part: undefined,
            under: "page",
            isCovered: false,
            showRun: () => {},
          }}
          {...{ setPart: () => {}, leave: () => {}, toAll: () => {} }}
        />
      </div>
    </InCrm>,
  );
  return { change, moved };
}
const button = (name: string) => page.getByRole("button", { name, exact: true });

it("deletes from the menu, says how long they stay, and brings them back", async () => {
  const p = await open();
  await button("More").click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect.element(page.getByText(/^This contact is in the trash/)).toBeVisible();
  await expect
    .element(page.getByText("30 days left, also for what was written only about them"))
    .toBeVisible();
  // What they are stays, to read.
  await expect.element(page.getByText("Oslo")).toBeVisible();
  expect(button("Change location").query()).toBeNull();
  // Their deals are found by nobody now, and "None" would not be true.
  expect(page.getByRole("tab", { name: "Deals" }).query()).toBeNull();
  expect(page.getByText("Open deals").query()).toBeNull();
  await button("More").click();
  expect(page.getByRole("menuitem", { name: "Delete" }).query()).toBeNull();
  await userEvent.keyboard("{Escape}");
  await button("Restore").click();
  await expect.element(button("Change location")).toBeVisible();
  await expect.element(page.getByRole("tab", { name: "Deals" })).toBeVisible();
  expect(page.getByText(/in the trash/).query()).toBeNull();
  const ada = { kind: "contact", id: "ada" };
  expect(p.moved).toEqual([
    [ada, "trash"],
    [ada, "back"],
  ]);
});

it("keeps what somebody types in a record that somebody else deletes", async () => {
  const p = await open();
  await button("Change location").click();
  await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}Bergen");
  p.change("ada", { trashed_at: daysAgo(29.5) });
  await expect.element(page.getByText(/^1 day left/)).toBeVisible();
  await expect.element(page.getByText("Bergen")).toBeVisible();
  await button("Discard").click();
  await expect.element(page.getByText("Oslo")).toBeVisible();
  expect(page.getByRole("textbox").query()).toBeNull();
});

it("offers a Viewer neither", async () => {
  const p = await open({ canEdit: false });
  await button("More").click();
  await expect.element(page.getByRole("menuitem", { name: "Copy link" })).toBeVisible();
  expect(page.getByRole("menuitem", { name: "Delete" }).query()).toBeNull();
  await userEvent.keyboard("{Escape}");
  p.change("ada", { trashed_at: daysAgo(3.5) });
  await expect.element(page.getByText(/^27 days left/)).toBeVisible();
  expect(button("Restore").query()).toBeNull();
});

it("shows nobody a company that was erased", async () => {
  const p = await open();
  await expect.element(page.getByRole("link", { name: "Berg" }).first()).toBeVisible();
  p.change("berg", undefined);
  await expect.poll(() => page.getByRole("link").elements()).toHaveLength(0);
  expect(page.getByText("Erased").query()).toBeNull();
});

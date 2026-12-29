import { useState } from "react";
import { expect, it } from "vitest";
import { page, userEvent, type Locator } from "vitest/browser";
import { render } from "vitest-browser-react";

import { CrmPage } from "@/features/native-blocks/crm/crm-page";
import { kinds } from "@/features/native-blocks/crm/kinds";
import type { TableLayout } from "@/features/records/table/layout";
import { createViews } from "@/features/records/table/views";
import type { Navigation } from "@/features/tabs/use-navigation";
import type { Peek, Place } from "@/lib/place";
import { createRecords } from "@/sync/records/records";
import type { Field } from "@/sync/records/types";
import "@/styles/globals.css";
import { InCrm } from "./in-crm";

const about = (field: string, name: string) => ({
  ...{ field, name, needed: false, made: false },
  operators: [],
});
const line = { type: "text", longest: 200, lines: false } as const;
const fields: Field[] = [
  { ...about("first_name", "First name"), ...line },
  { ...about("last_name", "Last name"), ...line },
  {
    ...{ ...about("companies", "Companies"), type: "link", kind: "company", most: 20 },
    parts: ["job_title"],
  } as unknown as Field,
  { ...about("main_company", "Main company"), type: "main", of: "companies" },
  { ...about("phones", "Phone numbers"), type: "phone", most: 20 },
  { ...about("main_phone", "Main phone number"), type: "main", of: "phones" },
  { ...about("status", "Status"), type: "choice", options: [] },
  { ...about("owner", "Owner"), type: "person" },
  { ...about("emails", "Email addresses"), type: "email", most: 20 },
  { ...about("main_email", "Main email address"), type: "main", of: "emails" },
  { ...about("location", "Location"), ...line },
];
const people = ["Ada Holm", "Bea Holm", "Cy Lind"].map((name, at) => {
  const [first_name, last_name] = name.split(" ");
  const id = `0000000${String(at)}-0000-4000-8000-000000000000`;
  return { kind: "contact", id, version: 1, name, first_name, last_name, location: "Oslo" };
});

/** The page of all contacts, and what opens over it, as in the app. */
async function open(
  opens: Peek["as"] = "side",
  first?: Peek,
  arranged: Record<string, TableLayout> = {},
) {
  const point = { revision: 1, mark: "one" };
  const nobody = { linked: [], people: [] };
  const nothing = () => Promise.resolve(undefined);
  const saved: object[] = [];
  const records = createRecords(
    kinds,
    {
      ...{ ids: nothing, hits: nothing, move: nothing, undo: nothing, erase: nothing },
      ...{ similar: nothing, add: nothing },
      list: ({ trash, sort }) => {
        const all = sort?.[0]?.descending ? people.toReversed() : people;
        const records = trash ? [] : all;
        const list = { depends_on: ["contact"], next: null, count: records.length, records };
        return Promise.resolve({ ...point, ...nobody, ...list });
      },
      read: (ids) =>
        Promise.resolve({ ...point, ...nobody, records: people.filter((p) => ids.includes(p.id)) }),
      save: (_, kind, id, edit) => {
        saved.push({ kind, id, edit });
        return Promise.resolve({ version: 2, revision: 2, mark: "two" });
      },
      history: () => Promise.resolve({ entries: [], ...nobody }),
      fields: () => Promise.resolve(fields),
    },
    { restored: () => {}, unsaved: () => {} },
  );
  await Promise.all(["contact", "company"].map(records.learn));
  const views = createViews();
  const passed: Place[] = [];
  type Shown = { tables?: Record<string, TableLayout>; tab?: string };
  function Page({ tables = arranged, tab = "tab" }: Shown) {
    const [peek, show] = useState(first);
    const [headEnd, setHeadEnd] = useState<HTMLElement | null>(null);
    const [side, setSide] = useState<HTMLElement | null>(null);
    const nav = {
      ...{ active: tab, tables, arrange: () => {} },
      tab: {
        ...{ id: tab, step: "one", place: "crm-contacts", back: [], forward: [] },
        peek: tab === "tab" ? peek : undefined,
      },
      open(place: Place, { as, isPassed }: { as?: Peek["as"]; isPassed?: boolean } = {}) {
        if (isPassed) passed.push(place);
        show({ place, as: as ?? peek?.as ?? opens });
        return "tab";
      },
      closePeek: () => show(undefined),
    } as unknown as Navigation;
    const shown = { nav, records, views, headEnd, side, covered: false, trash: () => {} };
    return (
      <InCrm records={records} nav={nav}>
        <header ref={setHeadEnd} />
        <div className="@container/body isolate flex h-150 w-275">
          <div className="flex min-w-0 flex-1 flex-col">
            <CrmPage {...shown} />
          </div>
          <div ref={setSide} className="contents" />
        </div>
      </InCrm>
    );
  }
  await page.viewport(1200, 700);
  const { rerender } = await render(<Page />);
  await expect.element(page.getByText("Ada Holm")).toBeVisible();
  return { saved, records, passed, shows: (now: Shown) => rerender(<Page {...now} />) };
}
const grid = page.getByRole("grid");
const beside = (name: string) => page.getByRole("complementary", { name });

it("opens a record beside the table, and it follows the keys there", async () => {
  await open();
  await page.getByText("Ada Holm").click();
  await expect.element(beside("Ada Holm")).toBeVisible();
  await expect.element(page.getByText("1 of 3 in Contacts")).toBeVisible();
  // The table is still there, and the arrows go on in it.
  (grid.element() as HTMLElement).focus();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(beside("Bea Holm")).toBeVisible();
  await expect.element(grid).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(beside("Bea Holm")).not.toBeInTheDocument();
  await expect.element(grid).toHaveFocus();
  // Closed, the arrows open nothing.
  await userEvent.keyboard("{ArrowDown}");
  expect(beside("Cy Lind").query()).toBeNull();
});

it("keeps the way back for each J, and passes the others while it is held down", async () => {
  const { passed } = await open();
  await page.getByText("Ada Holm").click();
  await expect.element(page.getByText("1 of 3 in Contacts")).toBeVisible();
  // The keyboard is in the record. In the table the keys only pass.
  const next = page.getByRole("button", { name: "Next" }).element() as HTMLElement;
  next.focus();
  await userEvent.keyboard("j");
  await expect.element(beside("Bea Holm")).toBeVisible();
  expect(passed).toEqual([]);
  next.dispatchEvent(new KeyboardEvent("keydown", { key: "j", repeat: true, bubbles: true }));
  await expect.element(beside("Cy Lind")).toBeVisible();
  expect(passed).toEqual([`record-contact-${people[2]!.id}`]);
});

it("hears the keys while a dimmed button has the keyboard", async () => {
  await open("center");
  // The first one of the table, before which there is none.
  await page.getByText("Ada Holm").click();
  const window = (name: string) => page.getByRole("dialog", { name });
  // The record has the keyboard, and none of its buttons.
  await expect.element(window("Ada Holm")).toHaveFocus();
  const previous = page.getByRole("button", { name: "Previous" });
  await expect.element(previous).toHaveAttribute("aria-disabled", "true");
  (previous.element() as HTMLElement).focus();
  await userEvent.keyboard("j");
  await expect.element(window("Bea Holm")).toBeVisible();
  await userEvent.keyboard("k");
  await expect.element(window("Ada Holm")).toBeVisible();
  await expect.element(previous).toHaveFocus();
  // It does nothing itself.
  await userEvent.keyboard("{Enter}");
  await userEvent.keyboard("{Escape}");
  await expect.element(window("Ada Holm")).not.toBeInTheDocument();
  await expect.element(grid).toHaveFocus();
  // The keys go on from the record that was open.
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(grid).toHaveAttribute("aria-activedescendant", `cell-${people[1]!.id}-name`);
});

/** The record has the keyboard itself, and none of its buttons. */
const hasKeys = (record: Locator) =>
  expect
    .poll(
      () => record.element().contains(document.activeElement) && document.activeElement?.tagName,
    )
    .toBe("DIV");
/** Shows the open record in another way, as with the mouse. */
async function shows(mode: "Side peek" | "Center peek") {
  await page.getByRole("button", { name: "Switch peek mode" }).click();
  await page.getByRole("menuitemradio", { name: mode }).click();
}
it("keeps the keyboard in the record from side to centre and back, and gives it back once", async () => {
  await open();
  await page.getByText("Bea Holm").click();
  await expect.element(beside("Bea Holm")).toBeVisible();
  await shows("Center peek");
  const window = page.getByRole("dialog", { name: "Bea Holm" });
  await hasKeys(window);
  await shows("Side peek");
  await expect.element(beside("Bea Holm")).toBeVisible();
  await expect.poll(() => beside("Bea Holm").element().contains(document.activeElement)).toBe(true);
  await shows("Center peek");
  await hasKeys(window);
  await userEvent.keyboard("{Escape}");
  await expect.element(window).not.toBeInTheDocument();
  await expect.element(grid).toHaveFocus();
});

it("goes through the list of the table also after a reload, and follows it", async () => {
  const peek = { place: `record-contact-${people[1]!.id}`, as: "side" } as const;
  const p = await open("side", peek, { contact: { sort: [{ field: "name", descending: true }] } });
  await expect.element(page.getByText("2 of 3 in Contacts")).toBeVisible();
  const next = page.getByRole("button", { name: "Next" });
  await next.click();
  await expect.element(beside("Ada Holm")).toBeVisible();
  // They look at another tab and come back, and then ask for another order.
  await p.shows({ tab: "other" });
  await expect.element(beside("Ada Holm")).not.toBeInTheDocument();
  await p.shows({});
  await expect.element(page.getByText("3 of 3 in Contacts")).toBeVisible();
  await p.shows({ tables: {} });
  await expect.element(page.getByText("1 of 3 in Contacts")).toBeVisible();
});

it("shows the same record when the keyboard comes to the table", async () => {
  await open("side", { place: `record-contact-${people[2]!.id}`, as: "side" });
  await expect.element(beside("Cy Lind")).toBeVisible();
  await userEvent.keyboard("{Shift}");
  (grid.element() as HTMLElement).focus();
  await expect.element(grid).toHaveAttribute("aria-activedescendant", `cell-${people[2]!.id}-name`);
  await expect.element(beside("Cy Lind")).toBeVisible();
  await userEvent.keyboard("{ArrowUp}");
  await expect.element(beside("Bea Holm")).toBeVisible();
});

it("saves what somebody typed beside the table before it shows another record", async () => {
  const p = await open();
  await page.getByText("Ada Holm").click();
  await beside("Ada Holm").getByRole("button", { name: "Change location" }).click();
  await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}Bergen");
  await page.getByText("Cy Lind").click();
  await expect.element(beside("Cy Lind")).toBeVisible();
  const edit = [{ field: "location", saw: "Oslo", want: "Bergen" }];
  await expect.poll(() => p.saved).toEqual([{ kind: "contact", id: people[0]!.id, edit }]);
});

it("keeps the keyboard in a record in the centre, and gives it back to the table", async () => {
  await open("center");
  await page.getByText("Bea Holm").click();
  const window = page.getByRole("dialog", { name: "Bea Holm" });
  await expect.element(window).toBeVisible();
  await expect.poll(() => window.element().contains(document.activeElement)).toBe(true);
  // The keys of the page are there too.
  await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
  await expect.element(page.getByText("Nothing to undo")).toBeVisible();
  // Shown beside the table instead, it keeps the keyboard.
  const mode = window.getByRole("button", { name: "Switch peek mode" }).element();
  (mode as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("menuitemradio", { name: "Side peek" })).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  const side = beside("Bea Holm");
  await expect.element(side).toBeVisible();
  await expect.poll(() => side.element().contains(document.activeElement)).toBe(true);
  await userEvent.keyboard("{Escape}");
  await expect.element(side).not.toBeInTheDocument();
  await expect.element(grid).toHaveFocus();
});

import { useRef, useState } from "react";
import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { CrmPage } from "@/features/native-blocks/crm/crm-page";
import { kinds } from "@/features/native-blocks/crm/kinds";
import type { TableLayout } from "@/features/records/table/layout";
import { createViews } from "@/features/records/table/views";
import type { Navigation } from "@/features/tabs/use-navigation";
import {
  activeTab,
  closePeek,
  move,
  newTab,
  swap,
  updateTab,
  visit,
  type Tabs,
} from "@/features/tabs/model";
import { useHeldFocus } from "@/lib/focus";
import { recordIn, type Place } from "@/lib/place";
import { createRecords } from "@/sync/records/records";
import type { Field } from "@/sync/records/types";
import "@/styles/globals.css";
import { InCrm } from "./in-crm";
import { jobTitle } from "../../records/job-title";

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
    parts: [jobTitle],
  },
  { ...about("main_company", "Main company"), type: "main", of: "companies" },
  { ...about("phones", "Phone numbers"), type: "phone", most: 20 },
  { ...about("main_phone", "Main phone number"), type: "main", of: "phones" },
  { ...about("status", "Status"), type: "choice", options: [] },
  { ...about("owner", "Owner"), type: "person", edits: false },
  { ...about("emails", "Email addresses"), type: "email", most: 20 },
  { ...about("main_email", "Main email address"), type: "main", of: "emails" },
  { ...about("location", "Location"), ...line },
];
const people = ["Ada Holm", "Bea Holm", "Cy Lind"].map((name, at) => {
  const [first_name, last_name] = name.split(" ");
  const id = `0000000${String(at)}-0000-4000-8000-000000000000`;
  return { kind: "contact", id, version: 1, name, first_name, last_name, location: "Oslo" };
});

/** The pages of the CRM in one tab, which goes its way as in the app. */
async function open({
  place = "crm-contacts",
  peek,
  arranged = {},
  body = 1100,
}: {
  place?: Place;
  peek?: Place;
  arranged?: Record<string, TableLayout>;
  /** How wide the page and the record beside it are together. */
  body?: number;
} = {}) {
  const point = { revision: 1, mark: "one" };
  const nobody = { linked: [], people: [] };
  const nothing = () => Promise.resolve(undefined);
  const saved: object[] = [];
  /** Those that somebody deleted. */
  const gone = new Map<string, object>();
  const records = createRecords(
    kinds,
    {
      ...{
        ids: nothing,
        hits: nothing,
        board: nothing,
        column: nothing,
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
      ...{ similar: nothing, add: nothing },
      list: ({ kind, trash, sort }) => {
        const all = sort?.[0]?.descending ? people.toReversed() : people;
        const records = trash || kind !== "contact" ? [] : all;
        const list = { depends_on: [kind], next: null, count: records.length, records };
        return Promise.resolve({ ...point, ...nobody, ...list });
      },
      read: (ids) =>
        Promise.resolve({
          ...{ ...point, ...nobody },
          records: people
            .filter((p) => ids.includes(p.id))
            .map((p) => ({ ...p, ...gone.get(p.id) })),
        }),
      save: (_, kind, id, edit) => {
        saved.push({ kind, id, edit });
        return Promise.resolve({ version: 2, revision: 2, mark: "two" });
      },
      move: nothing,
      history: () => Promise.resolve({ ...point, entries: [], ...nobody }),
      fields: (kind) => Promise.resolve(kind === "contact" ? fields : []),
    },
    { restored: () => {}, unsaved: () => {} },
  );
  await Promise.all(["contact", "company"].map(records.learn));
  const views = createViews();
  const [one, other] = [{ ...newTab(place), peek }, newTab("crm-contacts")];
  type Shown = { tables?: Record<string, TableLayout> };
  function Page({ tables = arranged }: Shown) {
    const [layout, show] = useState<Tabs>({ tabs: [one, other], active: one.id });
    const [headEnd, setHeadEnd] = useState<HTMLElement | null>(null);
    const [besideWidth, resizeBeside] = useState<number>();
    const [side, setSide] = useState<HTMLElement | null>(null);
    const sheet = useRef<HTMLDivElement>(null);
    const onFocus = useHeldFocus(sheet);
    const tab = activeTab(layout);
    const to = (next: Tabs) => {
      show(next);
      return activeTab(next);
    };
    const back = () => void to(updateTab(layout, move(tab, "back", 1)));
    const nav = {
      ...{ ...layout, tab, tables, arrange: () => {}, besideWidth, resizeBeside },
      go: (place: Place) => to(visit(layout, { place, isOpened: true })),
      beside: (peek: Place) =>
        to(tab.peek ? swap(layout, { peek }) : visit(layout, { place: tab.place, peek })),
      pass: (place: Place) => to(swap(layout, { place })),
      closePeek: () => void to(closePeek(layout)),
      leave: (home: Place) => (tab.isOpened ? back() : void nav.go(home)),
    } as unknown as Navigation;
    const shown = { nav, records, views, headEnd, side, covered: false, trash: () => {} };
    return (
      <InCrm {...{ records, nav, views }}>
        <header ref={setHeadEnd} />
        <button onClick={() => show({ ...layout, active: other.id })}>Other tab</button>
        <button onClick={() => show({ ...layout, active: one.id })}>First tab</button>
        <div ref={sheet} tabIndex={-1} data-holds="" onFocus={onFocus}>
          <div className="@container/body relative isolate flex h-150" style={{ width: body }}>
            <div className="flex min-w-0 flex-1 flex-col">
              <CrmPage {...shown} />
            </div>
            <div ref={setSide} className="contents" />
          </div>
        </div>
      </InCrm>
    );
  }
  await page.viewport(1200, 700);
  const { rerender } = await render(<Page />);
  if (!recordIn(place)) await expect.element(page.getByText("Ada Holm").first()).toBeVisible();
  /** A colleague deletes this one. */
  function remove(id: string) {
    gone.set(id, { version: 2, trashed_at: "2026-01-06T10:00:00Z" });
    const before = { revision: 1, mark: "one", seen: [] };
    const changed = [{ kind: "contact", id }];
    records.hear(before, { revision: 2, mark: "two", known: true, changed, many: [] });
  }
  return { saved, remove, shows: (now: Shown) => rerender(<Page {...now} />) };
}
const grid = page.getByRole("grid");
const beside = (name: string) => page.getByRole("complementary", { name });
const icon = (name: string) => grid.getByRole("button", { name: `Open ${name} beside` });
const nameIn = (name: string) => grid.getByRole("button", { name, exact: true });
const title = (name: string) => page.getByRole("heading").filter({ hasText: name });
const placeOf = (at: number): Place => `record-contact-${people[at]!.id}`;
const isAt = (row: number, column = "name") =>
  expect
    .element(grid)
    .toHaveAttribute("aria-activedescendant", `cell-${people[row]!.id}-${column}`);

it("opens the page of a record, and goes on in the same cell after it", async () => {
  await open();
  // With the keys, and then with the mouse.
  for (const enter of [() => userEvent.keyboard("{Enter}"), () => nameIn("Bea Holm").click()]) {
    (grid.element() as HTMLElement).focus();
    nameIn("Bea Holm").element().closest<HTMLElement>("[role=rowheader]")!.click();
    await enter();
    await expect.element(title("Bea Holm")).toBeVisible();
    await expect.element(grid).not.toBeInTheDocument();
    await expect.element(page.getByText("2 of 3 in Contacts")).toBeVisible();
    // J goes on, and the way back is still to the list and to the cell that they came from.
    await userEvent.keyboard("j");
    await expect.element(page.getByText("3 of 3 in Contacts")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(grid).toHaveFocus();
    await isAt(1);
    await userEvent.keyboard("{ArrowDown}");
    await isAt(2);
    await userEvent.keyboard("{ArrowUp}");
  }
});

it("opens a record beside the table, and it follows the keys there", async () => {
  await open();
  await nameIn("Ada Holm").hover();
  await icon("Ada Holm").click();
  await expect.element(beside("Ada Holm")).toBeVisible();
  await expect.element(page.getByText("1 of 3 in Contacts")).toBeVisible();
  // The table is still there and has the keyboard, and the arrows go on in it.
  await expect.element(grid).toHaveFocus();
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

it("closes it with Space and with the icon of the same record", async () => {
  await open();
  // The first arrow begins at the first row, also while nothing has the keyboard.
  await userEvent.keyboard("{ArrowDown} ");
  await expect.element(beside("Ada Holm")).toBeVisible();
  await userEvent.keyboard(" ");
  await expect.element(beside("Ada Holm")).not.toBeInTheDocument();
  await userEvent.keyboard(" ");
  await grid.getByRole("button", { name: "Close the side view" }).click();
  await expect.element(beside("Ada Holm")).not.toBeInTheDocument();
  await expect.element(grid).toHaveFocus();
});

it("goes on from inside of the record, and the table goes along", async () => {
  await open({ peek: placeOf(0) });
  await expect.element(beside("Ada Holm")).toBeVisible();
  const next = page.getByRole("button", { name: "Next" });
  (next.element() as HTMLElement).focus();
  await userEvent.keyboard("j");
  await expect.element(beside("Bea Holm")).toBeVisible();
  await isAt(1);
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(beside("Cy Lind")).toBeVisible();
  await isAt(2);
  // There is no other after it.
  await expect.element(next).toHaveAttribute("aria-disabled", "true");
  await userEvent.keyboard("j");
  await userEvent.keyboard("{ArrowUp}k");
  await expect.element(beside("Ada Holm")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(beside("Ada Holm")).not.toBeInTheDocument();
  await expect.element(grid).toHaveFocus();
  await isAt(0);
});

it("comes back to the record beside the table, which has the keyboard then", async () => {
  await open();
  await userEvent.keyboard("{ArrowDown} ");
  await beside("Ada Holm").getByRole("button", { name: "Open the full page" }).click();
  await expect.element(grid).not.toBeInTheDocument();
  await expect.element(page.getByText("1 of 3 in Contacts")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(beside("Ada Holm")).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(beside("Bea Holm")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(beside("Bea Holm")).not.toBeInTheDocument();
  await expect.element(grid).toHaveFocus();
  await isAt(1);
});

it("closes a record beside the table that goes to the trash", async () => {
  const p = await open({ peek: placeOf(1) });
  await expect.element(beside("Bea Holm")).toBeVisible();
  p.remove(people[1]!.id);
  await expect.element(beside("Bea Holm")).not.toBeInTheDocument();
});

it("leads from a page that was opened by its address to all of its kind", async () => {
  await open({ place: placeOf(2) });
  await expect.element(title("Cy Lind")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(grid).toBeVisible();
});

it("goes through the list of the table also after a reload, and follows it", async () => {
  const p = await open({
    peek: placeOf(1),
    arranged: { contact: { sort: [{ field: "name", descending: true }] } },
  });
  await expect.element(page.getByText("2 of 3 in Contacts")).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
  await expect.element(beside("Ada Holm")).toBeVisible();
  // They look at another tab and come back, and then ask for another order.
  await page.getByRole("button", { name: "Other tab" }).click();
  await expect.element(beside("Ada Holm")).not.toBeInTheDocument();
  await page.getByRole("button", { name: "First tab" }).click();
  await expect.element(page.getByText("3 of 3 in Contacts")).toBeVisible();
  await p.shows({ tables: {} });
  await expect.element(page.getByText("1 of 3 in Contacts")).toBeVisible();
});

it("shows the same record when the keyboard comes to the table", async () => {
  await open({ peek: placeOf(2) });
  await expect.element(beside("Cy Lind")).toBeVisible();
  await userEvent.keyboard("{Shift}");
  (grid.element() as HTMLElement).focus();
  await isAt(2);
  await expect.element(beside("Cy Lind")).toBeVisible();
  await userEvent.keyboard("{ArrowUp}");
  await expect.element(beside("Bea Holm")).toBeVisible();
});

it("saves what somebody typed beside the table before it shows another record", async () => {
  const p = await open({ peek: placeOf(0) });
  await beside("Ada Holm").getByRole("tab", { name: "Details" }).click();
  await beside("Ada Holm").getByRole("button", { name: "Change location" }).click();
  await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}Bergen");
  await nameIn("Cy Lind").hover();
  await icon("Cy Lind").click();
  await expect.element(beside("Cy Lind")).toBeVisible();
  const edit = [{ field: "location", saw: "Oslo", want: "Bergen" }];
  await expect.poll(() => p.saved).toEqual([{ kind: "contact", id: people[0]!.id, edit }]);
});

const edge = page.getByRole("separator", { name: "Resize the side view" });
const widthOf = (name: string) => beside(name).element().getBoundingClientRect().width;
const isWide = (width: number, name = "Ada Holm") => expect.poll(() => widthOf(name)).toBe(width);

it("makes the record beside the table as wide as somebody wants it, with the keys", async () => {
  await open({ peek: placeOf(0) });
  await isWide(512);
  (edge.element() as HTMLElement).focus();
  await userEvent.keyboard("{ArrowLeft}");
  await isWide(522);
  await userEvent.keyboard("{ArrowRight}");
  await isWide(512);
  await userEvent.keyboard("{Home}");
  await isWide(384);
  await userEvent.keyboard("{ArrowRight}");
  await isWide(384);
  await userEvent.keyboard("{End}");
  await isWide(720);
  await expect.element(edge).toHaveAttribute("aria-valuenow", "720");
  // The next one is as wide.
  await userEvent.keyboard("j");
  await isWide(720, "Bea Holm");
  await userEvent.keyboard("{Enter}");
  await isWide(512, "Bea Holm");
});

it("drags the edge of the record, and a double click gives its first width back", async () => {
  await open({ peek: placeOf(0) });
  await isWide(512);
  const { x, y } = edge.element().getBoundingClientRect();
  const at = edge.element() as HTMLElement;
  // Nothing of the table is over the edge, not even its heads.
  const { height } = edge.element().getBoundingClientRect();
  for (let down = 1; down < height; down += 8)
    expect(document.elementFromPoint(x + 2, y + down)).toBe(at);
  const act = (type: string, by: number) =>
    at.dispatchEvent(
      new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: x + by, clientY: y + 60 }),
    );
  // An event of a test has no pointer that could be held.
  at.setPointerCapture = () => {};
  act("pointerdown", 0);
  act("pointermove", -100);
  await isWide(612);
  act("pointermove", -900);
  await isWide(720);
  act("pointermove", 900);
  await isWide(384);
  act("lostpointercapture", 900);
  act("pointermove", 0);
  await isWide(384);
  await edge.dblClick();
  await isWide(512);
});

it("leaves the page its room, and lies over it where there is not enough for both", async () => {
  await open({ peek: placeOf(0), body: 800 });
  await isWide(448);
  await expect.element(edge).toHaveAttribute("aria-valuemax", "448");
  (edge.element() as HTMLElement).focus();
  await userEvent.keyboard("{End}");
  await isWide(448);
});

it("lies over a page that is too narrow, of which some stays in sight", async () => {
  await open({ peek: placeOf(0), body: 700 });
  await isWide(512);
  const all = grid.element().closest<HTMLElement>("[data-holds]")!;
  expect(all.getBoundingClientRect().width).toBe(700);
  (edge.element() as HTMLElement).focus();
  await userEvent.keyboard("{End}");
  await isWide(652);
  // However wide it is, it is one column with the details as a tab.
  await expect.element(beside("Ada Holm").getByRole("tab", { name: "Details" })).toBeVisible();
});

it("gives a page the details at its side by its own width", async () => {
  await open({ place: placeOf(0), body: 700 });
  await expect.element(page.getByRole("complementary", { name: "Details" })).toBeVisible();
  expect(page.getByRole("tab", { name: "Details" }).query()).toBeNull();
});

it("shows the details of a page as a tab where it has less room", async () => {
  await open({ place: placeOf(0), body: 699 });
  await expect.element(page.getByRole("tab", { name: "Details" })).toBeVisible();
  expect(page.getByRole("complementary", { name: "Details" }).query()).toBeNull();
});

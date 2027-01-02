import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import type { Browser, Page } from "playwright";

import { connected } from "./agent-program.mts";
import { visit, type Place } from "./blocks.mts";
import { promptly } from "./live.mts";
import { setVisible, webOrigin } from "./support.mts";
import { expect, seedTeam, signIn } from "./team.mts";
import { wayBack } from "./way-back.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

export type Contact = {
  id: string;
  version: number;
  name: string;
  first_name?: string;
  main_email?: string;
  main_company?: string;
};
export type Contacts = {
  revision: number;
  mark: string;
  count: number;
  records: Contact[];
  /** Their companies. */
  linked: { id: string; name: string }[];
};

/** The first contacts of a workspace, in their order, as the instance has them now. */
export const contactsOf = async (place: Place) =>
  JSON.parse(
    await expect(
      await place.send("records/list", { workspace: place.context, kind: "contact" }),
      200,
    ),
  ) as Contacts;
type Edit = { field: string; saw: string | null; want: string | { new: string } | null };
type Saving = { kind?: "company"; id: string } & (
  | { add: object }
  | { edit: Edit[] }
  | { trash: boolean }
);
/** Save contacts, or companies, like another program does, all of them or none. */
export const saveContacts = (place: Place, records: Saving[]) =>
  place.send("records/save", {
    ...{ workspace: place.context, operation_id: crypto.randomUUID() },
    records: records.map((record) => ({ kind: "contact", ...record })),
  });
/** Give a contact another first name, whatever it has now. */
export async function renameContact(place: Place, id: string, want: string) {
  const saw = (await contactsOf(place)).records.find((c) => c.id === id)?.first_name ?? null;
  return saveContacts(place, [{ id, edit: [{ field: "first_name", saw, want }] }]);
}

/** What the table of contacts shows, or its lines on a phone, without an address. Runs in the page. */
export function table() {
  const place = (row: Element) => Number(row.getAttribute("aria-rowindex"));
  const placeOf = (line: Element) => Number(line.getAttribute("aria-posinset"));
  /** What a cell says, or what somebody types in it. */
  const says = (cell: Element) =>
    cell.querySelector("input")?.value ?? cell.querySelector(".truncate")?.textContent ?? "";
  const lines = Array.from(document.querySelectorAll('#sheet li:has(> [id^="line-"])'));
  if (lines.length)
    return {
      count: Number(lines[0]!.getAttribute("aria-setsize")),
      rows: lines
        .toSorted((a, b) => placeOf(a) - placeOf(b))
        .map((line) => {
          const press = line.querySelector('[id^="line-"]')!;
          // Nothing is in it until its record is there.
          const [name, below] = press.firstElementChild?.children ?? [];
          return {
            ...{ id: press.id.slice(5), name: name && says(name) },
            ...{ email: undefined, company: below?.textContent },
          };
        }),
    };
  const foot = document.querySelector('#sheet [role="grid"] p[role="status"]')?.textContent;
  const count = /^Count([\d,]+)$/.exec(foot ?? "")?.[1];
  return {
    count: count ? Number(count.replaceAll(",", "")) : undefined,
    rows: Array.from(document.querySelectorAll<HTMLElement>("#sheet [data-row]"))
      .toSorted((a, b) => place(a) - place(b))
      .map((row) => {
        const cell = (column: string) => row.querySelector(`[id$="-${column}"]`)!;
        return {
          ...{ id: row.dataset.row!, name: says(cell("name")) },
          email: says(cell("main_email")),
          company: says(cell("main_company")),
        };
      }),
  };
}
/** The same of what the instance answered. */
export const asTable = ({ count, records, linked }: Contacts, rows: number, isPhone = false) => ({
  count,
  rows: records.slice(0, rows).map(({ id, name, main_email = "", main_company }) => {
    const company = linked.find((one) => one.id === main_company)?.name ?? "";
    return {
      ...{ id, name: name || main_email || "No name", email: isPhone ? undefined : main_email },
      company,
    };
  }),
});

/** Copies of the records of a workspace, to go back to one of them later. */
export function recordCopies(workspace: string, table: string) {
  const all = {
    companies: `workspace_id, id, version, name, website, linkedin, status, industry, source, owner,
      description, location, employees, own, created_at, added_by, added_with, trashed_at, search`,
    contacts: `workspace_id, id, version, first_name, last_name, linkedin, status, source, owner,
      location, own, created_at, added_by, added_with, main_email, main_phone, main_company, trashed_at,
      search`,
    contact_companies: "*",
    identities: "workspace_id, type, key, written, kind, record_id, trashed",
    phones: "workspace_id, kind, record_id, key, written, trashed",
    record_revisions: "*",
    record_counts: "*",
    record_changes: "*",
    changed_records: "*",
    record_undo_kept: "*",
  };
  const of = `WHERE workspace_id='${workspace}'`;
  const each = (sql: (name: string, columns: string) => string) =>
    Object.entries(all)
      .map(([name, columns]) => sql(name, columns))
      .join("");
  return {
    copy: (at: string) =>
      each(
        (name, columns) =>
          `CREATE TABLE ${table}_${at}_${name} AS SELECT ${columns} FROM ${name} ${of};`,
      ),
    /** In a session without triggers. */
    restore: (at: string) =>
      each((name) => `DELETE FROM ${name} ${of};`) +
      each(
        (name, columns) =>
          `INSERT INTO ${name} ${columns === "*" ? "" : `(${columns})`} SELECT * FROM ${table}_${at}_${name};`,
      ),
  };
}

/** The CRM leads to its companies, and its list from there to the contacts. */
export async function openContacts(page: Page) {
  const contacts = page
    .getByRole("navigation", { name: "CRM pages" })
    .getByRole("button", { name: /^Contacts/ });
  const crm = page.locator('button[aria-label="CRM"]:visible').first();
  // On a phone the list is in the menu, which a press on the CRM closes.
  const menu = page.getByRole("button", { name: "Open navigation" });
  const isPhone = (page.viewportSize()?.width ?? 0) < 640;
  // The page of a record has the way back in its place.
  const back = page.getByRole("button", { name: "Back", exact: true });
  if (isPhone && (await back.isVisible())) await back.press("Enter");
  const list = async () => {
    if (isPhone && (await menu.isVisible())) await menu.press("Enter");
    await crm.waitFor();
  };
  await list();
  if (!(await contacts.isVisible())) {
    await crm.press("Enter");
    if (isPhone) await menu.waitFor();
    await list();
  }
  await contacts.press("Enter");
  const lines = page.locator('#sheet [id^="line-"]');
  await page.getByRole("grid", { name: "Contacts" }).or(lines.first()).waitFor();
}
/** The window with everything that was deleted, from the menu of the page that is open. */
export async function openTrash(page: Page) {
  await page.getByRole("button", { name: /^More for (contacts|companies)$/ }).press("Enter");
  await page.getByRole("menuitem", { name: /^Trash/ }).press("Enter");
  const window = page.getByRole("dialog", { name: "Trash", exact: true });
  const nothing = window.getByText("Nothing is in the trash.");
  await window.getByRole("listitem").or(nothing).first().waitFor();
  return window;
}

/** Drives the table of one page, by the ID of a contact. */
export function driver(page: Page) {
  const button = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  const cell = (id: string, column = "name") => page.locator(`[id="cell-${id}-${column}"]`);
  return {
    cell,
    input: page.locator('[role="grid"] input:not([type="checkbox"])'),
    open: () => openContacts(page),
    /** The table has so many rows. */
    counts: (count: number) =>
      page
        .getByRole("grid")
        .getByRole("status")
        .filter({ hasText: new RegExp(`^Count\\s*${count.toLocaleString("en")}$`) })
        .waitFor(),
    /** What opens a contact, in the table or on a phone. */
    link: (id: string) =>
      cell(id)
        .getByRole("button")
        .first()
        .or(page.locator(`[id="line-${id}"]`)),
    /** The window for a new one has a button above the table, and the table has one of its own. */
    adds: () => button("New contact").first().press("Enter"),
    /** Another press on a cell that is selected opens it, and one on a name opens the record. */
    async select(id: string, column = "name") {
      const isSelected = (await cell(id, column).getAttribute("aria-selected")) === "true";
      if (isSelected) await page.getByRole("grid").focus();
      else await cell(id, column).click({ position: { x: 4, y: 4 } });
    },
    /** Begin to change a cell and type, without leaving it. */
    async type(id: string, text: string, column = "name") {
      await this.select(id, column);
      await page.keyboard.press("F2");
      await cell(id, column).locator("input").fill(text);
    },
    async edit(id: string, text: string, column = "name") {
      await this.type(id, text, column);
      await page.keyboard.press("Enter");
    },
    async shows(id: string, text: string, column = "name") {
      const at = cell(id, column);
      const input = at.locator("input");
      for (let waited = 0; ; waited += 10) {
        // Beside its text a cell can have a letter, a dot or a question.
        const now = (await input.count())
          ? await input.inputValue()
          : (await at.locator(".truncate").first().allTextContents())[0];
        if (now === text) return;
        assert(waited < 7000, `It shows ${String(now)} and not ${text}`);
        await delay(10);
      }
    },
    answer: (what: string) => button(what).press("Enter"),
    /** Wait until these stand first, in this order. */
    async stand(ids: string[]) {
      for (let waited = 0; ; waited += 25) {
        const { rows } = await page.evaluate(table);
        if (ids.every((id, at) => rows[at]?.id === id)) return;
        assert(waited < 5000, `The order is ${rows.map(({ name }) => name).join()}`);
        await delay(25);
      }
    },
  };
}

type Person = Awaited<ReturnType<typeof visit>> & ReturnType<typeof driver>;
/** What happened reads the same for everybody, live and up to the first entry. */
async function activityOf(
  north: Place,
  link: (kind: string, id: string) => string,
  id: string,
  { dev, cam }: Record<"dev" | "cam", Person>,
) {
  const list = (c: Person) => c.page.getByRole("list", { name: "Activity" });
  const says = (c: Person) => list(c).getByRole("paragraph").allInnerTexts();
  /** What happened on one day is one line, which each of them opens in the tab of all. */
  const look = async () => {
    for (const c of [dev, cam]) {
      await c.page.getByRole("tab", { name: "Activity" }).press("Enter");
      await list(c)
        .getByRole("button", { name: /made \d+ changes/, expanded: false })
        .first()
        .press("Enter");
    }
  };
  /** Wait until both read the same, with this at the top. */
  async function same(newest: string) {
    for (let waited = 0; ; waited += 25) {
      const [one, other] = await Promise.all([says(dev), says(cam)]);
      if (one[0] === newest && JSON.stringify(one) === JSON.stringify(other)) return one;
      assert(waited < 5000, `They read ${one[0]} and ${other[0]}, not ${newest}`);
      await delay(25);
    }
  }
  const edit = async (kind: "company" | undefined, of: string, field: string, want: string) => {
    const record = { id: of, edit: [{ field, saw: null, want }], ...(kind && { kind }) };
    await expect(await saveContacts(north, [record]), 200);
  };
  await look();
  await edit(undefined, id, "location", "Oslo");
  const all = await same("alex set the location to Oslo");
  assert(all.includes("cam made ida@second.example the main email address"), all.join("\n"));
  assert.equal(all.at(-1), "alex added this contact");

  // A company has what happened to its contacts too, more than fits at once.
  const berg = crypto.randomUUID();
  const companies = [{ id: berg }];
  await expect(
    await saveContacts(north, [{ kind: "company", id: berg, add: { name: "Long" } }]),
    200,
  );
  const some = Array.from({ length: 30 }, (_, at) => ({
    ...{ id: crypto.randomUUID(), add: { first_name: `Zed ${String(at)}`, companies } },
  }));
  await expect(await saveContacts(north, some), 200);
  for (const c of [dev, cam]) await c.page.goto(link("company", berg));
  await look();
  await edit("company", berg, "location", "Turku");
  await same("alex set the location to Turku");
  await edit(undefined, some[3]!.id, "location", "Bergen");
  // Nothing goes from under whoever reads the last one when two come in above.
  assert.equal((await same("alex set the location of Zed 3 to Bergen")).length, 27);
  // It says how many there are: 27 of 33 are on the page.
  const more = dev.page.getByRole("button", { name: /^Show older/ });
  assert.equal(await more.innerText(), "Show older, 6 more");
  await more.press("Enter");
  await list(dev).getByText("added this company").waitFor();
  assert.equal((await says(dev)).length, 33);
  // The older ones stay when something new comes.
  await edit("company", berg, "description", "Boats");
  await list(dev).getByText("Boats").waitFor();
  assert.equal((await says(dev)).length, 34);
  await dev.button("More about location").press("Enter");
  await dev.says(/^Filled in by alex/);
  await dev.page.keyboard.press("Escape");
  // Nobody needs them in the table any more.
  await expect(
    await saveContacts(
      north,
      some.map(({ id }) => ({ id, trash: true })),
    ),
    200,
  );
}

/** Everything of one record: two people have its page open, and each sees the other. */
async function pageOfARecord(
  north: Place,
  south: Place,
  address: string,
  id: string,
  {
    dev,
    cam,
  }: Record<"dev" | "cam", Awaited<ReturnType<typeof visit>> & ReturnType<typeof driver>>,
) {
  const both = [dev, cam];
  const title = (c: typeof dev) => c.page.locator("#sheet h2");
  const link = (kind: string, id: string) => `${address}?page=record-${kind}-${id}`;
  await dev.select(id);
  await dev.page.keyboard.press("Space");
  const beside = dev.page
    .getByRole("complementary", { name: "Idalia" })
    .or(dev.page.locator("[data-peek]"));
  await beside.getByText(/^\d of \d in Contacts$/).waitFor();
  await dev.button("Open the full page").press("Enter");
  await dev.page.getByRole("grid").waitFor({ state: "detached" });
  // The other one has the link.
  await cam.page.goto(link("contact", id));
  const place = async (c: typeof dev, change: string, text: string) => {
    await c.button(`Change ${change}`).press("Enter");
    await c.page.keyboard.press("ControlOrMeta+a");
    await c.page.keyboard.type(text);
    await c.page.keyboard.press("Enter");
  };
  await place(dev, "name", "Ida Page");
  await cam.page.getByRole("tab", { name: "Ida Page" }).waitFor();
  await title(cam).getByText("Ida Page", { exact: true }).waitFor();
  // Several addresses, and another main one.
  await dev.button("More about email").press("Enter");
  await dev.button("Add another email address").press("Enter");
  await dev.page.keyboard.type("ida@second.example");
  await dev.page.keyboard.press("Enter");
  await cam.button("More about ida@second.example").press("Enter");
  await cam.page.getByRole("menuitem", { name: "Make it the main one" }).press("Enter");
  await dev.button("More about ida@falk.example").press("Enter");
  await dev.page.getByRole("menuitem", { name: "Remove" }).press("Enter");
  await cam.page.getByText("ida@falk.example").waitFor({ state: "detached" });
  const saved = async () => (await contactsOf(north)).records.find((one) => one.id === id);
  for (let waited = 0; (await saved())?.main_email !== "ida@second.example"; waited += 25) {
    assert(waited < 5000, "The other address is not the main one");
    await delay(25);
  }
  await activityOf(north, link, id, { dev, cam });
  await dev.button("Home").press("Enter");
  const recent = dev.page.getByRole("region", { name: "Recently visited" });
  await renameContact(north, id, "Idalia");
  await recent.getByText("Idalia Page", { exact: true }).waitFor();

  // A record of another workspace, one of another kind and one that never was are the same.
  const theirs = crypto.randomUUID();
  await expect(await saveContacts(south, [{ id: theirs, add: { first_name: "Secret" } }]), 200);
  const answers = new Set<string>();
  for (const [kind, other] of [
    ["contact", crypto.randomUUID()],
    ["contact", theirs],
    ["company", id],
  ] as const) {
    await cam.page.goto(link(kind, other));
    await cam.page.getByRole("heading", { name: "Page unavailable" }).waitFor();
    answers.add((await cam.page.locator("main").innerText()).replace("company", "contact"));
  }
  assert.equal(answers.size, 1, [...answers].join("\n---\n"));
  for (const c of both) await c.open();
}

/** Dev looks for some of the contacts, and the tab keeps that until a reload. */
async function lookingFor(north: Place, dev: Person, ida: string) {
  const { page } = dev;
  const search = page.getByRole("searchbox", { name: "Search contacts" });
  const chosen = page.getByRole("toolbar", { name: "Selected rows" });
  const all = (await contactsOf(north)).count;
  // Two rows are ticked. A search goes to the cells that say it, and leaves them ticked.
  await page.getByRole("grid").press("ArrowDown");
  for (const key of ["ControlOrMeta+ArrowUp", "x", "ArrowDown", "x"])
    await page.keyboard.press(key);
  await chosen.getByText("2 selected").waitFor();
  await page.keyboard.press("ControlOrMeta+f");
  await page.keyboard.type("wen");
  await page
    .getByRole("search")
    .getByText(/^1 of \d$/)
    .waitFor();
  await dev.counts(all);
  assert.equal(await chosen.count(), 1);
  // Once it leaves out the other rows, nobody sees which ones are ticked.
  await dev.button("Show only these rows").press("Enter");
  await dev.counts(1);
  assert.equal(await chosen.count(), 0, "Rows that nobody sees are still selected");
  // Whom somebody adds opens at once, also where the search has no place for them.
  await dev.adds();
  await page.getByRole("textbox", { name: "Name or email address" }).last().fill("Quill Hidden");
  await page.keyboard.press("Enter");
  const added = page.getByRole("complementary", { name: "Quill Hidden" });
  await added.waitFor();
  await page.keyboard.press("Escape");
  await added.waitFor({ state: "detached" });
  await dev.counts(1);
  // Another page and back finds the same search.
  await dev.button("Home").press("Enter");
  await dev.open();
  assert.equal(await search.inputValue(), "wen");
  await dev.counts(1);
  await search.press("Escape");
  await dev.counts(all + 1);
  // A condition, and then a search as well.
  await page.keyboard.press("/");
  await page.getByRole("combobox", { name: "Filter by" }).fill("Location");
  await page
    .getByRole("option", { name: "Location" })
    .and(page.locator("[data-highlighted]"))
    .waitFor();
  await page.keyboard.press("Enter");
  await page.getByRole("textbox", { name: "Location" }).fill("oslo");
  await page.keyboard.press("Escape");
  await dev.counts(1);
  await dev.stand([ida]);
  await page.keyboard.press("ControlOrMeta+f");
  await page.keyboard.type("nobody at all");
  await page.getByRole("search").getByText("Nothing", { exact: true }).waitFor();
  await dev.button("Show only these rows").press("Enter");
  await dev.says("Nothing matches “nobody at all”.");
  await dev.button("Clear the search").press("Enter");
  await dev.counts(1);
  await page.reload();
  await dev.open();
  await dev.counts(all + 1);
  assert.equal(await page.getByRole("list", { name: "Filters" }).count(), 0);
  // Search everywhere has no contacts, and leads to the table that looks for them: over what the
  // table looks for now, and in a tab of its own.
  const everywhere = page.getByRole("combobox", { name: "Search", exact: true });
  for (const [text, enter] of [
    ["wen", "Enter"],
    ["quill", "ControlOrMeta+Enter"],
  ] as const) {
    await page.keyboard.press("ControlOrMeta+k");
    await everywhere.fill(` ${text} `);
    await page
      .getByRole("option", { name: `Search contacts for “${text}”`, selected: true })
      .waitFor();
    await everywhere.press(enter);
    await everywhere.waitFor({ state: "detached" });
    await dev.counts(1);
    assert.equal(await search.inputValue(), text);
  }
  const kept = await page.evaluate(() => JSON.stringify(localStorage) + location.href);
  assert(!/quill/i.test(kept), "The device keeps what somebody searched for");
  await page.keyboard.press("ControlOrMeta+k");
  await everywhere.press("Escape");
  await everywhere.waitFor({ state: "detached" });
  await page
    .getByRole("button", { name: /^Close (Contacts|Companies)/ })
    .last()
    .press("Enter");
  await dev.counts(1);
  await search.press("Escape");
  await dev.counts(all + 1);
  // The search leaves its cell selected, and until they let go of it the count waits.
  await page.keyboard.press("Escape");
  await page.getByRole("gridcell", { selected: true }).first().waitFor({ state: "detached" });
  const quill = (await contactsOf(north)).records.find(({ name }) => name === "Quill Hidden")!;
  await expect(await saveContacts(north, [{ id: quill.id, trash: true }]), 200);
  await dev.counts(all);
}

/** Rows go to the trash and come back as one, and the others stay where they are meanwhile. */
async function deletingInTheTable(north: Place, { dev, cam }: Record<"dev" | "cam", Person>) {
  const before = (await contactsOf(north)).count;
  const ids = Array.from({ length: 5 }, () => crypto.randomUUID());
  const adding = ids.map((id, at) => ({ id, add: { first_name: `Aa ${String(at)}` } }));
  await expect(await saveContacts(north, adding), 200);
  const [one, two, three, four, five] = ids as [string, string, string, string, string];
  for (const c of [dev, cam]) await c.stand(ids);
  const ticked = (c: Person) => c.page.getByRole("toolbar", { name: "Selected rows" });
  // Cam wants to do something with two of them.
  await cam.select(two);
  for (const key of ["x", "ArrowDown", "ArrowDown", "ArrowDown", "x"])
    await cam.page.keyboard.press(key);
  await ticked(cam).getByText("2 selected").waitFor();
  await dev.select(two);
  for (const key of ["x", "ArrowDown", "x", "ArrowDown", "x"]) await dev.page.keyboard.press(key);
  await ticked(dev).getByText("3 selected").waitFor();
  await ticked(dev).getByRole("button", { name: "Delete" }).press("Enter");
  await dev.page.getByRole("dialog", { name: "3 contacts are in the trash" }).waitFor();
  await dev.stand([one, five]);
  await dev.counts(before + 2);
  await ticked(dev).waitFor({ state: "detached" });
  // One of those that Cam selected is gone, and nothing else moves for Cam.
  await ticked(cam).getByText("1 selected").waitFor();
  await cam.stand(ids);
  const history = async () => {
    const answer = await north.send("records/history", { workspace: north.context });
    const { entries } = JSON.parse(await expect(answer, 200)) as {
      entries: { entry: string; count: number; what?: string }[];
    };
    return entries.slice(0, 2).map(({ entry, count }) => [entry, count]);
  };
  assert.deepEqual((await history())[0], ["save", 3], "They did not go as one change");
  const isStill = async () => {
    // Long enough for the list to run again.
    await delay(2500);
    assert.equal(await dev.button("Update rows").count(), 0, "The rows are not those of now");
  };
  await isStill();
  await dev.page.getByRole("grid").focus();
  await dev.page.keyboard.press("ControlOrMeta+z");
  await dev.page.getByRole("dialog", { name: "3 contacts are back" }).waitFor();
  await dev.stand(ids);
  await dev.counts(before + 5);
  assert.deepEqual(await history(), [
    ["save", 3],
    ["save", 3],
  ]);
  await isStill();

  // One field of three of them. Taking it back keeps what Cam said of one since.
  await dev.select(two);
  for (const key of ["x", "ArrowDown", "x", "ArrowDown", "x"]) await dev.page.keyboard.press(key);
  await ticked(dev).getByRole("button", { name: "Edit a field" }).press("Enter");
  await dev.page.getByRole("combobox", { name: "Which field" }).waitFor();
  await dev.page.keyboard.type("phone");
  await dev.page.keyboard.press("Enter");
  const editor = dev.page.getByRole("dialog", { name: "Edit a field" });
  await editor.getByText("Phone of 3 contacts").waitFor();
  await dev.page.keyboard.type("+44 20 7946 0011");
  await dev.page.keyboard.press("Enter");
  await dev.page.getByRole("dialog", { name: "Phone changed for 3 contacts" }).waitFor();
  await cam.shows(three, "+44 20 7946 0011", "main_phone");
  await cam.edit(three, "+44 20 7946 0022", "main_phone");
  await dev.shows(three, "+44 20 7946 0022", "main_phone");
  await dev.page.keyboard.press("ControlOrMeta+z");
  await dev.page
    .getByRole("dialog", { name: /^Undone: phone changed for 3 contacts, but/ })
    .waitFor();
  for (const c of [dev, cam]) {
    await c.shows(three, "+44 20 7946 0022", "main_phone");
    for (const id of [two, four])
      await c.cell(id, "main_phone").getByText("7946").waitFor({ state: "detached" });
  }
  await dev.page.getByRole("grid").press("Escape");
  await dev.page.getByRole("grid").press("Escape");

  // One of them, from its menu. Taking back a name moves no row either.
  await dev.edit(one, "Zz 0");
  await dev.select(four);
  await dev.page.keyboard.press("Shift+F10");
  await dev.page.getByRole("menuitem", { name: "Delete" }).press("Enter");
  await dev.page.getByRole("dialog", { name: "Aa 3 is in the trash" }).waitFor();
  await dev.stand([one, two, three, five]);
  await dev.page.keyboard.press("ControlOrMeta+z");
  await dev.stand(ids);
  await dev.page.keyboard.press("ControlOrMeta+z");
  await dev.shows(one, "Aa 0");
  await dev.stand(ids);
  await cam.page.keyboard.press("Escape");
  await cam.page.keyboard.press("Escape");
  await expect(
    await saveContacts(
      north,
      ids.map((id) => ({ id, trash: true })),
    ),
    200,
  );
  // Both changed something here, so for them they stay until then.
  for (const c of [dev, cam]) {
    await c.page.getByRole("grid").press("Escape");
    await c.button("Update rows").click();
    await c.counts(before);
  }
}

/**
 * Two people name the same new company in the same moment. There is one of it, both contacts are
 * there, and an undo takes back only what the other one does not use.
 */
async function namingANewCompany(
  north: Place,
  people: Record<"dev" | "cam", Person>,
  contacts: Record<"dev" | "cam", string>,
) {
  const column = "main_company";
  const both = (["dev", "cam"] as const).map((who) => ({ c: people[who], id: contacts[who] }));
  await Promise.all(
    both.map(async ({ c, id }) => {
      await c.select(id, column);
      await c.page.keyboard.type("Quay North");
      await c.page.getByRole("option", { name: "New company “Quay North”" }).waitFor();
    }),
  );
  await Promise.all(both.map(({ c }) => c.page.keyboard.press("Enter")));
  for (const { c } of both)
    await Promise.all(both.map(({ id }) => c.shows(id, "Quay North", column)));
  const named = async () =>
    (await contactsOf(north)).linked.filter(({ name }) => name === "Quay North").length;
  assert.equal(await named(), 1, "There are two of the same company");
  const { dev } = people;
  await dev.page.keyboard.press("ControlOrMeta+z");
  await dev.page.getByText(/^Undone: changed the company/).waitFor();
  await Promise.all(both.map(({ c }) => c.shows(contacts.cam, "Quay North", column)));
  assert.equal(await named(), 1, "The company went although the other contact is there");
  // Rows that somebody changed hold still, and those of a new page do not.
  // The column of the cell is remembered, and in the one with the names a letter is a command.
  for (const { c, id } of both) {
    await c.select(id);
    await c.page.reload();
    await c.open();
  }
}

/** Somebody is added once, also when the answer is lost, and not when they are there already. */
async function addingAContact(
  north: Place,
  dev: Awaited<ReturnType<typeof visit>> & ReturnType<typeof driver>,
) {
  type Saves = { records: { id: string }[] };
  const before = (await contactsOf(north)).count;
  const line = (name: string) => dev.page.getByRole("textbox", { name, exact: true });
  const who = line("Name or email address");
  await dev.adds();
  await who.fill("Wen Unlike");
  await dev.button("Add contact").waitFor();
  await who.fill("ida typed");
  await dev.says("Might be the same");
  await dev.button("Add anyway").waitFor();
  await who.fill("aaron@fjord.example");
  await dev.says("aaron@fjord.example, Fjord, a new company");
  await line("Job title").fill("Adviser");
  // The instance saves it, and nobody hears.
  const saves: string[] = [];
  await dev.page.route("**/records/save", async (route) => {
    saves.push(route.request().postData()!);
    const response = await route.fetch();
    if (saves.length === 1) await route.abort();
    else await route.fulfill({ response });
  });
  await line("Job title").press("Enter");
  await dev.says("Could not confirm that this was saved. Try again. Nobody is added twice.");
  await dev.button("Try again").press("Enter");
  await dev.page.getByText("Aaron is added").waitFor();
  assert.equal(saves.length, 2);
  assert.equal(saves[0], saves[1], "It asked for something else than before");

  await dev.adds();
  await who.fill("AARON@fjord.example");
  await dev.says("Already here");
  assert.equal(await dev.button("Add contact").count(), 0, "The same address can be added again");
  await who.fill("Abel Lund");
  await line("Email").fill("abel@fjord.example");
  await dev.says("abel@fjord.example, Fjord");
  await line("Email").press("Enter");
  await dev.page.getByText("Abel Lund is added").waitFor();
  await dev.page.unroute("**/records/save");
  assert.equal((await contactsOf(north)).count, before + 2);
  const ids = saves.slice(1).map((save) => (JSON.parse(save) as Saves).records.at(-1)!.id);
  const read = await expect(
    await north.send("records/read", { workspace: north.context, ids }),
    200,
  );
  const { records } = JSON.parse(read) as {
    records: { id: string; companies: { id: string; job_title?: string }[] }[];
  };
  const [aaron, abel] = ids.map((id) => records.find((one) => one.id === id));
  assert.equal(aaron?.companies[0]?.job_title, "Adviser");
  assert.equal(abel?.companies[0]?.id, aaron.companies[0]?.id);

  // They stand where the order puts them, and no reload brings them elsewhere.
  await dev.counts(before + 2);
  const all = (await contactsOf(north)).records.map(({ id }) => id);
  await dev.stand(all.slice(0, 10));
  // The new one is open beside the table, and the arrows go on from there.
  const isBeside = (id: string) => dev.page.waitForURL((url) => url.search.endsWith(id));
  await isBeside(ids[1]!);
  await dev.page.keyboard.press("ArrowDown");
  await isBeside(all[all.indexOf(ids[1]!) + 1]!);

  // Somebody in the trash is named and does not keep their address.
  await expect(await saveContacts(north, [{ id: ids[0]!, trash: true }]), 200);
  await dev.adds();
  await who.fill("aaron@fjord.example");
  await dev.says("Is in the trash");
  await dev.button("Bring back Aaron").press("Enter");
  await who.waitFor({ state: "detached" });
  await dev.page.getByText("Aaron is back").waitFor();
  assert.equal((await contactsOf(north)).count, before + 2);
  await dev.counts(before + 2);
  await expect(await saveContacts(north, [{ id: ids[0]!, trash: true }]), 200);
  await dev.adds();
  await who.fill("aaron@fjord.example");
  await dev.says("Is in the trash");
  await dev.button("Add anyway").press("Enter");
  // The message about the first one can still be there. The window goes once it is saved.
  await who.waitFor({ state: "detached" });

  // Whoever is on the page of a company adds to its contacts, also while a message is there.
  const company = abel.companies[0]!.id;
  await dev.page.goto(`${dev.page.url().split("?")[0]}?page=record-company-${company}`);
  const tab = dev.page.getByRole("tab", { name: /^Contacts/ });
  await tab.getByText("2", { exact: true }).waitFor();
  await tab.press("Enter");
  const contacts = dev.page.getByRole("list", { name: "Contacts" });
  await dev.button("New contact").waitFor();
  await dev.page.keyboard.press("n");
  await who.press("Escape");
  await who.waitFor({ state: "detached" });
  await tab.and(dev.page.locator(":focus")).waitFor();
  const beside = (name: string) => dev.page.getByRole("complementary", { name });
  for (const name of ["Zed Fjord", "Yan Fjord"]) {
    await dev.button("New contact").waitFor();
    await dev.page.keyboard.press("n");
    await who.fill(name);
    await line("Job title").fill("Skipper");
    await line("Job title").press("Enter");
    await contacts.getByRole("listitem").getByText(name).waitFor();
    await who.waitFor({ state: "detached" });
    // It opens over the page of the company, which has the keys again once it is closed.
    await beside(name).waitFor();
    await dev.page.keyboard.press("Escape");
    await beside(name).waitFor({ state: "detached" });
  }
  const names = async () =>
    (await contacts.getByRole("listitem").allInnerTexts()).map((it) => it.split("\n").slice(1));
  assert.deepEqual(await names(), [
    ["Aaron", "aaron@fjord.example"],
    ["Abel Lund", "abel@fjord.example"],
    ["Yan Fjord", "Skipper"],
    ["Zed Fjord", "Skipper"],
  ]);
  await contacts.getByRole("link", { name: "Abel Lund" }).press("Enter");
  await dev.says("2 of 4 in Fjord");
  await dev.page.keyboard.press("j");
  await dev.says("3 of 4 in Fjord");
  // One step back is the page of the company, with the same part and the keyboard on the same line.
  await dev.page.keyboard.press("Escape");
  await contacts.getByRole("link", { name: "Abel Lund" }).and(dev.page.locator(":focus")).waitFor();
  await dev.open();
}

/**
 * Three people and the agent of one of them work in the same contacts. Everyone sees the others,
 * and whatever is not saved stays with the person who typed it.
 */
export async function browserContacts(database: Postgres, browser: Browser) {
  const { running, instance_id } = await seedTeam(database, "contacts");
  const { url } = running;
  const origin = await webOrigin("127.0.0.1", url);
  const wide = { width: 1200, height: 768 };
  const alex = await signIn(url, instance_id, "alex");
  const north = await alex.enter("North");
  const { workspace_id } = north.context;
  const address = `${origin}/instances/${instance_id}/workspaces/${workspace_id}`;
  const [dev, cam] = await Promise.all(
    ["dev", "cam"].map(async (username) => {
      const visitor = await visit(browser, address, "North", username, wide);
      return { ...visitor, ...driver(visitor.page) };
    }),
  );
  assert(dev && cam);
  await dev.button("CRM").press("Enter");
  await dev.says("No companies yet");
  await dev.button(/^Contacts/).press("Enter");
  await dev.says("No contacts yet");

  // The first one appears by itself.
  const [ida, wen, bea] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  const adding = (id: string, first_name: string, email: string) => ({
    ...{ id, add: { first_name, emails: [email], main_email: email } },
  });
  await expect(await saveContacts(north, [adding(ida, "Ida", "ida@falk.example")]), 200);
  await dev.shows(ida, "Ida");
  await dev.counts(1);
  const others = [adding(wen, "Wen", "wen@li.example"), adding(bea, "Bea", "bea@long.example")];
  await expect(await saveContacts(north, others), 200);
  await dev.counts(3);
  await cam.open();
  assert.deepEqual(await cam.page.evaluate(table), asTable(await contactsOf(north), 3));

  // Everyone sees the others soon.
  const soon = 1500;
  const program = await connected(url, alex, "Helper");
  const agent = await program.connect();
  const record = async (name: string, given: object) => {
    const { isError, structuredContent } = await agent.callTool({
      name,
      arguments: { ...given },
    });
    assert(!isError, JSON.stringify(structuredContent));
  };
  const changing = (id: string, name: string) =>
    record("record_edit", { records: [{ id, set: { name } }], workspace: "North" });
  await dev.edit(ida, "Ida Storm");
  await promptly(cam.shows(ida, "Ida Storm"), "Dev’s change", soon);
  await cam.edit(wen, "li@wen.example", "main_email");
  await promptly(dev.shows(wen, "li@wen.example", "main_email"), "Cam’s change", soon);
  await changing(bea, "Bea Holm");
  await promptly(
    Promise.all([dev, cam].map((c) => c.shows(bea, "Bea Holm"))),
    "The change of the agent",
    soon,
  );

  // The rows stay as Dev left them, whoever changes them, until Dev asks for the order of now.
  await dev.edit(ida, "Zed Storm");
  await dev.page.keyboard.press("Escape");
  // Cam changed something too, and has the order of now from here on.
  await cam.page.keyboard.press("Escape");
  await cam.button("Update rows").click();
  await cam.stand([bea, wen, ida]);
  await changing(bea, "Yara Holm");
  await cam.stand([wen, bea, ida]);
  await dev.shows(bea, "Yara Holm");
  await dev.button("Update rows").waitFor();
  await dev.stand([bea, ida, wen]);
  await dev.button("Update rows").click();
  await dev.stand([wen, bea, ida]);
  assert.equal(await dev.button("Update rows").count(), 0, "It has nothing more to do");
  await changing(ida, "Ida Storm");
  await changing(bea, "Bea Holm");
  await dev.stand([bea, ida, wen]);

  // Somebody else changes what Dev types in. Both values are there, and Dev goes on typing.
  await dev.type(ida, "Ida Lund");
  await cam.edit(ida, "Ida Berg");
  await dev.says("cam changed this to Ida Berg");
  await dev.page.keyboard.type("gren");
  await dev.shows(ida, "Ida Lundgren");
  // It stays when they leave the cell and the page, until they choose.
  await dev.page.keyboard.press("Enter");
  await dev.button("Home").press("Enter");
  await dev.open();
  await cam.shows(ida, "Ida Berg");
  await dev.button("Ida Berg, contact").press("Enter");
  await dev.says("cam changed this to Ida Berg");
  await dev.answer("Keep mine");
  await cam.shows(ida, "Ida Lundgren");
  // An agent is named with its person.
  await cam.type(bea, "Bea Lind");
  await changing(bea, "Bea Moss");
  await cam.says("Helper for alex changed this to Bea Moss");
  await cam.answer("Use saved");
  await cam.shows(bea, "Bea Moss");
  assert.equal(await cam.button("Use saved").count(), 0, "The question stayed");
  await agent.close();
  await program.close();

  // What cannot be saved says why, with the contact that has the address.
  await cam.edit(bea, "li@wen.example", "main_email");
  await cam.button("Bea Moss, email").press("Enter");
  await cam.says("Wen has this already.");
  await cam.answer("Discard");
  await cam.shows(bea, "bea@long.example", "main_email");

  // Without a connection the text stays, and it is saved once there is one again.
  await cam.context.setOffline(true);
  await cam.edit(wen, "Wen Offline");
  await dev.edit(bea, "Bea Meanwhile");
  await cam.button("Wen, contact").waitFor();
  await cam.button(/, account menu$/).press("Enter");
  await cam.says(/^1 change may not be saved/);
  await cam.page.keyboard.press("Escape");
  await cam.context.setOffline(false);
  await dev.shows(wen, "Wen Offline");
  await cam.shows(bea, "Bea Meanwhile");
  await cam.button("Wen Offline, contact").waitFor({ state: "detached" });

  // Nobody hears that it was saved. It is asked again and happens once.
  let lost = 0;
  await cam.page.route("**/records/save", async (route) => {
    await route.fetch();
    lost++;
    await route.abort();
    await cam.page.unroute("**/records/save");
  });
  await cam.edit(wen, "Wen Once");
  await dev.shows(wen, "Wen Once");
  const history = await north.send("records/history", { workspace: north.context, id: wen });
  const { entries } = JSON.parse(await expect(history, 200)) as {
    entries: { fields: { after: string }[] }[];
  };
  const once = entries.filter((e) => e.fields.some(({ after }) => after === "Once"));
  assert.deepEqual([lost, once.length], [1, 1]);

  await pageOfARecord(north, await alex.enter("South"), address, ida, { dev, cam });
  await namingANewCompany(north, { dev, cam }, { dev: bea, cam: wen });
  await lookingFor(north, dev, ida);
  await deletingInTheTable(north, { dev, cam });

  // An import of hundreds is one piece of news. A page reads what is in sight and no more.
  const read: number[] = [];
  dev.page.on("request", (request) => {
    if (request.url().endsWith("/records/read"))
      read.push((request.postDataJSON() as { ids: string[] }).ids.length);
  });
  await saveContacts(north, [
    { id: ida, edit: [{ field: "last_name", saw: "Page", want: "Imported" }] },
    ...Array.from({ length: 300 }, (_, i) => ({
      ...{ id: crypto.randomUUID(), add: { first_name: `Z ${String(i).padStart(3, "0")}` } },
    })),
  ]).then((response) => expect(response, 200));
  await dev.shows(ida, "Idalia Imported");
  // The order and the count wait until nobody has a cell under their hands.
  assert.equal((await dev.page.evaluate(table)).count, 3);
  await dev.page.getByRole("grid").press("Escape");
  await dev.counts(303);
  await dev.page.getByRole("grid").press("ArrowDown");
  for (let i = 0; i < 60; i++) await dev.page.keyboard.press("ArrowDown");
  await dev.page.getByText("Z 058", { exact: true }).waitFor();
  const inSight = (await dev.page.evaluate(table)).rows.length;
  assert(inSight < 80, `${String(inSight)} rows are drawn`);
  assert(Math.max(0, ...read) <= inSight, `It read ${read.join()} contacts at once`);
  await wayBack(dev.page, "Contacts");
  await dev.button(/^Companies/).press("Enter");
  await dev.page.getByRole("grid", { name: "Companies" }).press("ArrowDown");
  await dev.page.keyboard.press("ArrowDown");
  await wayBack(dev.page, "Companies");
  await dev.open();

  // The instance goes back to a copy. The page says so, shows what there is now, and leaves
  // what Cam had typed with Cam.
  await dev.page.getByRole("grid").press("Escape");
  await dev.page.locator('[role="grid"]').evaluate((grid) => (grid.scrollTop = 0));
  const copies = recordCopies(workspace_id, "contacts_kept");
  database.sql(copies.copy("then"));
  await renameContact(north, bea, "Lost");
  for (const c of [dev, cam]) await c.shows(bea, "Lost Meanwhile");
  await cam.context.setOffline(true);
  await cam.edit(ida, "Ida Typed");
  await cam.button("Idalia Imported, contact").waitFor();
  database.sql(`SET session_replication_role=replica; BEGIN; ${copies.restore("then")} COMMIT`);
  await renameContact(north, wen, "Anew");
  await cam.context.setOffline(false);
  for (const c of [dev, cam]) {
    await c.page.getByRole("region", { name: "Restored workspace" }).waitFor();
    await c.shows(bea, "Bea Meanwhile");
    await c.shows(wen, "Anew Once");
  }
  await dev.shows(ida, "Idalia Imported");
  await cam.shows(ida, "Ida Typed");
  await cam.button("Idalia Imported, contact").press("Enter");
  await cam.says("The workspace was restored. This is Idalia Imported again.");
  await cam.answer("Keep mine");
  await dev.shows(ida, "Ida Typed");

  // Whoever may only read has no way to begin.
  database.sql(`UPDATE memberships SET role='viewer' WHERE id IN (SELECT m.id FROM memberships m
    JOIN accounts a ON a.id=m.account_id WHERE a.username='cam' AND m.workspace_id='${workspace_id}')`);
  await cam.page.reload();
  await cam.page.getByRole("grid").waitFor();
  await cam.cell(wen).dblclick();
  await cam.page.keyboard.press("Enter");
  assert.equal(await cam.input.count(), 0, "A Viewer can type");
  assert.equal(await cam.button(/^New c/).count(), 0, "A Viewer can add");
  assert.equal(await cam.page.getByRole("checkbox").count(), 0, "A Viewer can select rows");
  await addingAContact(north, dev);

  // After a sleep the table catches up at once.
  await setVisible(dev.page, false);
  await renameContact(north, wen, "Awake");
  await delay(300);
  await setVisible(dev.page, true);
  await dev.shows(wen, "Awake Once");
  await Promise.all([dev, cam].map((c) => c.context.close()));
  await running.stop();
}

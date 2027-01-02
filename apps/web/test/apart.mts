import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import type { Browser, Page } from "playwright";

import { edit, remove } from "./block-edits.mts";
import { add, added, sales, visit, type Block, type Place } from "./blocks.mts";
import {
  asTable,
  contactsOf,
  driver,
  openTrash,
  saveContacts,
  table,
  type Contacts,
} from "./contacts.mts";
import { look } from "./converge/page.mts";
import { deviceOf } from "./device.mts";
import { rename as renameWorkspace } from "./workspace-name.mts";
import { invitee, inviter } from "./invitations.mts";
import { expectedRail, readAll as read } from "./saved.mts";
import { launch, post, stopPreviews, webOrigin } from "./support.mts";
import { expect, seedTeam, signIn } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

/**
 * Two instances with people and businesses of the same names. Everyone works at once, and
 * after each step every client shows what its own person may see and nothing else: in the
 * rail, in the contacts, in Recent changes, in the trash, among the members, on the page, in the tabs, in Search and on Home, in what the instance answers when
 * it is asked directly, and in whatever the browser received or kept.
 *
 * Whoever builds the next kind of block adds its views to `sees` and its requests to
 * `asks`. The rest stays.
 */
const steps = [
  "start",
  "rename",
  "new name",
  "contacts",
  "erase",
  "own rail",
  "own blocks",
  "shared block",
  "switch",
  "revoke",
  "rejoin",
  "another account",
  "one instance away",
  "new password",
] as const;
export type Step = (typeof steps)[number];
type Report = {
  check: "apart";
  outcome: "passed" | "failed";
  step: Step;
  reason?: string;
  ms: number;
};

type Side = "here" | "there";
const wide = { width: 1200, height: 768 };
const small = { width: 430, height: 800 };
/** Every business has these contacts, with the same IDs and the same addresses. */
const ida = crypto.randomUUID();
const wen = crypto.randomUUID();
/** This one is in the trash of each. */
const gone = crypto.randomUUID();
const inTrash = async (place: Place) =>
  JSON.parse(
    await expect(
      await place.send("records/list", { workspace: place.context, kind: "contact", trash: true }),
      200,
    ),
  ) as Contacts;
/** Where the blocks of one business lead. No other one may ever learn of it. */
const hostOf = (side: Side, business: string) => `${business.toLowerCase()}-${side}.example`;

export async function apart(
  here: Postgres,
  there: Postgres,
  browser: Browser,
  /** Break something as a step starts, to prove that the journey notices. */
  before: Partial<Record<Step, (here: Postgres) => void>> = {},
): Promise<Report> {
  const started = performance.now();
  let step: Step = "start";
  const pages: Page[] = [];
  const servers: { stop: () => Promise<void> }[] = [];
  try {
    const sides = {} as Record<Side, Awaited<ReturnType<typeof side>>>;
    async function side(name: Side, database: Postgres, hostname: string) {
      const { running, instance_id } = await seedTeam(database, "apart-" + crypto.randomUUID());
      servers.push(running);
      const alex = await signIn(running.url, instance_id, "alex");
      // Dev works only in North and Bea only in South, and their addresses say so.
      for (const [username, business] of Object.entries({ dev: "North", bea: "South" }))
        database.sql(`UPDATE accounts SET email = '${username}@${hostOf(name, business)}'
          WHERE username = '${username}'`);
      const blocks: Record<string, Block[]> = {};
      const places: Record<string, Place> = {};
      for (const business of ["North", "South"]) {
        const place = (places[business] = await alex.enter(business));
        blocks[business] = [];
        for (const [i, one] of ["Sales", "Mail", "Docs"].entries()) {
          const destination = `https://${hostOf(name, business)}/${String(i)}`;
          blocks[business].push(
            (await added(await add(place, { ...sales, name: one, destination }))).block,
          );
        }
        // Each has another last name, and one more that only this business has.
        const last_name = hostOf(name, business);
        const contacts = Object.entries({ Ida: ida, Wen: wen, Only: crypto.randomUUID() });
        await expect(
          await saveContacts(
            place,
            contacts.map(([first_name, id]) => ({
              ...{ id, add: { first_name, last_name, emails: [`${first_name}@same.example`] } },
            })),
          ),
          200,
        );
        const deleted = { id: gone, add: { first_name: "Gone", last_name } };
        await expect(await saveContacts(place, [deleted]), 200);
        await expect(await saveContacts(place, [{ id: gone, trash: true }]), 200);
      }
      const origin = await webOrigin(hostname, running.url);
      return { name, database, running, instance_id, alex, blocks, places, origin };
    }
    sides.here = await side("here", here, "127.0.0.1");
    // Another site for the browser, although it is the same computer.
    sides.there = await side("there", there, "localhost");

    /** A person at one instance, with everything their browser hears. */
    async function client(
      who: string,
      username: string,
      at: Side,
      business: string,
      viewport = wide,
    ) {
      const { instance_id, origin, places, running } = sides[at];
      const address = (name: string) =>
        `${origin}/instances/${instance_id}/workspaces/${places[name]!.context.workspace_id}`;
      const heard: Promise<string>[] = [];
      const listening = Object.create(browser, {
        newContext: {
          value: async (options: Parameters<Browser["newContext"]>[0]) => {
            const context = await browser.newContext(options);
            context.on("response", (r) => {
              if (new URL(r.url()).pathname.startsWith("/api/"))
                heard.push(
                  r
                    .text()
                    .then((t) => t + JSON.stringify(r.headers()))
                    .catch(() => ""),
                );
            });
            return context;
          },
        },
      }) as Browser;
      const visitor = await visit(listening, address(business), business, username, viewport);
      const { page, context, button } = visitor;
      pages.push(page);
      const self = {
        ...visitor,
        contacts: driver(page),
        ...{ who, username, at, business, address, heard },
        account: await signIn(running.url, instance_id, username),
        device: await deviceOf(context, origin),
        /** The business in which they took a column out of their table. */
        hides: undefined as string | undefined,
        /** What must never have reached this browser. */
        never: [] as string[],
        tileOf: (id: string) => page.locator(`nav [data-drag="${id}"]:visible`),
        async drawer() {
          const open = button("Open navigation");
          if (viewport === small && (await open.isVisible())) await open.tap();
        },
        async open(id: string) {
          await self.drawer();
          await self.tileOf(id).press("Enter");
          await page.locator("#sheet p.font-mono").waitFor();
        },
        async enter(name: string) {
          await page.getByRole("button", { name: /, Switch workspace$/ }).press("Enter");
          await delay(100);
          await page.getByRole("menuitem", { name: new RegExp(`^${name} `) }).press("Enter");
          await page.getByRole("button", { name: `${name}, Switch workspace` }).waitFor();
          self.business = name;
        },
      };
      return self;
    }
    type Client = Awaited<ReturnType<typeof client>>;
    const north = sides.here.places["North"]!;
    const [desk, phone, cam, bea, away] = await Promise.all([
      client("Alex", "alex", "here", "North"),
      client("Alex’s phone", "alex", "here", "North", small),
      client("Cam", "cam", "here", "North"),
      client("Bea", "bea", "here", "South"),
      client("Alex elsewhere", "alex", "there", "North"),
    ]);
    const everyone = [desk, phone, cam, bea, away];
    const elsewhere = [hostOf("there", "North"), hostOf("there", "South"), sides.there.instance_id];
    for (const one of [desk, phone, cam]) one.never.push(...elsewhere);
    bea.never.push(...elsewhere, hostOf("here", "North"), north.context.workspace_id);
    away.never.push(hostOf("here", "North"), hostOf("here", "South"), sides.here.instance_id);

    /** The businesses in which that one was erased, by what their contacts are called. */
    const erased = new Set<string>();
    /** Recent changes and the trash say what happened in this business, and in no other. */
    async function seesChanges(c: Client, host: string) {
      const reads = (text: string, where: string) => {
        for (const secret of c.never)
          assert(!text.includes(secret), `${c.who} reads ${secret} in ${where}`);
        if (erased.has(host)) assert(!text.includes("Gone"), `${c.who} reads of Gone in ${where}`);
      };
      // Bea can only read there, and has no menu with the trash.
      if (c.username !== "bea") {
        const trash = await openTrash(c.page);
        await trash
          .getByText(erased.has(host) ? "Nothing is in the trash." : `Gone ${host}`)
          .first()
          .waitFor();
        reads(await trash.innerText(), "Trash");
        await trash.getByRole("button", { name: "Done" }).press("Enter");
        await trash.waitFor({ state: "detached" });
      }
      const sheet = c.page.locator("#sheet");
      await c.button("Recent changes").first().press("Enter");
      await sheet.getByText(host).first().waitFor();
      reads(await sheet.innerText(), "Recent changes");
      // Each business began with these. One of another business can name nobody that is known here.
      if (step === "start")
        assert.equal(await sheet.getByRole("listitem").count(), 3, `${c.who} has more changes`);
    }

    /** Every view of the workspace this client has open agrees with a fresh read by its person. */
    async function sees(c: Client) {
      const place = await c.account.enter(c.business);
      const fresh = await read(place);
      const rail = expectedRail(fresh);
      let shown = "";
      const wanted = JSON.stringify([fresh.workspace.name, rail]);
      for (let waited = 0; shown !== wanted; waited += 25) {
        assert(waited < 5000, `${c.who} sees ${shown} and not ${wanted}`);
        await c.drawer();
        const now = await c.page.evaluate(look);
        // A closed folder says how many blocks it has.
        shown = JSON.stringify([
          // A phone says it only on Home.
          now.workspace ?? fresh.workspace.name,
          now.rail.map(({ count, ...one }, i) =>
            count === rail[i]?.inside?.length && count !== undefined
              ? { ...one, inside: rail[i]!.inside }
              : one,
          ),
        ]);
        if (shown !== wanted) await delay(25);
      }
      const called = (await contactsOf(place)).records.map(({ name }) => name);
      const names = fresh.blocks.map((b) => b.name).toSorted();
      const personal = fresh.blocks.filter((b) => b.personal).length;
      const marks = await c.page.locator('nav [aria-label$=", personal"]:visible').count();
      assert.equal(marks, personal, `${c.who} sees ${String(marks)} personal blocks`);
      const { page: open, tabs } = await c.page.evaluate(look);
      const block = open && fresh.blocks.find((b) => b.destination === open.destination);
      if (open) assert.equal(open.name, block?.name, `${c.who} has another page open`);
      for (const tab of tabs)
        assert(
          ["Home", "Companies", "Contacts", ...names, ...called].includes(tab),
          `${c.who} has a tab ${tab}`,
        );
      await c.drawer();
      await c.contacts.open();
      const contacts = await contactsOf(place);
      const people = JSON.stringify(asTable(contacts, contacts.count, c.phone));
      const column = c.page.getByRole("columnheader", { name: "Owner" });
      for (let waited = 0; ; waited += 25) {
        const now = JSON.stringify(await c.page.evaluate(table));
        const isShown = (await column.count()) === 1;
        // A phone has no columns.
        if (now === people && (c.phone || isShown === (c.hides !== c.business))) break;
        assert(
          waited < 5000 || now === people,
          `${c.who} sees the contacts ${now} and not ${people}`,
        );
        assert(waited < 5000, `${c.who} has the columns of another table`);
        await delay(25);
      }
      // One contact has the same ID in every business.
      const own = contacts.records.find(({ id }) => id === ida)!.name;
      // The menu of a phone gives the keyboard back when it closes. A click waits for that.
      await c.contacts.link(ida).click();
      await c.page.locator("#sheet h2").getByText(own, { exact: true }).waitFor();
      if (c.phone) await c.button("Back").press("Enter");
      else await c.page.keyboard.press("Escape");
      await c.contacts.link(ida).waitFor();
      if (!c.phone) await seesChanges(c, own.split(" ").at(-1)!);
      if (block) await c.open(block.block_id);
      if (c.phone) return;
      const { button, page } = c;
      await button("Home").press("Enter");
      await page.getByRole("heading", { name: `Welcome back, ${c.username}` }).waitFor();
      if (block) {
        const recent = page.getByRole("region", { name: "Recently visited" }).getByRole("listitem");
        const cards = await recent.allInnerTexts();
        assert(cards.length > 0, `${c.who} has no recent places`);
        for (const card of cards)
          assert(
            ["Companies", "Contacts", "Recent changes", own, ...names].some((name) =>
              card.includes(name),
            ),
            `${c.who} visited ${card}`,
          );
      }
      await page.keyboard.press("Control+k");
      await page.getByRole("combobox").waitFor();
      const found = page.locator('[role="option"][id^="result-block-"] > span:nth-of-type(2)');
      assert.deepEqual(
        (await found.allInnerTexts()).toSorted(),
        names,
        `${c.who} finds something else`,
      );
      await page.keyboard.press("Escape");
      await page.getByRole("combobox").waitFor({ state: "detached" });
      if (block) await c.open(block.block_id);
    }

    /** What each instance answers this person about every business, whatever they send. */
    async function asks(c: Client) {
      const own = (await c.account.directory()).workspaces;
      for (const { name: at, places, running } of Object.values(sides))
        for (const { context } of Object.values(places)) {
          const { workspace_id } = context;
          const mine = c.at === at && own.find((w) => w.workspace_id === workspace_id);
          const memberships = new Set([context.membership_id, ...own.map((w) => w.membership_id)]);
          for (const membership_id of memberships) {
            const actor = c.account.actor;
            const workspace = { actor, workspace_id, membership_id };
            const [allowed, denied] = [
              mine && mine.membership_id === membership_id,
              c.at === at ? 403 : 401,
            ];
            for (const [request, body] of [
              ["blocks", { workspace, seen: [] }],
              [
                "blocks/changes",
                {
                  ...{ workspace, after: 0, seen: [{ position: 0, mark: workspace_id }] },
                  ...{ wait: false, records: { revision: 0, mark: workspace_id } },
                },
              ],
              ["open", workspace],
              ["members", workspace],
              ["crm/settings", workspace],
              ["records/list", { workspace, kind: "contact" }],
              ["records/ids", { workspace, kind: "contact" }],
              ["records/read", { workspace, ids: [ida, wen] }],
              ["records/list", { workspace, kind: "contact", trash: true }],
              ["records/history", { workspace, id: ida }],
              ["records/history", { workspace }],
              // Only someone who manages it may. For everyone else it is no different elsewhere.
              ...(mine && mine.membership_id === membership_id
                ? []
                : ([
                    [
                      "rename",
                      {
                        ...{ workspace, operation_id: crypto.randomUUID(), seen: [] },
                        ...{ version: 0, name: "Taken over" },
                      },
                    ],
                    [
                      "settings",
                      {
                        workspace,
                        from: { time_zone: "UTC", currency: "EUR" },
                        to: { time_zone: "UTC", currency: "CZK" },
                      },
                    ],
                    ["crm/settings/change", { workspace, creates_companies: false }],
                    [
                      "records/save",
                      {
                        ...{ workspace, operation_id: crypto.randomUUID() },
                        records: [{ kind: "contact", add: { first_name: "Taken over" } }],
                      },
                    ],
                    [
                      "records/undo",
                      { workspace, operation_id: crypto.randomUUID(), id: crypto.randomUUID() },
                    ],
                    [
                      "records/erase",
                      { workspace, operation_id: crypto.randomUUID(), ids: [gone] },
                    ],
                  ] as const)),
            ] as const) {
              const reply = await post(
                running.url,
                `workspaces/${workspace_id}/${request}`,
                body,
                c.account.cookie,
              );
              const text = await reply.text();
              const what = `${c.who} asked for ${request}`;
              if (allowed) assert.equal(reply.status, 200, what);
              else {
                assert.equal(reply.status, denied, `${what}, which is not theirs`);
                assert.deepEqual(JSON.parse(text), {
                  error: denied === 403 ? "forbidden" : "unauthorized",
                });
              }
            }
          }
        }
      if (!own.some((w) => w.name === c.business)) return;
      const place = await c.account.enter(c.business);
      // The members are those of this workspace, with their addresses.
      const members = JSON.parse(await expect(await place.list(), 200)) as {
        username: string;
        email: string | null;
      }[];
      const really = sides[c.at].database.sql(`SELECT coalesce(jsonb_agg(
          jsonb_build_array(a.username, a.email) ORDER BY a.username), '[]')
        FROM memberships m JOIN accounts a ON a.id = m.account_id
        WHERE m.workspace_id = '${place.context.workspace_id}'`);
      assert.deepEqual(
        members.map((m) => [m.username, m.email]).toSorted(([a], [b]) => (a! < b! ? -1 : 1)),
        JSON.parse(really),
        `${c.who} sees other members`,
      );
      // The news name whom the list has with their company, and nobody else.
      const point = { revision: 0, mark: place.context.workspace_id };
      const news = await place.send("blocks/changes", {
        ...{ workspace: place.context, after: 0, wait: false, records: point },
        seen: [{ position: 0, mark: place.context.workspace_id }],
      });
      const { records } = JSON.parse(await expect(news, 200)) as {
        records: { revision: number; changed: { id: string }[] };
      };
      const [list, trash] = [await contactsOf(place), await inTrash(place)];
      // One that was erased has an ID and nothing else.
      const known = new Set([
        gone,
        ...[list, trash].flatMap((one) => [...one.records, ...one.linked]).map(({ id }) => id),
      ]);
      assert.deepEqual(
        [records.revision, records.changed.map(({ id }) => id).toSorted()],
        [list.revision, [...known].toSorted()],
        `${c.who} hears of other contacts and companies`,
      );
    }

    /** Whatever arrived, is on the page or is kept in this browser. */
    async function received(c: Client) {
      const heard = await Promise.all(c.heard);
      assert(c.heard.length > 3, "Nothing was recorded");
      const all = {
        "an answer": heard.join("\\n"),
        "its page": await c.page.content(),
        "its storage": await c.device.everything(),
        "its tab": await c.page.evaluate(() => JSON.stringify(sessionStorage)),
      };
      for (const [where, text] of Object.entries(all))
        for (const secret of c.never)
          assert(!text.includes(secret), `${c.who} got ${secret} in ${where}`);
      // A tab and a recent place keep which record it is, and never what it is called.
      for (const where of ["its storage", "its tab"] as const) {
        const name = /(Ida|Mine|Theirs) /.exec(all[where]);
        assert(!name, `${c.who} keeps the name of a contact in ${where}`);
      }
    }
    async function enter(next: Step) {
      step = next;
      before[step]?.(here);
    }
    const ended = new Set<Client>();
    async function verify(...only: Client[]) {
      const all = only.length ? only : everyone;
      await Promise.all(all.filter((c) => !ended.has(c)).map(sees));
      await Promise.all(all.map(asks));
      await Promise.all(all.map(received));
    }
    const rename = async (at: Side, business: string, name: string) => {
      const { places, blocks } = sides[at];
      const { block } = await added(await edit(places[business]!, blocks[business]![0]!, { name }));
      blocks[business]![0] = block;
    };

    await enter("start");
    // Each looks at the members, so that their browser has them.
    for (const c of everyone) {
      await c.drawer();
      await c.button("Settings").press("Enter");
      await c.button("Workspace").press("Enter");
      const colleague = c.business === "North" ? "dev" : "bea";
      await c.page.getByText(`${colleague}@${hostOf(c.at, c.business)}`).waitFor();
      await c.page.keyboard.press("Escape");
      await c.page.getByRole("dialog").waitFor({ state: "detached" });
    }
    for (const c of everyone) await c.open(sides[c.at].blocks[c.business]![0]!.block_id);
    await verify();

    // The same block by name, in each of the four businesses. Only one of them changes.
    await enter("rename");
    await rename("here", "North", "Pipeline");
    for (const c of [bea, away]) c.never.push("Pipeline");
    await verify();

    // One North gets another name. The other instance keeps its own, and Bea learns nothing.
    await enter("new name");
    await expect(await renameWorkspace(north, "Harbour", 0), 200);
    for (const c of [desk, phone, cam]) c.business = "Harbour";
    for (const c of [bea, away]) c.never.push("Harbour");
    await verify();

    // The same contact by ID and address, in each of the four businesses. Cam and Alex change it in
    // one of them at once, and Cam learns from the history who the other one was.
    await enter("contacts");
    await Promise.all([desk, cam].map(async (c) => c.contacts.open()));
    const [host, was] = [hostOf("here", "North"), `Ida ${hostOf("here", "North")}`];
    await cam.contacts.shows(ida, was);
    await cam.contacts.type(ida, `Mine ${host}`);
    await desk.contacts.edit(ida, `Theirs ${host}`);
    await cam.says(`alex changed this to Theirs ${host}`);
    await cam.contacts.answer("Keep mine");
    await cam.contacts.input.press("Enter");
    await desk.contacts.shows(ida, `Mine ${host}`);
    for (const c of [bea, away]) c.never.push("Mine", "Theirs");
    // Each has their own columns in each business.
    for (const c of [desk, cam]) {
      await c.page.getByRole("columnheader", { name: "Owner" }).getByRole("button").press("Enter");
      await c.page.getByRole("menuitem", { name: "Hide" }).press("Enter");
      c.hides = c.business;
    }
    // The page of that contact tells each what happened to their own.
    const theirPages = [desk, cam, bea, away];
    for (const c of theirPages) {
      await c.contacts.open();
      await c.contacts.link(ida).press("Enter");
      await c.page.getByRole("tab", { name: "Activity" }).press("Enter");
      const activity = c.page.getByRole("list", { name: "Activity" });
      const isHere = c === desk || c === cam;
      // They were changed twice on the day that they were added, which is one line.
      if (isHere) await activity.getByRole("button", { name: /made 3 changes/ }).press("Enter");
      await activity
        .getByText(isHere ? "Mine" : "added this contact")
        .first()
        .waitFor();
    }
    await Promise.all(theirPages.map(received));
    for (const c of [bea, away]) await c.open(sides[c.at].blocks[c.business]![0]!.block_id);
    for (const c of [desk, cam]) await c.open(sides.here.blocks["North"]![0]!.block_id);
    await verify();

    // Alex erases somebody in one business. Cam has their page open, and it goes there too. The
    // others still have the one with the same ID.
    await enter("erase");
    const name = `Gone ${host}`;
    await cam.page.goto(`${cam.address("North")}?page=record-contact-${gone}`);
    await cam.page.locator("#sheet h2").getByText(name).waitFor();
    await desk.page.goto(`${desk.address("North")}?page=record-contact-${gone}`);
    await desk.button("Erase now").press("Enter");
    const eraseWindow = desk.page.getByRole("alertdialog");
    await eraseWindow.getByRole("textbox").fill(name.toUpperCase());
    // Nobody can confirm before it is known what goes along.
    await eraseWindow.locator('button[type="submit"]:not([aria-disabled="true"])').waitFor();
    await desk.page.keyboard.press("Enter");
    // That page is gone for Alex too. A message says it once more, until it is dismissed.
    await desk.page.getByRole("grid", { name: "Contacts" }).waitFor();
    // Its button is there for whoever points at it.
    await desk.page.getByText(`${name} is erased`).first().hover();
    await desk.button("Dismiss").press("Enter");
    erased.add(host);
    await cam.page.getByRole("heading", { name: "Page unavailable" }).waitFor();
    for (const c of [desk, cam]) {
      for (let waited = 0; (await c.page.content()).includes(name); waited += 25) {
        assert(waited < 5000, `${c.who} still sees who was erased`);
        await delay(25);
      }
      const keeps = await c.device.everything();
      assert(!keeps.includes(name), `The device of ${c.who} keeps who was erased`);
      await c.open(sides.here.blocks["North"]![0]!.block_id);
    }
    const everywhere = Object.values(sides).flatMap(({ places }) => Object.values(places));
    const trashes = await Promise.all(
      everywhere.map(async (place) => (await inTrash(place)).count),
    );
    assert.deepEqual(trashes, [0, 1, 1, 1], "Somebody else lost theirs");
    await verify();

    await enter("own rail");
    await cam.tileOf(sides.here.blocks["North"]![1]!.block_id).press("Shift+F10");
    for (const item of ["Move to", "Create a folder"]) {
      await delay(100);
      await cam.page.getByRole("menuitem", { name: item, exact: true }).last().press("Enter");
    }
    await cam.button("New folder, close folder").press("Shift+F10");
    await delay(100);
    await cam.page.getByRole("menuitem", { name: "Folder settings" }).press("Enter");
    await cam.page.getByLabel("Folder name").fill("Quiet corner");
    await cam.page.getByLabel("Folder name").press("Enter");
    await cam.button("Quiet corner, close folder").waitFor();
    // The page shows it before the instance has it, and everyone is compared with the instance.
    for (let waited = 0; ; waited += 25) {
      const { layout } = await read(await cam.account.enter("Harbour"));
      if (JSON.stringify(layout).includes("Quiet corner")) break;
      assert(waited < 5000, "The name of the folder was never saved");
      await delay(25);
    }
    for (const c of [desk, phone, bea, away]) c.never.push("Quiet corner", "New folder");
    await verify();

    // Cam and Alex each add one just for themselves, at the same app. Alex has it on both devices,
    // changes it on one of them, and nobody else learns of any of it.
    await enter("own blocks");
    const mail = "https://mail.example";
    const own = async (c: Client, name: string, path: string) => {
      const place = await c.account.enter("Harbour");
      const block = { ...sales, name, destination: `${mail}/${path}`, personal: true };
      return { place, ...(await added(await add(place, block))) };
    };
    const camsOwn = await own(cam, "Cam’s letters", "for-cam");
    const alexsOwn = await own(desk, "Alex’s letters", "for-alex");
    await phone.drawer();
    await phone.tileOf(alexsOwn.block.block_id).waitFor();
    await added(await edit(alexsOwn.place, alexsOwn.block, { name: "Alex’s post" }));
    const [camsNever, alexsNever] = [
      ["Alex’s letters", "Alex’s post", "for-alex", alexsOwn.block.block_id],
      ["Cam’s letters", "for-cam", camsOwn.block.block_id],
    ];
    cam.never.push(...camsNever);
    for (const c of [desk, phone]) c.never.push(...alexsNever);
    for (const c of [bea, away]) c.never.push(...camsNever, ...alexsNever);
    // Whoever knows its ID hears the same as about one that never was.
    const never = { ...camsOwn.block, block_id: crypto.randomUUID() };
    for (const block of [camsOwn.block, never]) {
      const unknown = { error: "block_unavailable" };
      await expect(await edit(alexsOwn.place, block, { name: "Taken" }), 404, unknown);
      await expect(await remove(alexsOwn.place, block), 404, unknown);
    }
    await verify();

    // Alex gives everyone in the workspace theirs. Cam has it from then on, and hears nothing of
    // what it was called before. The other businesses still do not know that there is one.
    await enter("shared block");
    const { block_id } = alexsOwn.block;
    const open = sides.here.blocks["North"]![0]!.block_id;
    await desk.open(block_id);
    await desk.button("Share with everyone").press("Enter");
    const question = desk.page.getByRole("alertdialog", {
      name: "Share Alex’s post with everyone?",
    });
    await question.getByRole("button", { name: "Share", exact: true }).press("Enter");
    await question.waitFor({ state: "detached" });
    cam.never = cam.never.filter((one) => !["Alex’s post", "for-alex", block_id].includes(one));
    assert(cam.never.includes("Alex’s letters"));
    await cam.tileOf(block_id).waitFor();
    await desk.open(open);
    await verify();

    // Alex goes to South and back while South changes. Bea learns of that, and Cam does not.
    await enter("switch");
    await desk.enter("South");
    await rename("here", "South", "Ledger");
    await desk.open(sides.here.blocks["South"]![0]!.block_id);
    for (const c of [phone, cam, away]) c.never.push("Ledger");
    await verify();
    await desk.enter("Harbour");
    await verify(desk);

    // Cam is removed from North with it open. Whatever happens there from now on is not theirs.
    await enter("revoke");
    const members = JSON.parse(await expect(await north.list(), 200)) as Parameters<
      Place["remove"]
    >[0][];
    const old = await cam.account.enter("Harbour");
    // An undo of a run that Cam did not finish goes with the access, and one in South stays.
    const keyOf = ({ context }: Place) =>
      ["snowblocks:undos:" + context.actor.instance_id]
        .concat(context.actor.account_id, context.workspace_id, context.membership_id)
        .join(":");
    const keys = [keyOf(old), keyOf(await cam.account.enter("South"))];
    await cam.device.page.evaluate((keys) => {
      for (const key of keys) localStorage.setItem(key, '[["run","undo"]]');
    }, keys);
    await expect(await north.remove(members.find((m) => m.username === "cam")!), 204);
    cam.never.push("After Cam");
    await rename("here", "North", "After Cam");
    await cam.heading("Your access to this workspace ended");
    ended.add(cam);
    const left = await cam.page.content();
    const shown = ["Pipeline", "Quiet corner", "Cam’s letters", "for-cam", ">North<", "Harbour"];
    for (const gone of [...shown, hostOf("here", "North")])
      assert(!left.includes(gone), `Cam's page still has ${gone}`);
    for (const { key } of await cam.device.found())
      assert.notEqual(key[2], north.context.workspace_id, "Cam's device kept the workspace");
    const undos = () => cam.device.page.evaluate(() => Object.keys(localStorage));
    const kept = (await undos()).filter((key) => key.startsWith("snowblocks:undos:"));
    assert.deepEqual(kept, keys.slice(1), "Cam's device kept an undo");
    for (const [request, body] of [
      ["blocks", {}],
      ["records/list", { kind: "contact" }],
      ["records/history", { id: ida }],
    ] as const)
      await expect(await old.send(request, { workspace: old.context, ...body }), 403);
    await verify();
    // Their other business, in the same page.
    const last = cam.never.splice(cam.never.indexOf("Ledger"), 1);
    assert.deepEqual(last, ["Ledger"]);
    await cam.button(/^Open South/).press("Enter");
    await cam.button("South, Switch workspace").waitFor();
    cam.business = "South";
    ended.delete(cam);
    await verify(cam);

    // Back in North they are a new member, with the rail that everyone starts with, and with no
    // tab or recent place of the member they were.
    await enter("rejoin");
    const { secret } = await inviter(north).link("editor");
    await expect(
      await invitee(sides.here.running.url, sides.here.instance_id).accept(secret, cam.account),
      200,
    );
    cam.never = cam.never.filter((one) => one !== "After Cam");
    // The page learns of a new membership when someone looks for it.
    await cam.recheck();
    await cam.enter("Harbour");
    cam.hides = undefined;
    await cam.heading("Welcome back, cam");
    assert.deepEqual((await cam.page.evaluate(look)).tabs, ["Home"], "The old tabs came back");
    const visited = cam.page.getByRole("region", { name: "Recently visited" });
    assert.equal(await visited.getByRole("listitem").count(), 0, "The old places came back");
    await verify();
    assert.equal(await cam.button(/^Quiet corner/).count(), 0, "The old rail came back");
    assert.equal(await cam.button(/, personal$/).count(), 0, "Their own block came back");
    await expect(await old.send("blocks", { workspace: old.context }), 403);

    // Bea signs out and Cam signs in, in the same browser.
    await enter("another account");
    await bea.button("Settings").press("Enter");
    await bea.button("Log out this device").press("Enter");
    await bea.button("Sign in").waitFor();
    assert.deepEqual(await bea.device.found(), [], "Bea's copy stayed");
    const signedOut = await bea.page.content();
    for (const gone of ["Ledger", hostOf("here", "South")])
      assert(!signedOut.includes(gone), `The page still has ${gone}`);
    await bea.page.getByLabel("Username").fill("cam");
    await bea.page.getByLabel("Password", { exact: true }).fill("synthetic workspace passphrase");
    await bea.button("Sign in").press("Enter");
    await bea.button(/, Switch workspace$/).waitFor();
    Object.assign(bea, {
      ...{ who: "Cam at Bea’s", username: "cam", never: [...elsewhere] },
      account: cam.account,
    });
    if (!(await bea.button("South, Switch workspace").count())) await bea.enter("South");
    await verify();

    // One instance goes away for a moment. The other one never notices.
    await enter("one instance away");
    const { url, port } = sides.here.running;
    await sides.here.running.stop();
    await rename("there", "North", "Meanwhile");
    for (const c of [desk, phone, cam, bea]) c.never.push("Meanwhile");
    await sees(away);
    const again = await launch(here, port);
    assert.equal(again.url, url);
    servers.push(again);
    await rename("here", "North", "Back again");
    away.never.push("Back again", "Ledger", "After Cam");
    await verify();

    // Cam changes their password from another device. Both of their browsers here are signed out
    // and keep nothing. Nobody else notices, and at the other instance the old one still works.
    await enter("new password");
    const password = "synthetic workspace passphrase";
    const { actor, cookie } = cam.account;
    const next = "a passphrase only for here";
    const body = { actor, current: password, password: next, form: "0123456789abcdef".repeat(2) };
    await expect(await post(url, "account/password", body, cookie), 204);
    for (const c of [cam, bea]) {
      await c.heading("Your session ended. Sign in again.");
      ended.add(c);
      const left = await c.page.content();
      for (const gone of ["Ledger", "Back again", hostOf("here", "South"), hostOf("here", "North")])
        assert(!left.includes(gone), `${c.who} still has ${gone}`);
      assert.deepEqual(await c.device.found(), [], `The copy of ${c.who} stayed`);
    }
    await rename("here", "South", "After the change");
    for (const c of [cam, bea, phone, away]) c.never.push("After the change");
    await verify();
    const status = async (at: Side) => {
      const { running, instance_id } = sides[at];
      return (await post(running.url, "sign-in", { instance_id, username: "cam", password }))
        .status;
    };
    assert.deepEqual(await Promise.all([status("here"), status("there")]), [401, 204]);
    return { check: "apart", outcome: "passed", step, ms: Math.round(performance.now() - started) };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return {
      check: "apart",
      outcome: "failed",
      step,
      reason,
      ms: Math.round(performance.now() - started),
    };
  } finally {
    await Promise.all(pages.map((page) => page.context().close()));
    await Promise.all(servers.map((server) => server.stop()));
    await stopPreviews();
  }
}

/**
 * The journey passes, and notices an instance that forgets to look whether someone is still a
 * member, one that lets everyone who is signed in read a business, and one that forgets whose a
 * personal block is. The same goes for one that reads the contacts of another business, tells of
 * changes there, or lets somebody read them whose access ended.
 */
export async function checkApart(here: Postgres, there: Postgres, browser: Browser) {
  there.start();
  const report = await apart(here, there, browser);
  console.log(JSON.stringify(report));
  assert.equal(report.outcome, "passed", report.reason);
  const authority = (members: string) => (db: Postgres) =>
    db.sql(`CREATE TABLE earlier_members AS SELECT * FROM memberships;
      CREATE OR REPLACE FUNCTION active_membership(token bytea, intended_instance text,
        intended_account text, intended_workspace text, intended_membership text)
      RETURNS TABLE (session_id uuid, workspace_id uuid, membership_id uuid, role text)
      LANGUAGE sql STABLE AS $$
        SELECT actor.id, m.workspace_id, m.id, m.role
        FROM active_session(token, intended_instance, intended_account) actor
        LEFT JOIN ${members} AND m.workspace_id::text = intended_workspace
          AND m.id::text = intended_membership $$`);
  const forgetful = (db: Postgres) =>
    db.sql(`CREATE FUNCTION forget() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        NEW.membership_id := NULL; RETURN NEW; END $$;
      CREATE TRIGGER forget BEFORE INSERT ON blocks FOR EACH ROW EXECUTE FUNCTION forget()`);
  /** Whoever reads records, with another workspace or by other rules than everything else. */
  const reader = (workspace: string, authority: string) => (db: Postgres) =>
    db.sql(`CREATE TABLE earlier_members AS SELECT * FROM memberships;
      CREATE OR REPLACE FUNCTION record_reader(token bytea, intended_instance text,
        intended_account text, intended_workspace text, intended_membership text)
      RETURNS TABLE (workspace_id uuid, revision bigint, mark text) LANGUAGE sql STABLE AS $$
        SELECT found.id, r.revision, record_mark(found.id, r.revision)
        FROM ${authority}
        CROSS JOIN LATERAL (SELECT ${workspace} AS id) found
        LEFT JOIN record_revisions r ON r.workspace_id = found.id $$`);
  const active = `active_membership(token, intended_instance, intended_account,
    intended_workspace, intended_membership) actor`;
  const earlier = `active_session(token, intended_instance, intended_account) s
    LEFT JOIN earlier_members actor ON actor.account_id = s.account_id
      AND actor.workspace_id::text = intended_workspace AND actor.id::text = intended_membership`;
  const gossip = (db: Postgres) => {
    const news = "direct_record_news(uuid,bigint,jsonb,text[])";
    const said = db.sql(`SELECT pg_get_functiondef('${news}'::regprocedure)`);
    const careless = said.replace(
      "FROM ordinary_records WHERE workspace_id = workspace",
      "FROM ordinary_records WHERE true",
    );
    assert.notEqual(careless, said);
    db.sql(careless);
  };
  for (const [step, sabotage, reason] of [
    ["revoke", authority("earlier_members m ON m.account_id = actor.account_id"), /Cam/],
    ["start", authority("memberships m ON true"), /which is not theirs/],
    ["own blocks", forgetful, /200 !== 404/],
    [
      "start",
      reader("(SELECT id FROM workspaces WHERE name = 'North')", active),
      /reads .* in Recent changes|records\/list, which is not theirs/,
    ],
    ["start", gossip, /hears of other contacts/],
    ["revoke", reader("actor.workspace_id", earlier), /200 !== 403/],
  ] as const) {
    here.reset();
    there.reset();
    const report = await apart(here, there, browser, { [step]: sabotage });
    console.log(JSON.stringify(report));
    assert.deepEqual([report.outcome, report.step], ["failed", step], "The journey missed it");
    assert.match(report.reason!, reason);
  }
}

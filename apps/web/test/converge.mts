import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";

import type { Browser, BrowserContext, Page } from "playwright";

import { add, added, addOwn, sales, visit, type Block } from "./blocks.mts";
import {
  asTable,
  contactsOf,
  openContacts,
  openTrash,
  recordCopies,
  renameContact,
  saveContacts,
  table,
  type Contact,
} from "./contacts.mts";
import {
  count,
  faults,
  network,
  type Rewriting,
  type Send,
  type Tally,
} from "./converge/network.mts";
import { look, tidy, tidyContacts, watch, type Look, type Watched } from "./converge/page.mts";
import { random } from "./converge/random.mts";
import { deviceOf, type Device } from "./device.mts";
import { invitee, inviter } from "./invitations.mts";
import { holder } from "./ownership.mts";
import { expectedRail, readAll } from "./saved.mts";
import { launch, setVisible, webOrigin } from "./support.mts";
import { expect, seedTeam, signIn } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

/**
 * Four people's clients change one workspace at once, on a network that delays, loses,
 * repeats and refuses, while something larger happens to one of them or to the instance.
 * An agent works in their contacts and in a company of theirs beside them. Two of the contacts go to
 * the trash and come back again and again. Then everything calms down, and each client must show,
 * and keep on its device, exactly what a new client of the same person would read.
 *
 * A seed decides who does what, and what the network does to each request. How long the
 * browsers take is not up to it, so the same seed is not the same run to the millisecond.
 */

const people = {
  desk: { username: "alex", viewport: { width: 1200, height: 768 } },
  phone: { username: "alex", viewport: { width: 430, height: 800 } },
  dev: { username: "dev", viewport: { width: 1200, height: 768 } },
  cam: { username: "cam", viewport: { width: 1200, height: 768 } },
} as const;
type Who = keyof typeof people;
const everyone = Object.keys(people) as Who[];

/** What happens to one of them, or to the instance, in the middle of everything else. */
const events = [
  "restart",
  "restored history",
  "revoked and back",
  "transfer and departure",
  "switch while saving",
  "sleep",
  "cold start",
  "warm start",
  "removed twice",
  "import",
] as const;
type Event = (typeof events)[number];
/** Those that leave everyone a member and the history as it is. */
const smaller = [
  "restart",
  "switch while saving",
  "sleep",
  "cold start",
  "warm start",
  "removed twice",
  "import",
] as const;
/** What the network does to a page to prove that the journey notices. Each breaks one rule. */
type Break =
  /** The instance saves an edit whatever happened to the block since. */
  | "an edit of a block that says it saw the latest"
  /** Every field says that it saw what is saved now. */
  | "an edit of a contact that says it saw the latest"
  /** A record comes as this page first had it, with the version it has now. */
  | "an older record as the latest"
  | "news without the kinds with many changes"
  | "news that calls another history the same";

/** The addresses that the agent adds to a contact are there. */
const byAgent = "agent.example";
/** Where the main address of a contact is kept beside its name. */
const emailOf = (contact: string) => `${contact} email`;
/** Where the name of the workspace is kept beside those of the blocks. */
const WORKSPACE = "workspace";

/** What one client asked for. */
type Wanted = {
  who: Who;
  /** Or a contact, the address of one, or `WORKSPACE`. */
  block_id: string;
  name: string;
  /** The name that was there when they started. */
  saw: string;
  /** When they had pressed Save. */
  at: number;
};

export type Run = { seed: number; event: Event; tally: Tally; ms: number };

/** The people and their browsers. They stay for all runs, and each has a workspace of its own. */
export async function converging(database: Postgres, browser: Browser) {
  const seeded = await seedTeam(database, "converge");
  const { instance_id } = seeded;
  let { running } = seeded;
  const { url, port } = running;
  const origin = await webOrigin("127.0.0.1", url);
  const holdsLink = invitee(url, instance_id);
  const accounts = {
    alex: await signIn(url, instance_id, "alex"),
    dev: await signIn(url, instance_id, "dev"),
    cam: await signIn(url, instance_id, "cam"),
  };
  // The instance never says in its history what a personal block was. This does, from beside it.
  database.sql(`CREATE TABLE own_history (workspace_id uuid, position bigint, member uuid, block jsonb);
    CREATE FUNCTION keep_own() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      INSERT INTO own_history
        VALUES (NEW.workspace_id, NEW.version, NEW.membership_id, block_record(NEW));
      RETURN NULL; END $$;
    CREATE TRIGGER keep_own AFTER INSERT OR UPDATE ON blocks FOR EACH ROW
      WHEN (NEW.membership_id IS NOT NULL) EXECUTE FUNCTION keep_own()`);
  /** Every change, those to personal blocks with what they said. */
  const everyChange = (changes = "changes", own = "own_history") =>
    `(SELECT workspace_id, position, c.mark, c.personal AS member, c.named,
        coalesce(c.removed, CASE WHEN c.request ? 'remove' THEN c.personal_block END) AS removed,
        coalesce(c.block, o.block) AS block
      FROM ${changes} c LEFT JOIN ${own} o USING (workspace_id, position)) c`;
  const contexts = {} as Record<Who, BrowserContext>;
  const devices = {} as Record<Who, Device>;
  for (const who of everyone) {
    const { username, viewport } = people[who];
    const { page, context } = await visit(browser, origin, "North", username, viewport);
    contexts[who] = context;
    devices[who] = await deviceOf(context, origin);
    await page.close();
  }
  function workspace(name: string, members: Partial<Record<keyof typeof accounts, string>>) {
    const roles = Object.entries(members)
      .map(([person, role]) => `('${person}','${role}')`)
      .join(",");
    database.sql(`WITH w AS (INSERT INTO workspaces (name, created_by, creation_id, first_setup)
        SELECT '${name}', id, gen_random_uuid()::text, false FROM accounts WHERE username='alex' RETURNING id)
      INSERT INTO memberships (workspace_id, account_id, role)
      SELECT w.id, a.id, r.role FROM w, accounts a JOIN (VALUES ${roles}) AS r(person, role)
        ON r.person = a.username`);
  }

  /** What personal blocks were called once they were shared. A browser keeps that of earlier runs. */
  const forEveryone = new Set<string>();

  async function run(
    seed: number,
    {
      event = events[seed % events.length]!,
      rounds = 5,
      breaks,
    }: {
      event?: Event;
      rounds?: number;
      breaks?: Break;
    } = {},
  ): Promise<Run> {
    const started = performance.now();
    const chance = random(seed);
    const tally: Tally = {};
    const here = `Run ${String(seed)}`;
    const other = `Beside ${String(seed)}`;
    const label = `seed ${String(seed)} (${event})`;
    workspace(here, { alex: "owner", dev: "admin", cam: "editor" });
    workspace(other, { alex: "owner", dev: "admin" });
    const owner = await accounts.alex.enter(here);
    const { workspace_id } = owner.context;
    for (let i = 1; i <= 5; i++)
      await added(
        await add(owner, {
          ...sales,
          name: `B${String(i)}`,
          destination: `https://b${String(i)}.example/`,
        }),
      );
    const secret = `Secret ${String(seed)}`;
    await added(await add(await accounts.alex.enter(other), { ...sales, name: secret }));
    // The last one changes only when an event says so.
    const contacts = ["C1", "C2", "C3", "C4"].map((name) => ({
      ...{ id: crypto.randomUUID(), name },
      emails: ["one", "two", "three"].map((at) => `${name.toLowerCase()}@${at}.example`),
    }));
    const companies = ["K1", "K2"].map((name) => ({
      ...{ kind: "company" as const, id: crypto.randomUUID(), add: { name } },
    }));
    const [open, quiet] = [contacts.slice(0, 3), contacts[3]!];
    await expect(
      await saveContacts(owner, [
        ...companies,
        // Each has several of everything, so that a change of one value has others beside it.
        ...contacts.map(({ id, name, emails }) => {
          const phones = ["+420 777 123 456", "+420 222 333 444"];
          const links = companies.map((company) => ({ id: company.id }));
          return { id, add: { first_name: name, emails, phones, companies: links } };
        }),
      ]),
      200,
    );
    /** Nobody renames these. They go to the trash and come back, and get new companies. */
    const loose = ["D1", "D2"].map((name) => ({ id: crypto.randomUUID(), name }));
    const adding = loose.map(({ id, name }) => ({ id, add: { first_name: name } }));
    await expect(await saveContacts(owner, adding), 200);
    const revision = () =>
      Number(
        database.sql(`SELECT revision FROM record_revisions WHERE workspace_id='${workspace_id}'`),
      );
    const agent = random(seed * 17);
    const ofAgent = await accounts.cam.enter(workspace_id);
    /**
     * An agent of Cam, who stays a member, gives a contact another name, or one more address,
     * which nobody ever takes away.
     */
    async function work({ id }: { id: string }) {
      const want = `g${String(++made)}@${byAgent}`;
      const adds = agent.upTo(2) > 0;
      const reply = await (
        adds
          ? saveContacts(ofAgent, [{ id, edit: [{ field: "emails", saw: null, want }] }])
          : renameContact(ofAgent, id, `G${String(made)}`)
      ).catch((error: { name: string; actual?: unknown }) => {
        // The instance is away.
        if (error.name !== "TypeError" && error.actual !== 503) throw error;
      });
      if (reply?.ok)
        return count(tally, adds ? "addresses added by an agent" : "contacts changed by an agent");
      // Or somebody was faster.
      if (reply) assert([409, 503].includes(reply.status), `The agent got ${String(reply.status)}`);
      count(tally, "acts given up");
    }
    /** The agent moves one of the others, wherever it is now. */
    async function moveOne() {
      const trash = agent.upTo(2) > 0;
      const reply = await saveContacts(ofAgent, [{ id: agent.pick(loose).id, trash }]).catch(
        (error: { name: string; actual?: unknown }) => {
          if (error.name !== "TypeError" && error.actual !== 503) throw error;
        },
      );
      if (reply?.ok) count(tally, "contacts moved by an agent");
    }
    /** Two programs name the same new company in the same moment, each for another contact. */
    async function nameTwice() {
      const want = { new: `Firm ${String(++made)}` };
      const link = { field: "companies", saw: null, want };
      const replies = await Promise.all(
        loose.map(({ id }) =>
          saveContacts(ofAgent, [{ id, edit: [link] }]).catch(
            (error: { name: string; actual?: unknown }) => {
              if (error.name !== "TypeError" && error.actual !== 503) throw error;
            },
          ),
        ),
      );
      if (replies.every((reply) => reply?.ok)) count(tally, "companies named twice at once");
      else if (replies.some((reply) => reply?.ok)) count(tally, "companies named by an agent");
    }
    /** The agent gives the main company of all of them another name. That changes none of them. */
    async function renameCompany() {
      const { id } = companies[0]!;
      const rename = async () => {
        const saw = (await contactsOf(ofAgent)).linked.find((one) => one.id === id)!.name;
        const edit = [{ field: "name", saw, want: `K${String(++made)}` }];
        return saveContacts(ofAgent, [{ kind: "company", id, edit }]);
      };
      const reply = await rename().catch((error: { name: string; actual?: unknown }) => {
        if (error.name !== "TypeError" && error.actual !== 503) throw error;
      });
      if (reply?.ok) count(tally, "companies renamed by an agent");
    }
    const address = `${origin}/instances/${instance_id}/workspaces/${workspace_id}`;
    let made = 0;
    const wanted: Wanted[] = [];
    const folders: { who: Who; name: string }[] = [];
    /** Nothing in a page may fail without the page knowing. */
    const crashes: string[] = [];

    const overlooked = new Map<string, string>();
    /**
     * Who asked for this name, if they never saw the one it replaces. What was there when they made
     * an earlier edit is no news to them either, which only a restored history brings back. What they
     * saw later is no excuse.
     */
    function blind(id: string, before: string, name: string) {
      const at = wanted.findIndex((w) => w.name === name);
      const by = wanted[at];
      const own = wanted.slice(0, at + 1).filter((w) => w.who === by?.who && w.block_id === id);
      const isSeen = own.some((w) => w.saw === before || (w !== by && w.name === before));
      return isSeen ? undefined : by;
    }
    /** The edits that said they saw a name which their author did not. */
    const claimed: string[] = [];
    /** Whether one of them was saved. The network can lose it, and the instance refuse it. */
    const isBroken = () =>
      database.sql(`SELECT count(*) FROM (SELECT workspace_id, operation_id FROM changes
          UNION ALL SELECT workspace_id, operation_id FROM record_changes) c
        WHERE workspace_id='${workspace_id}'
          AND operation_id = ANY ('{${claimed.join(",")}}')`) !== "0";
    /** The edit as if it had been made from the block that is saved now. */
    function overlook(body: string) {
      const edit = JSON.parse(body) as {
        operation_id: string;
        block_id: string;
        version: number;
        seen: unknown;
        set: { name?: string };
      };
      const { operation_id, block_id, version, seen, set } = edit;
      // A repeated operation has to say the same again.
      const before = overlooked.get(operation_id);
      if (before) return before;
      const newest = database.sql(`SELECT json_build_object('name', name, 'point',
          json_build_object('position', version, 'mark', mark_at(workspace_id, version))) FROM blocks WHERE id='${block_id}'
        AND holds(workspace_id, '${JSON.stringify(seen)}', ${String(version)})`);
      if (!newest) return body;
      const { name, point } = JSON.parse(newest) as { name: string; point: { position: number } };
      if (set.name && blind(block_id, name, set.name)) claimed.push(operation_id);
      const text = JSON.stringify({ ...edit, version: point.position, seen: [point] });
      overlooked.set(operation_id, text);
      return text;
    }

    /** The edit of a contact as if its author had seen what is saved. */
    function overlookContact(body: string) {
      const save = JSON.parse(body) as {
        operation_id: string;
        records: { id: string; edit?: { field: string; saw: unknown; want: string | null }[] }[];
      };
      const before = overlooked.get(save.operation_id);
      if (before) return before;
      for (const { id, edit = [] } of save.records) {
        const now = JSON.parse(
          database.sql(`SELECT json_build_object('first_name', nullif(first_name, ''),
            'last_name', nullif(last_name, '')) FROM contacts
            WHERE workspace_id='${workspace_id}' AND id='${id}'`),
        ) as Record<string, string | null>;
        for (const field of edit)
          if (field.field in now) {
            const saved = now[field.field] ?? null;
            if (blind(id, saved ?? "", field.want ?? "")) claimed.push(save.operation_id);
            field.saw = saved;
          }
      }
      const text = JSON.stringify(save);
      overlooked.set(save.operation_id, text);
      return text;
    }
    let line: Promise<unknown> = Promise.resolve();
    /**
     * Each once the one before has its answer. Two at once could both say it before either is saved,
     * and break nothing.
     */
    function inTurn(overlooks: (body: string) => string, body: string, send: Send) {
      const turn = line.then(() => send(overlooks(body)));
      line = turn.catch(() => {});
      return turn;
    }
    /** The network of one page that breaks a rule. */
    function rewriting(): Rewriting {
      if (!breaks) return {};
      const first = new Map<string, Contact>();
      const changing =
        (operations: RegExp, change: (answer: never) => void) =>
        (operation: string, body: string) => {
          if (!operations.test(operation)) return body;
          const answer = JSON.parse(body) as never;
          change(answer);
          return JSON.stringify(answer);
        };
      type Feed = { records?: { known: boolean; many: string[] } };
      switch (breaks) {
        case "an edit of a block that says it saw the latest":
          return {
            request: (to, body, send) =>
              to === "blocks/edit" ? inTurn(overlook, body, send) : send(body),
          };
        case "an edit of a contact that says it saw the latest":
          return {
            request: (to, body, send) =>
              to === "records/save" ? inTurn(overlookContact, body, send) : send(body),
          };
        case "an older record as the latest":
          return {
            reply: changing(/^records\/(list|read)$/, (answer: { records: Contact[] }) => {
              answer.records = answer.records.map((record) => {
                if (!first.has(record.id)) first.set(record.id, record);
                return { ...first.get(record.id)!, version: record.version };
              });
            }),
          };
        case "news without the kinds with many changes":
          return {
            reply: changing(/^blocks\/changes$/, ({ records }: Feed) => {
              if (records) records.many = [];
            }),
          };
        case "news that calls another history the same":
          return {
            reply: changing(/^blocks\/changes$/, ({ records }: Feed) => {
              if (records) records.known = true;
            }),
          };
      }
    }

    /** Someone removed the block, or the page went elsewhere, under a person's hands. */
    function gaveUp(error: unknown) {
      if (!(error instanceof Error) || error.name !== "TimeoutError") throw error;
      count(tally, "acts given up");
    }

    async function client(who: Who) {
      const mine = random(seed * 31 + everyone.indexOf(who));
      const page = await contexts[who].newPage();
      // Then a person gives up what they were doing. Loading the page is nothing they give up.
      page.setDefaultTimeout(2500);
      page.setDefaultNavigationTimeout(30_000);
      const bodies: Promise<string>[] = [];
      page.on("response", (response) => {
        if (new URL(response.url()).pathname.startsWith("/api/"))
          bodies.push(response.text().catch(() => ""));
      });
      const theirs = random(seed * 53 + everyone.indexOf(who));
      const moving = random(seed * 71 + everyone.indexOf(who));
      const luck = random(seed * 131 + everyone.indexOf(who));
      const net = await network(page, luck, tally, rewriting());
      page.on("pageerror", (error) => crashes.push(`${who}: ${error.stack ?? error.message}`));
      await page.addInitScript(watch);
      await page.goto(address);
      const past: Watched[] = [];
      let mayEnd = false;
      /** When this page last forgot what it had not finished: a reload, or the end of access. */
      let forgot = 0;
      const button = (name: string | RegExp) =>
        page.getByRole("button", { name, exact: typeof name === "string" });
      const watched = () =>
        page.evaluate(() => (globalThis as unknown as { watched: () => Watched }).watched());
      const form = page.getByRole("dialog", { name: /^(Edit |Rename workspace$)/ });
      const now = () => page.evaluate(look);
      const drawer = async () => {
        if (who !== "phone") return;
        // The page of a record has the way back in its place.
        if (await button("Back").isVisible()) await button("Back").tap();
        if (await button("Open navigation").isVisible()) await button("Open navigation").tap();
      };
      const tile = (id: string) => page.locator(`nav [data-drag="${id}"]:visible`);
      const anyBlock = async (fits: (block: Look["blocks"][string]) => boolean = () => true) => {
        await drawer();
        const { blocks } = await now();
        const ids = Object.keys(blocks)
          .filter((id) => fits(blocks[id]!))
          .toSorted();
        return ids.length ? mine.pick(ids) : undefined;
      };
      async function show(id: string) {
        await drawer();
        await tile(id).press("Enter");
        await page
          .locator(`nav [data-drag="${id}"][aria-current="page"]`)
          .first()
          .waitFor({ state: "attached" });
      }
      async function settings() {
        await drawer();
        await button("Settings").first().press("Enter");
        await button("Workspace").press("Enter");
        await button("Rename").press("Enter");
      }
      async function showContacts() {
        await openContacts(page);
      }
      /** Another press on a cell that is selected would open it. */
      async function select(id: string, column = "name") {
        const cell = page.locator(`[id="cell-${id}-${column}"]`);
        if ((await cell.getAttribute("aria-selected")) !== "true")
          await cell.click({ position: { x: 8, y: 8 } });
      }
      async function changeInTable(id: string, column: "name" | "main_email") {
        await showContacts();
        const isPhone = who === "phone";
        if (isPhone) {
          await page.locator(`[id="line-${id}"]`).press("Enter");
          await button("Change name").press("Enter");
        } else {
          await select(id, column);
          await page.getByRole("grid").press("F2");
        }
        const field = isPhone ? "#sheet h2 input" : '[role="grid"] input:not([type="checkbox"])';
        const next = column === "name" ? `N${String(++made)}` : `n${String(++made)}@people.example`;
        const typed = await page.waitForFunction(
          ([next, field]) => {
            const input = document.querySelector<HTMLInputElement>(field);
            // Whoever goes on with what is there waits until they see it.
            if (!input || input.placeholder === "Loading…") return undefined;
            const before = input.value;
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
              input,
              next,
            );
            input.dispatchEvent(new Event("input", { bubbles: true }));
            return { before };
          },
          [next, field] as const,
        );
        const { before: saw } = (await typed.jsonValue())!;
        return async () => {
          const what = column === "name" ? id : emailOf(id);
          const wish = { who, block_id: what, name: next, saw, at: Date.now() };
          wanted.push(wish);
          await page.locator(field).press("Enter");
          wish.at = await page.evaluate(() => Date.now());
          count(tally, column === "name" ? "contacts changed" : "addresses changed");
        };
      }
      /** Fill in another name for a block, a contact or the workspace, and return what sends it. */
      async function rename(id: string) {
        for (const contact of contacts) {
          if (id === contact.id) return changeInTable(contact.id, "name");
          if (id === emailOf(contact.id))
            return changeInTable(contact.id, who === "phone" ? "name" : "main_email");
        }
        if (id === WORKSPACE) await settings();
        else {
          await show(id);
          await button("Edit").press("Enter");
        }
        await form.waitFor();
        const personal = (await now()).blocks[id]?.personal;
        const next =
          id === WORKSPACE
            ? `${here} W${String(++made)}`
            : `N${String(++made)}${personal ? of : ""}`;
        // An earlier change to the block may still have no answer. Nobody can type here until
        // there is one, and if that says it is saved the form goes away. On its way out it
        // can be typed in again, but no longer by a person. In one go, because the field
        // follows what others save until someone types there.
        const typed = await page.waitForFunction((next) => {
          const input = document.querySelector<HTMLInputElement>(
            '[role="dialog"][data-open] form input[name="name"]',
          );
          if (!input || input.readOnly) return undefined;
          const before = input.value;
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
            input,
            next,
          );
          input.dispatchEvent(new Event("input", { bubbles: true }));
          return { before };
        }, next);
        const { before: saw } = (await typed.jsonValue())!;
        return async () => {
          const wish = { who, block_id: id, name: next, saw, at: Date.now() };
          wanted.push(wish);
          await form.getByRole("button", { name: "Save", exact: true }).press("Enter");
          // A notice about an earlier one goes with this, and says nothing about it.
          wish.at = await page.evaluate(() => Date.now());
          count(tally, id === WORKSPACE ? "workspace names saved" : "names saved");
          if (personal) count(tally, "personal names saved");
        };
      }
      async function choose(id: string, ...items: string[]) {
        await tile(id).focus();
        await tile(id).press("Shift+F10");
        for (const one of items) {
          await delay(100);
          await page.getByRole("menuitem", { name: one, exact: true }).last().press("Enter");
        }
      }
      const manages = who !== "cam";
      const mayChange = ({ personal }: { personal: boolean }) => manages || personal;
      /** What only one person may read is named after them, and after this run. */
      const of = ` of ${people[who].username} in ${String(seed)}`;
      async function addOne(personal: boolean) {
        await drawer();
        const title = manages ? "Add a block" : "Add to your rail";
        await button(title).press("Enter");
        const added = page.getByRole("dialog", { name: title });
        await added.waitFor();
        const next = `A${String(++made)}${personal ? of : ""}`;
        if (manages && personal) await added.getByText("Just me", { exact: true }).click();
        await addOwn(page, next, `https://${next.toLowerCase().replaceAll(" ", "-")}.example/`);
        count(tally, personal ? "personal blocks added" : "blocks added");
        return added;
      }
      const acts: Record<string, () => Promise<void>> = {
        rename: async () => {
          const id = await anyBlock(mayChange);
          if (id) await (await rename(id))();
        },
        "rename the workspace": async () => (await rename(WORKSPACE))(),
        "rename twice": async () => {
          const id = await anyBlock(mayChange);
          if (!id) return;
          await (
            await rename(id)
          )();
          await page.keyboard.press("Escape");
          await form.waitFor({ state: "hidden" });
          await delay(100);
          await (
            await rename(id)
          )();
        },
        add: async () => {
          await addOne(!manages || mine.upTo(3) === 0);
        },
        share: async () => {
          const ofMine = () => anyBlock(({ personal }) => personal);
          let id = await ofMine();
          if (!id) {
            const added = await addOne(true);
            // It closes once all is saved.
            await added.waitFor({ state: "hidden" });
            id = await ofMine();
          }
          if (!id) return;
          await show(id);
          await button("Share with everyone").press("Enter");
          const asks = page.getByRole("alertdialog");
          await asks.getByRole("button", { name: "Share" }).press("Enter");
          count(tally, "blocks shared");
        },
        remove: async () => {
          const id = await anyBlock(mayChange);
          if (!id) return;
          await show(id);
          await remove(id);
        },
        move: async () => {
          const id = await anyBlock();
          if (id) await choose(id, "Move to", mine.pick(["Move to the top", "Move to the bottom"]));
          count(tally, "blocks moved");
        },
        "take off": async () => {
          const id = await anyBlock(({ personal }) => !personal);
          if (!id) return;
          await choose(id, "Remove from my rail");
          count(tally, "blocks taken off");
          if (mine.upTo(2)) return;
          const off = page.getByRole("region", { name: "Off your rail" });
          await off.getByRole("button", { name: "Undo" }).press("Enter");
          count(tally, "blocks put back");
        },
        "put back": async () => {
          // Like someone who finds it with search, because the rail does not have it.
          await page.keyboard.press("Control+k");
          await page.getByRole("combobox").waitFor();
          const all = page.locator('[role="option"][id^="result-block-"]');
          const shown = Object.keys((await now()).blocks);
          const found: string[] = await all.evaluateAll((some) =>
            some.map((o) => o.id.replace("result-block-", "")),
          );
          const ids = found.filter((id) => !shown.includes(id));
          if (!ids.length) return page.keyboard.press("Escape");
          const id = mine.pick<string>(ids.toSorted());
          await page.locator(`[id="result-block-${id}"]`).click();
          const back = button("Put back on my rail");
          // It may only be in a folder that is closed.
          await delay(100);
          if (!(await back.isVisible())) return;
          await back.press("Enter");
          count(tally, "blocks put back");
        },
        group: async () => {
          const id = await anyBlock();
          if (!id) return;
          await choose(id, "Move to", "Create a folder");
          const folder = page.getByRole("button", { name: "New folder, close folder" }).first();
          await folder.focus();
          await folder.press("Shift+F10");
          await delay(100);
          await page.getByRole("menuitem", { name: "Folder settings" }).press("Enter");
          const name = `Folder of ${people[who].username} ${String(++made)}`;
          await page.getByLabel("Folder name").fill(name);
          folders.push({ who, name });
          await page.getByLabel("Folder name").press("Enter");
          count(tally, "folders made");
        },
      };
      /** Blocks this person removed, and when. Whatever they still wanted for one goes too. */
      const dropped = new Map<string, number>();
      async function remove(id: string) {
        dropped.set(id, Date.now());
        await button(/^Remove( from workspace)?$/).press("Enter");
        const asks = page.getByRole("alertdialog");
        await asks.getByRole("button", { name: "Remove" }).press("Enter");
        count(tally, "blocks removed");
      }
      const self = {
        ...{
          who,
          page,
          net,
          now,
          show,
          showContacts,
          rename,
          remove,
          tile,
          drawer,
          button,
          bodies,
          watched,
          past,
          dropped,
        },
        isOver: () => mayEnd,
        /** From now on this client's access may have ended. */
        over: () => (mayEnd = true),
        forget: () => (forgot = Date.now()),
        forgot: () => forgot,
        async act() {
          const usual =
            who === "phone"
              ? ["rename", "rename twice", "add", "rename the workspace"]
              : [
                  ...["rename", "rename", "rename twice", "rename the workspace"],
                  ...[
                    "add",
                    "share",
                    "share",
                    "remove",
                    "move",
                    "move",
                    "group",
                    "take off",
                    "put back",
                  ],
                ];
          const what = manages
            ? mine.pick(usual)
            : mine.pick([
                ...["move", "group", "take off", "take off", "put back", "put back"],
                ...["add", "add", "rename", "rename twice", "remove"],
              ]);
          const { id } = theirs.pick(open);
          const cell = theirs.upTo(3) ? id : emailOf(id);
          const save = rename(cell).then((send) => send());
          await save.catch(gaveUp);
          await acts[what]!().catch(gaveUp);
          if (who !== "phone") {
            await self.leave();
            await self.move().catch(gaveUp);
          }
          await delay(mine.upTo(150));
          await self.leave();
        },
        /** Delete a contact on its page or bring it back, and half of the time think again. */
        async move() {
          const { id, name } = moving.pick(loose);
          const link = page.locator(`[id="cell-${id}-name"] button`);
          await showContacts();
          const row = page.locator(`[data-row="${id}"]`);
          const isThere = (await row.count()) && !(await row.getByText("In the trash").count());
          if (isThere && moving.upTo(2)) {
            await select(id);
            await page.getByRole("grid").press("x");
            const ticked = page.getByRole("toolbar", { name: "Selected rows" });
            await ticked.getByRole("button", { name: "Delete" }).press("Enter");
            count(tally, "contacts deleted in the table");
            await page
              .getByRole("dialog", { name: `${name} is in the trash` })
              .first()
              // Without one somebody else was quicker, and the step before this would go back.
              .getByRole("button", { name: "Undo" })
              .waitFor();
            if (moving.upTo(2)) return;
            await page.keyboard.press("ControlOrMeta+z");
            count(tally, "moves taken back with the keys");
            return;
          }
          if (await link.count()) await link.first().press("Enter");
          else {
            // Whoever had it open finds it on Home.
            await button("Home").first().press("Enter");
            const recent = page.getByRole("region", { name: "Recently visited" });
            await recent.getByRole("button", { name }).press("Enter");
          }
          const title = page.locator("h2").getByText(name, { exact: true });
          await title.waitFor();
          const restore = button("Restore");
          const isBack = await restore.isVisible();
          if (isBack) await restore.press("Enter");
          else {
            await button("More").press("Enter");
            await page.getByRole("menuitem", { name: "Delete" }).press("Enter");
          }
          count(tally, isBack ? "contacts brought back" : "contacts deleted");
          if (moving.upTo(2)) return;
          const said = page.getByRole("dialog", {
            name: `${name} is ${isBack ? "back" : "in the trash"}`,
          });
          // The newest is the first, and one from before can say the same.
          await said.getByRole("button", { name: "Undo" }).first().press("Enter");
          count(tally, "moves taken back");
        },
        /** Close whatever is open. Only a removal under way stays until there is an answer. */
        async leave() {
          for (let i = 0; i < 80; i++) {
            if (
              !(await page
                .locator(
                  '[role="dialog"]:not([aria-modal="false"]), [role="alertdialog"], [role="menu"]',
                )
                .count())
            )
              return;
            await page.keyboard.press("Escape");
            await delay(50);
          }
        },
        async reload(cold: boolean) {
          past.push(await watched());
          if (cold) await devices[who].clear();
          await page.reload();
          self.forget();
          await page
            .getByRole("navigation", { name: "Workspace navigation" })
            .first()
            .waitFor({ state: "attached", timeout: 8000 });
        },
        async elsewhere() {
          const switcher = page.getByRole("button", { name: /, Switch workspace$/ }).first();
          const go = async (to: string) => {
            // They came while the instance was away, which only says so and offers this.
            const again = button("Retry");
            for (let i = 0; i < 40 && !(await switcher.isVisible()); i++) {
              if (await again.isVisible()) await again.press("Enter").catch(gaveUp);
              else if (who === "phone") {
                // There the name of the workspace is only on Home.
                await drawer();
                await page
                  .getByRole("dialog")
                  .getByRole("button", { name: "Home" })
                  .press("Enter")
                  .catch(gaveUp);
              }
              await delay(200);
            }
            await switcher.press("Enter");
            await delay(100);
            await page.getByRole("menuitem", { name: new RegExp(`^${to} `) }).press("Enter");
            await page
              .getByRole("button", { name: new RegExp(`^${to}( W\\d+)?, Switch workspace$`) })
              .first()
              .waitFor();
          };
          await go(other);
          await delay(mine.upTo(400));
          await go(here);
        },
      };
      return self;
    }
    type Client = Awaited<ReturnType<typeof client>>;
    const clients = Object.fromEntries(
      await Promise.all(everyone.map(async (who) => [who, await client(who)] as const)),
    ) as Record<Who, Client>;
    for (const { tile } of Object.values(clients).filter((c) => c.who !== "phone"))
      await tile((await readAll(owner)).blocks[0]!.block_id).waitFor({ timeout: 10000 });

    /** Two of them have the same block, or the workspace, open and save another name at the same moment. */
    async function contest(one: Client, two: Client, id: string) {
      const forms = [one, two].map((c) => c.rename(id));
      await Promise.allSettled(forms);
      await Promise.all(forms.map((form) => form.then((save) => save()).catch(gaveUp)));
      count(tally, "two names at once");
      await Promise.all([one, two].map((c) => c.leave()));
    }
    /** When the instance went back, and where its copy ends. */
    let restored: { at: number; position: number; revision: number } | undefined;
    /** Where someone's access ended, and what they had asked for by then. */
    let ended = { at: Infinity, revision: Infinity, wanted: [] as Wanted[] };
    const endAccess = (...gone: Client[]) => {
      const at = database.sql(`SELECT sync_position FROM workspaces WHERE id='${workspace_id}'`);
      ended = {
        ...{ at: Number(at), revision: revision() },
        wanted: wanted.filter((w) => gone.some((c) => c.who === w.who)),
      };
    };
    const kept = `kept_${String(seed)}`;
    const records = recordCopies(workspace_id, kept);
    const copy = () =>
      database.sql(`CREATE TABLE ${kept}_blocks AS SELECT * FROM blocks WHERE workspace_id='${workspace_id}';
        CREATE TABLE ${kept}_changes AS SELECT * FROM changes WHERE workspace_id='${workspace_id}';
        CREATE TABLE ${kept}_layouts AS SELECT l.* FROM layouts l JOIN memberships m ON m.id=l.membership_id
          WHERE m.workspace_id='${workspace_id}';
        CREATE TABLE ${kept}_at AS SELECT sync_position, name, named_at
          FROM workspaces WHERE id='${workspace_id}'; ${records.copy("then")}`);
    /** The copy is from before everything, or it ends where somebody's change begins. */
    const justBefore = event === "restored history" && chance.next() < 0.5;
    if (event === "restored history" && !justBefore) copy();
    const { desk, phone, dev, cam } = clients;
    /** Without a way back in this run. */
    const isGone = (c: Client) => event === "transfer and departure" && c.isOver();
    const happen: Record<Event, () => Promise<unknown>> = {
      restart: async () => {
        if (chance.next() < 0.5) running.kill();
        else await running.stop();
        await delay(300 + chance.upTo(900));
        running = await launch(database, port);
      },
      "restored history": async () => {
        const id = justBefore && Object.keys((await dev.now()).blocks).toSorted()[0];
        const save = id ? await dev.rename(id).catch(gaveUp) : undefined;
        if (justBefore) {
          copy();
          const { length } = dev.net.heard;
          await save?.().catch(gaveUp);
          // They may have heard that it is saved, and nothing else since.
          for (let i = 0; i < 40 && dev.net.heard.length === length; i++) await delay(10);
        } else await delay(200);
        // Cam looks at a name that will never have been.
        await cam.showContacts().catch(gaveUp);
        await work(quiet);
        await delay(200);
        const at = Date.now();
        database.sql(`SET session_replication_role=replica; BEGIN;
          SELECT FROM workspaces WHERE id='${workspace_id}' FOR UPDATE;
          CREATE TABLE ${kept}_lost AS SELECT * FROM changes WHERE workspace_id='${workspace_id}';
          CREATE TABLE ${kept}_lost_own AS SELECT * FROM own_history WHERE workspace_id='${workspace_id}';
          DELETE FROM own_history WHERE workspace_id='${workspace_id}'
            AND position > (SELECT sync_position FROM ${kept}_at);
          DELETE FROM blocks WHERE workspace_id='${workspace_id}';
          DELETE FROM changes WHERE workspace_id='${workspace_id}';
          DELETE FROM layouts WHERE membership_id IN (SELECT id FROM memberships WHERE workspace_id='${workspace_id}');
          INSERT INTO blocks SELECT * FROM ${kept}_blocks;
          INSERT INTO changes SELECT * FROM ${kept}_changes;
          INSERT INTO layouts SELECT * FROM ${kept}_layouts;
          UPDATE workspaces w SET sync_position=k.sync_position, name=k.name, named_at=k.named_at
            FROM ${kept}_at k WHERE id='${workspace_id}';
          ${records.copy("lost")} ${records.restore("then")}
          COMMIT`);
        restored = {
          at,
          position: Number(database.sql(`SELECT sync_position FROM ${kept}_at`)),
          revision: revision(),
        };
      },
      "revoked and back": async () => {
        const id = Object.keys((await dev.now()).blocks).toSorted()[0];
        const save = id ? await dev.rename(id).catch(gaveUp) : undefined;
        const members = JSON.parse(await expect(await owner.list(), 200)) as Parameters<
          typeof owner.remove
        >[0][];
        const saving = save?.().catch(gaveUp);
        await delay(chance.upTo(60));
        dev.over();
        await expect(await owner.remove(members.find((m) => m.username === "dev")!), 204);
        endAccess(dev);
        await saving;
        await dev.page
          .getByRole("heading", { name: "Your access to this workspace ended" })
          .waitFor({ timeout: 12000 });
        const { secret } = await inviter(owner).link("admin");
        await expect(await holdsLink.accept(secret, accounts.dev), 200);
        // The page looks for other workspaces now and then, and when someone looks at it.
        await setVisible(dev.page, false);
        await setVisible(dev.page, true);
        await dev.page.evaluate(() => window.dispatchEvent(new Event("focus")));
        await dev.button(new RegExp(`^Open ${here}`)).waitFor({ timeout: 8000 });
        // What they had not finished went with the membership before.
        dev.forget();
        await dev.button(new RegExp(`^Open ${here}`)).press("Enter");
        await dev.page
          .getByRole("navigation", { name: "Workspace navigation" })
          .first()
          .waitFor({ state: "attached", timeout: 8000 });
      },
      "transfer and departure": async () => {
        const id = Object.keys((await desk.now()).blocks).toSorted()[0];
        const save = id ? await desk.rename(id).catch(gaveUp) : undefined;
        const members = JSON.parse(await expect(await owner.list(), 200)) as Parameters<
          typeof owner.remove
        >[0][];
        const mine = holder(owner);
        await expect(await mine.transfer(members.find((m) => m.username === "dev")!), 204);
        const saving = save?.().catch(gaveUp);
        await delay(chance.upTo(60));
        for (const one of [desk, phone]) one.over();
        await expect(await mine.leave(), 204);
        endAccess(desk, phone);
        await saving;
      },
      "switch while saving": async () => {
        const id = Object.keys((await desk.now()).blocks).toSorted()[0];
        if (id)
          await desk
            .rename(id)
            .then((save) => save())
            .catch(gaveUp);
        await desk.leave();
        await desk.elsewhere();
      },
      sleep: async () => {
        for (const one of [phone, cam]) await setVisible(one.page, false);
        await delay(1500);
        for (const one of [phone, cam]) await setVisible(one.page, true);
      },
      "cold start": () => Promise.all([dev.reload(true), cam.reload(true)]),
      "warm start": async () => {
        await setVisible(dev.page, false);
        await delay(200);
        await Promise.all([dev.reload(false), cam.reload(false)]);
      },
      "removed twice": async () => {
        const id = (await readAll(owner)).blocks.find((b) => !b.personal)?.block_id;
        if (!id) return;
        const save = dev.rename(id);
        const shown = [desk, phone].map((c) => c.show(id));
        await Promise.allSettled([save, ...shown]);
        await Promise.all([
          save.then((send) => send()).catch(gaveUp),
          ...[desk, phone].map((c, i) => shown[i]!.then(() => c.remove(id)).catch(gaveUp)),
        ]);
        await Promise.all([desk, phone, dev].map((c) => c.leave()));
      },
      // More than the instance names one by one, with one that everybody has on screen.
      import: async () => {
        const saw = (await contactsOf(owner)).records.find((c) => c.id === quiet.id)!.first_name!;
        const want = `I${String(++made)}`;
        await saveContacts(owner, [
          { id: quiet.id, edit: [{ field: "first_name", saw, want }] },
          ...Array.from({ length: 220 }, (_, i) => ({
            ...{ id: crypto.randomUUID(), add: { first_name: `Z${String(made)}-${String(i)}` } },
          })),
        ]).then((response) => expect(response, 200));
      },
    };

    const first = (await readAll(owner)).blocks[1]!.block_id;
    await contest(desk, dev, first);
    await contest(desk, dev, WORKSPACE);
    await contest(desk, dev, contacts[0]!.id);
    await contest(desk, dev, emailOf(contacts[0]!.id));
    // A lost request can leave each of them with what is saved, and then nothing was broken.
    if (breaks?.startsWith("an edit of")) {
      const isBlock = breaks === "an edit of a block that says it saw the latest";
      for (let i = 0; i < 10 && !isBroken(); i++) {
        // Whoever has no answer cannot type there again until they ask for one.
        for (const { page } of [desk, dev])
          for (let left = 20; left; left--) {
            if (/^(no table)?$/.test(await page.evaluate(isBlock ? tidy : tidyContacts))) break;
            await delay(100);
          }
        await contest(desk, dev, isBlock ? first : open[0]!.id);
      }
    }
    const busy: Record<Event, Who[]> = {
      restart: [],
      "restored history": justBefore ? ["dev", "cam"] : ["cam"],
      "revoked and back": ["dev"],
      "transfer and departure": ["desk", "phone"],
      "switch while saving": ["desk"],
      sleep: ["phone", "cam"],
      "cold start": ["dev", "cam"],
      "warm start": ["dev", "cam"],
      "removed twice": ["desk", "phone", "dev"],
      import: [],
    };
    // And something smaller before or after it. Whoever left has nothing to do after it.
    const middle = rounds >> 1;
    const more = chance.pick(smaller.filter((one) => one !== event && one !== "import"));
    const plan: Partial<Record<number, Event>> = {
      [event === "transfer and departure" || chance.next() < 0.5 ? middle - 1 : middle + 1]: more,
      [middle]: event,
    };
    for (let round = 0; round < rounds; round++) {
      const what = plan[round];
      const able = Object.values(clients).filter(
        (c) => !(what && busy[what].includes(c.who)) && !isGone(c),
      );
      await Promise.all([
        ...able.map((c) => c.act()),
        work(agent.pick(open)).then(moveOne).then(nameTwice).then(renameCompany),
        ...(what ? [happen[what]().then(() => count(tally, what))] : []),
      ]);
      // In the new history too, where some still have the old one on screen.
      if (what === "restored history") {
        const block = (await readAll(owner)).blocks.filter((b) => !b.personal)[2];
        if (block) await contest(desk, dev, block.block_id);
        await contest(desk, dev, WORKSPACE);
        await contest(desk, dev, contacts[0]!.id);
      }
    }

    // Now nothing is in the way any more.
    for (const { net } of Object.values(clients)) net.calm();
    const problems: string[] = [];
    /**
     * Poll until it is so. What it still says when the time is over is the failure. The time is that
     * between the checks. Slow ones, such as those that load a page, end after four times as long.
     */
    async function until(what: string, within: number, check: () => Promise<string>) {
      const latest = performance.now() + 4 * within;
      for (let waited = 0; ; waited += 50) {
        const left = await check();
        if (!left) return true;
        if (waited >= within || performance.now() > latest) {
          problems.push(`${what}: ${left}`);
          return false;
        }
        await delay(50);
      }
    }
    await Promise.all(
      Object.values(clients).map((c) =>
        isGone(c)
          ? until(`${c.who} still has access`, 12000, async () =>
              (await c.now()).ended ? "" : "open",
            )
          : until(`${c.who} is not settled`, 20000, () => c.page.evaluate(tidy)),
      ),
    );

    const compare = async (c: Client) => {
      const place = await accounts[people[c.who].username].enter(workspace_id);
      await until(`${c.who} differs`, 10000, async () => {
        // The last request may have been lost only after they looked, and the page says so.
        const open = await c.page.evaluate(tidy);
        if (open) return `it still has ${open}`;
        await c.drawer();
        const fresh = await readAll(place);
        const seen = await c.now();
        const rail = expectedRail(fresh);
        const difference = (what: string, a: unknown, b: unknown) =>
          JSON.stringify(a) === JSON.stringify(b)
            ? ""
            : `${what} is ${JSON.stringify(a)} and not ${JSON.stringify(b)}. `;
        const folded = rail.map(({ inside, ...rest }, i) =>
          !inside
            ? rest
            : seen.rail[i]?.count === undefined
              ? { ...rest, inside }
              : { ...rest, count: inside.length },
        );
        const names = new Set([
          "Home",
          "Help",
          "Get started",
          "New tab",
          "Contacts",
          "Recent changes",
          ...loose.map(({ name }) => name),
          "Unavailable block",
          ...fresh.blocks.map((b) => b.name),
        ]);
        const at = seen.page && fresh.blocks.find((b) => b.name === seen.page!.name);
        return (
          (seen.workspace === undefined
            ? ""
            : difference("the workspace", seen.workspace, fresh.workspace.name)) +
          difference("the rail", seen.rail, folded) +
          (seen.tabs.every((t) => names.has(t))
            ? ""
            : `a tab is one of ${seen.tabs.join(", ")}. `) +
          (seen.page ? difference("the page", seen.page.destination, at?.destination) : "")
        );
      });
      // Search and Home say the same as the list.
      if (c.who !== "phone") {
        await c.leave();
        await c.page.keyboard.press("Control+k");
        await c.page.getByRole("combobox").waitFor();
        await until(`${c.who} finds something else`, 3000, async () => {
          const found = await c.page.evaluate(() =>
            Array.from(document.querySelectorAll('[role="option"][id^="result-block-"]'), (o) =>
              [
                o.id.replace("result-block-", ""),
                o.querySelector(":scope > span:nth-of-type(2)")!.textContent,
              ].join(" "),
            ).toSorted(),
          );
          const { blocks } = await readAll(place);
          const all = blocks.map((b) => `${b.block_id} ${b.name}`).toSorted();
          return JSON.stringify(found) === JSON.stringify(all)
            ? ""
            : `${found.join()} and not ${all.join()}`;
        });
        await c.page.keyboard.press("Escape");
      }
      // What this device keeps may be a moment older, and is whole all the same.
      await setVisible(c.page, false);
      await until(`${c.who} keeps something else`, 5000, async () => {
        const list = (await devices[c.who].found()).find(
          ({ key }) => key[2] === workspace_id,
        )?.list;
        if (!list) return "nothing";
        const { layout } = await readAll(place);
        const changes = JSON.parse(
          database.sql(`SELECT coalesce(json_agg(json_strip_nulls(json_build_object('position', position,
              'mark', mark, 'removed', removed, 'block', block, 'named', named)) ORDER BY position), '[]')
            FROM ${everyChange()} WHERE workspace_id='${workspace_id}' AND position <= ${String(list.position)}
              AND (member IS NULL OR member = '${place.context.membership_id}')`),
        ) as { position: number; mark: string; removed?: string; block?: Block; named?: string }[];
        let called = { name: here, version: 0 };
        // What someone did to their own rail, or to a personal block of theirs, takes a position
        // too, and changes nothing here.
        let then: Block[] = [];
        for (const change of changes)
          if (change.removed) then = then.filter((b) => b.block_id !== change.removed);
          else if (change.named) called = { name: change.named, version: change.position };
          else if (change.block) {
            const { block } = change;
            const at = then.findIndex((b) => b.block_id === block.block_id);
            // One that everyone got just now is new, also in the place of its former owner.
            const shared = then[at]?.personal && !block.personal;
            if (shared) then = then.toSpliced(at, 1);
            then = at < 0 || shared ? [...then, block] : then.with(at, block);
          }
        const plain = (blocks: Block[]) =>
          JSON.stringify(blocks.map((b) => [b.block_id, b.version, b.name, b.destination]));
        const mark = database.sql(`SELECT mark FROM changes
          WHERE workspace_id='${workspace_id}' AND position = ${String(list.position)}`);
        return mark === list.mark &&
          plain(then) === plain(list.blocks) &&
          isDeepStrictEqual(called, list.workspace) &&
          (layout.version > list.position || isDeepStrictEqual(layout, list.layout))
          ? ""
          : `position ${String(list.position)}`;
      });
    };
    async function settleContacts(c: Client) {
      await setVisible(c.page, true);
      await c.leave();
      await c.showContacts();
      await until(`${c.who} is not settled in the contacts`, 10000, () =>
        c.page.evaluate(tidyContacts),
      );
    }
    async function compareContacts(c: Client) {
      const place = await accounts[people[c.who].username].enter(workspace_id);
      // A list pauses ten times as long as its last answer took, and a lost one before that adds to
      // it. On a busy machine that took up to 34 seconds. One that missed a change stays wrong.
      await until(`${c.who} has other contacts`, 40000, async () => {
        const open = await c.page.evaluate(tidyContacts);
        if (open) return `it still has ${open}`;
        // The beginning is enough of an import. Those whom people changed come first.
        const seen = await c.page.evaluate(table);
        const [shown, fresh] = [
          { ...seen, rows: seen.rows.slice(0, 10) },
          asTable(await contactsOf(place), 10, c.who === "phone"),
        ];
        return isDeepStrictEqual(shown, fresh)
          ? ""
          : `${JSON.stringify(shown)} and not ${JSON.stringify(fresh)}`;
      });
    }
    /**
     * The page of each contact that moved, Recent changes and the trash say the same as in another
     * tab, which reads all of it anew. The first one is never loaded again, as that would put it right.
     */
    async function comparePages(c: Client) {
      const { href } = new URL(c.page.url());
      const other = await c.page.context().newPage();
      /** What a page says, with everything in it that can be opened. */
      const read = async (page: Page, isTrash: boolean) => {
        if (isTrash) {
          const window = page.getByRole("dialog", { name: "Trash", exact: true });
          if (!(await window.isVisible())) await openTrash(page);
          return window.innerText();
        }
        const sheet = page.locator("#sheet");
        await sheet.getByRole("listitem").first().waitFor();
        await page.locator("#sheet .skeleton").first().waitFor({ state: "detached" });
        // A record has all that happened to it in a tab of its own, and its first tab a part of it.
        const tab = page.getByRole("tab", { name: "Activity", exact: true });
        const first = (await tab.count()) ? await sheet.innerText() : "";
        if (first) await tab.press("Enter");
        await page.evaluate(async () => {
          const closed = () =>
            Array.from(
              document.querySelectorAll<HTMLElement>(
                '[aria-label="Activity"] button[aria-expanded="false"]',
              ),
            );
          for (let all = closed(); all.length; all = closed()) {
            all.forEach((button) => button.click());
            await new Promise((drawn) => setTimeout(drawn, 50));
          }
        });
        const text = `${first}\n${await sheet.innerText()}`;
        if (first) await page.getByRole("tab", { name: "Overview", exact: true }).press("Enter");
        // Only who came from a list has a place in it.
        return text.replace(/^[\d,]+ of [\d,]+ in .*\n+/gm, "");
      };
      for (const place of [
        "crm-contacts",
        "crm-changes",
        ...loose.map(({ id }) => `record-contact-${id}`),
      ]) {
        const isTrash = place === "crm-contacts";
        const to = new URL(`?page=${place}`, href).href;
        // Without a reload, as somebody goes there by themselves.
        await c.page.evaluate((to) => {
          history.pushState({}, "", to);
          window.dispatchEvent(new PopStateEvent("popstate", { state: {} }));
        }, to);
        const isSame = await until(
          `${c.who} has another ${isTrash ? "trash" : place}`,
          10000,
          async () => {
            // A page that trusts no answer any more reads for ever.
            if (await c.page.locator("#sheet .skeleton").count()) return "it still loads";
            await other.goto(to);
            const fresh = await read(other, isTrash);
            // It can begin to load again after the first look.
            const shown = (await read(c.page, isTrash).catch(gaveUp)) ?? "it still loads";
            return shown === fresh ? "" : `${shown}\nand not\n${fresh}`;
          },
        );
        // The others would only say the same.
        if (!isSame) break;
        if (isTrash) await c.leave();
      }
      await other.close();
      const told = await c.page.getByText(/^Could not confirm/).count();
      if (told) problems.push(`${c.who} still asks about a contact that moved`);
    }
    // Someone can remove a block while a change to it is on its way. The page shows what is
    // saved then, and can only say that the change was not once it has the answer.
    const answered = async (c: Client) => {
      for (let i = 0; i < 2; i++) {
        if (c.net.isWaiting()) return "a request";
        const left = await c.page.evaluate(tidy);
        if (left) return left;
        await delay(20);
      }
      return "";
    };
    const left = Object.values(clients).filter((c) => !isGone(c));
    await Promise.all(
      left.map(async (c) => {
        await until(`${c.who} waits for an answer`, 10000, () => answered(c));
        // The tab of a phone can have the name of a contact that still waits for an answer.
        if (c.who === "phone") await settleContacts(c);
        await compare(c);
        await settleContacts(c);
      }),
    );
    // Once more with nothing after it, because the next change would bring the list up to date.
    if (event === "import") {
      // A list pauses ten times as long as it took to read, and the network made some of them
      // slow. One that still has to run would find the import by itself.
      await delay(10000);
      await happen.import();
    }
    // The same for a company, which every later look at one of its contacts brings along.
    await renameCompany();
    await Promise.all(left.map(compareContacts));
    await Promise.all(left.filter((c) => c.who !== "phone").map(comparePages));

    // What the instance recorded, against what each person saw and asked for. After a
    // restore there are two histories, and each has to be right.
    type Named = { position: number; id: string; name: string };
    /** Every name that each block and the workspace had, in order. */
    type Names = Record<string, string[]>;
    function namesIn(changes?: string, own?: string, changed = "changed_records"): Names {
      const ofBlocks = JSON.parse(
        database.sql(`SELECT coalesce(json_agg(json_build_object('position', position,
            'id', coalesce(block->>'block_id', '${WORKSPACE}'), 'name', coalesce(block->>'name', named))
            ORDER BY position), '[]')
          FROM ${everyChange(changes, own)} WHERE workspace_id='${workspace_id}'
            AND (block IS NOT NULL OR named IS NOT NULL)`),
      ) as Named[];
      const ofContacts = JSON.parse(
        database.sql(`SELECT coalesce(json_agg(json_build_object('position', c.revision,
            'id', c.record_id || CASE f->>'field' WHEN 'main_email' THEN ' email' ELSE '' END,
            'name', f->>'after') ORDER BY c.revision), '[]')
          FROM ${changed} c, jsonb_array_elements(c.fields) f
          WHERE c.workspace_id='${workspace_id}' AND f->>'field' IN ('first_name', 'main_email')`),
      ) as Named[];
      const names: Names = {
        [WORKSPACE]: [here],
        ...Object.fromEntries(
          contacts.flatMap((c) => [
            [c.id, [c.name]],
            [emailOf(c.id), [c.emails[0]!]],
          ]),
        ),
      };
      const history = [
        ...ofBlocks.map((one) => ({ ...one, last: ended.at })),
        ...ofContacts.map((one) => ({ ...one, last: ended.revision })),
      ];
      for (const { position, id, name, last } of history) {
        const all = (names[id] ??= []);
        const before = all.at(-1);
        if (before === name) continue;
        if (all.includes(name)) problems.push(`${name} was saved twice`);
        all.push(name);
        const by = wanted.find((w) => w.name === name);
        if (by && position > last && ended.wanted.includes(by))
          problems.push(`${name} was saved after its author's access ended`);
        if (before !== undefined && blind(id, before, name))
          problems.push(`${by!.who} replaced ${before} by ${name}, and never saw it`);
      }
      return names;
    }
    const names = namesIn();
    // Nobody who changed another address of a contact took one of these away.
    const gone = database.sql(`SELECT string_agg(f->>'after', ', ')
      FROM changed_records c, jsonb_array_elements(c.fields) f
      WHERE c.workspace_id='${workspace_id}' AND f->>'after' LIKE '%@${byAgent}'
        AND NOT EXISTS (SELECT FROM identities i WHERE i.workspace_id=c.workspace_id
          AND i.record_id=c.record_id AND i.key=f->>'after')`);
    if (gone) problems.push(`${gone} went away with another address`);
    // Whoever named a new company second found that of the first.
    const twins = database.sql(`SELECT string_agg(DISTINCT a.name, ', ') FROM companies a
      JOIN companies b USING (workspace_id, name)
      WHERE a.workspace_id='${workspace_id}' AND a.id<>b.id`);
    if (twins) problems.push(`There are two of ${twins}`);
    /** What there was until the restore. Nothing else of it is left. */
    const lost = restored
      ? namesIn(`${kept}_lost`, `${kept}_lost_own`, `${kept}_lost_changed_records`)
      : {};
    if (restored) {
      const after = `position > ${String(restored.position)}`;
      const revised = `revision > ${String(restored.revision)}`;
      const again = new Set(
        JSON.parse(
          database.sql(`SELECT coalesce(json_agg(done), '[]') FROM (
            SELECT l.operation_id || ' ' || l.mark AS done
            FROM ${kept}_lost l JOIN changes c USING (workspace_id, operation_id)
            WHERE l.${after} AND c.${after}
            UNION ALL SELECT l.operation_id || ' ' || l.mark
            FROM ${kept}_lost_record_changes l
            JOIN record_changes c USING (workspace_id, operation_id)
            WHERE l.${revised} AND c.${revised}) again`),
        ) as string[],
      );
      // Whoever had heard that it was saved has to be asked first. Without that a page may
      // repeat it: it knew of nothing that the copy does not have.
      for (const { who, net } of Object.values(clients))
        for (const { operation, mark } of net.heard) {
          count(tally, "changes known to be saved");
          if (again.has(`${operation} ${mark}`))
            problems.push(`What ${who} did in ${operation} came back by itself`);
        }
    }

    // Everyone was told what a personal block is from when it was shared, and nothing it was before.
    const shared = ["changes", ...(restored ? [`${kept}_lost`] : [])].map((changes) =>
      database.sql(`SELECT coalesce(json_agg(json_build_array(block->>'name', block->>'destination')), '[]')
        FROM ${changes} WHERE workspace_id='${workspace_id}' AND block IS NOT NULL`),
    );
    for (const [name, at] of shared.flatMap((text) => JSON.parse(text) as [string, string][]))
      forEveryone.add(name).add(new URL(at).host);

    for (const c of Object.values(clients)) {
      const all = [...c.past, await c.watched()];
      const mine = wanted.filter((w) => w.who === c.who);
      const own = new Set(mine.map((w) => w.name));
      // Nothing goes back to an older name, whatever the network did. Only the restore takes
      // a page back, once and not before it happened. What is gone then is never shown again.
      for (const id of new Set(all.flatMap((w) => Object.keys(w.shown)))) {
        const shown = all.flatMap((w) => w.shown[id] ?? []).filter(({ name }) => !own.has(name));
        const goesBack = (part: typeof shown, order: string[] = [], gone: string[] = []) => {
          let at = -1;
          for (const { name } of part) {
            const next = order.indexOf(name);
            if (next < 0 && gone.includes(name)) return `is still ${name}`;
            if (next < 0) continue;
            if (next < at) return `went back from ${order[at]!} to ${name}`;
            at = next;
          }
          return "";
        };
        let wrong = goesBack(shown, restored ? lost[id] : names[id]);
        if (restored)
          for (let i = 0; wrong && i <= shown.length; i++)
            if (i === shown.length || shown[i]!.at >= restored.at)
              wrong =
                goesBack(shown.slice(0, i), lost[id]) ||
                goesBack(shown.slice(i), names[id], lost[id]);
        if (wrong) problems.push(`${c.who} saw a name that ${wrong}`);
      }
      // Whatever was not saved, its author was told, after they asked for it. A page forgets
      // what it had not finished when it is reloaded, and when access ends.
      for (const id of new Set(mine.map((w) => w.block_id))) {
        const last = mine.findLast((w) => w.block_id === id)!;
        if (names[id]?.includes(last.name)) continue;
        if (last.at <= c.forgot() || isGone(c)) continue;
        // They removed the block after that, and with it what they wanted for it.
        if ((c.dropped.get(id) ?? 0) >= last.at) continue;
        count(tally, "names refused");
        const isTold = (what: string, since: number) =>
          all.some(({ told }) => (told[what] ?? 0) >= since);
        // The notice calls the block what it was called where the page was, or what they
        // called it.
        const labels = [
          ...(id === WORKSPACE ? ["the workspace name"] : []),
          ...(names[id] ?? []),
          ...(lost[id] ?? []),
          ...wanted.filter((w) => w.block_id === id).map((w) => w.name),
        ];
        if (labels.some((n) => isTold(n, last.at))) continue;
        // It was saved, they knew it, and the restore took it back. The page says that.
        const isUndone = restored && lost[id]?.includes(last.name);
        if (isUndone && isTold("Restored workspace", Math.max(restored!.at, last.at))) {
          count(tally, "names undone");
          continue;
        }
        problems.push(`${c.who} was not told that ${last.name} was not saved`);
      }
      const text = (await Promise.all(c.bodies)).join("\n");
      const account = people[c.who].username;
      for (const { who, name } of folders)
        if (people[who].username !== account && text.includes(name))
          problems.push(`${c.who} was told of a folder of ${who}`);
      if (account === "cam" && text.includes(secret)) problems.push(`Cam was told of ${other}`);
      // Nor does anyone hear of what somebody else has only for themselves, or keep it.
      const kept = await devices[c.who].everything();
      for (const username of new Set(Object.values(people).map((p) => p.username)))
        if (username !== account)
          for (const [what] of (text + kept).matchAll(
            new RegExp(
              `\\w+(?: of ${username}(?: in \\d+)?|-of-${username}[-\\w]*\\.example)`,
              "g",
            ),
          ))
            if (forEveryone.has(what)) count(tally, "shared blocks told");
            else problems.push(`${c.who} was told of ${what}, which was never for everyone`);
    }
    problems.push(...crashes);
    for (const { page } of Object.values(clients)) await page.close();
    assert(!problems.length, `${label}:\n${problems.join("\n")}\n${JSON.stringify(tally)}`);
    return { seed, event, tally, ms: Math.round(performance.now() - started) };
  }
  return { run, stop: () => running.stop() };
}

/** Each with an event after which it matters, and what the journey says about it then. */
const proofs: { breaks: Break; event: Event; notices: RegExp }[] = [
  ...(["sleep", "restored history"] as const).map((event) => ({
    ...{ breaks: "an edit of a block that says it saw the latest" as const, event },
    notices: /replaced .* and never saw it/,
  })),
  {
    ...{ breaks: "an edit of a contact that says it saw the latest", event: "sleep" },
    notices: /replaced .* and never saw it/,
  },
  {
    ...{ breaks: "an older record as the latest", event: "sleep" },
    notices: /has other contacts/,
  },
  {
    ...{ breaks: "news without the kinds with many changes", event: "import" },
    notices: /has other contacts/,
  },
  {
    ...{ breaks: "news that calls another history the same", event: "restored history" },
    notices: /has other contacts/,
  },
];

/**
 * Each event once, on two instances to take half the time. `SNOWBLOCKS_SEEDS=100-200` runs
 * the seeds from 100 to 199 instead, one after another on each.
 */
export async function browserConverge(databases: Postgres[], browser: Browser, proves = true) {
  const chosen = process.env["SNOWBLOCKS_SEEDS"];
  const [from = 0, to = events.length] = chosen?.split("-").map(Number) ?? [];
  const waiting = Array.from({ length: to - from }, (_, i) => from + i);
  const failed: string[] = [];
  const total: Tally = {};
  async function next(database: Postgres) {
    const { run, stop } = await converging(database, browser);
    for (let seed = waiting.shift(); seed !== undefined; seed = waiting.shift())
      try {
        const report = await run(seed);
        console.log(JSON.stringify(report));
        for (const [what, n] of Object.entries(report.tally)) total[what] = (total[what] ?? 0) + n;
      } catch (error) {
        failed.push(error instanceof Error ? (error.stack ?? error.message) : String(error));
        console.log(failed.at(-1));
      }
    if (proves && !chosen)
      for (let proof = proofs.shift(); proof; proof = proofs.shift()) {
        const { breaks, event, notices } = proof;
        const started = performance.now();
        await assert.rejects(
          run(to + proofs.length, { event, rounds: 3, breaks }),
          ({ message }: Error) => {
            const ms = Math.round(performance.now() - started);
            console.log(JSON.stringify({ breaks, event, ms, said: message.split("\n") }));
            return notices.test(message);
          },
        );
      }
    await stop();
  }
  await Promise.all(databases.map(next));
  assert(!failed.length, `Failed: ${String(failed.length)}`);
  if (!chosen)
    for (const what of [
      ...events,
      ...faults,
      ...["workspace names saved", "blocks taken off", "blocks put back"],
      ...["personal blocks added", "personal names saved", "blocks shared", "shared blocks told"],
      ...["contacts changed", "contacts changed by an agent"],
      ...["addresses changed", "addresses added by an agent"],
      ...["companies renamed by an agent", "companies named twice at once"],
      ...["contacts deleted", "contacts brought back", "moves taken back"],
      ...["contacts deleted in the table", "moves taken back with the keys"],
    ])
      assert(total[what], `There was never ${what}`);
}

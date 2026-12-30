import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import type { Browser, Locator } from "playwright";

import { edit, removed, remove } from "./block-edits.mts";
import { add, added, sales, site, visit, type Block, type Visitor } from "./blocks.mts";
import { post, webOrigin } from "./support.mts";
import { expect, inTheMiddle, seedTeam, signIn } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

const desktop = { width: 1200, height: 768 };

/**
 * Find a saved block from Home, search, a link and restored tabs. Each case
 * starts with a browser of its own. None of this may open the app a block leads
 * to, or say anything about a workspace the person cannot open.
 */
export async function browserFind(database: Postgres, browser: Browser) {
  const { running, instance_id } = await seedTeam(database, "find-browser");
  const origin = await webOrigin("127.0.0.1", running.url);
  const outside = await site();
  const alexApi = await signIn(running.url, instance_id, "alex");
  const beaApi = await signIn(running.url, instance_id, "bea");
  const north = await alexApi.enter("North");
  const south = await alexApi.enter("South");
  const save = async (place: typeof north, name: string, at = name.toLowerCase()) =>
    (await added(await add(place, { ...sales, name, destination: outside.url + at }))).block;
  const blocks: Record<string, Block> = {};
  for (const name of ["Sales", "Wiki", "Mail", "Docs", "Chat", "Billing"])
    blocks[name] = await save(north, name);
  const southSales = await save(south, "Sales", "south-sales");
  await save(south, "Orchard ledger", "orchard");

  const address = (id: string) => `${origin}/instances/${instance_id}/workspaces/${id}`;
  const northUrl = address(north.context.workspace_id);
  const southUrl = address(south.context.workspace_id);
  const linkTo = (id: string, workspace = northUrl) => `${workspace}?page=block-${id}`;
  const role = (username: string, to: string) =>
    database.sql(`UPDATE memberships m SET role='${to}' FROM accounts a, workspaces w
      WHERE a.id=m.account_id AND w.id=m.workspace_id AND w.name='North' AND a.username='${username}'`);

  const consoles: string[] = [];
  let arriving: Promise<unknown> = Promise.resolve();
  async function start(username: string, viewport = desktop, link = northUrl) {
    const workspace = link.startsWith(northUrl) ? "North" : "South";
    // One at a time, because the instance limits how many it checks at once.
    const arrival = arriving.then(() => visit(browser, link, workspace, username, viewport));
    arriving = arrival.catch(() => {});
    const visitor = await arrival;
    const { context, button } = visitor;
    context.on("console", (message) => consoles.push(message.text()));
    context.on("weberror", (error) => consoles.push(String(error.error())));
    const on = (page: Visitor["page"]) => ({
      ...visitor,
      page,
      input: page.getByRole("combobox"),
      options: page.getByRole("option"),
      option: (name: string) => page.getByRole("option", { name }),
      selected: page.getByRole("option", { selected: true }),
      window: page.getByRole("dialog"),
      preview: page.getByRole("complementary", { name: "Preview" }),
      cards: page.getByRole("region", { name: "Recently visited" }).getByRole("button"),
      /** The name on each card, above where it leads. */
      recent: () =>
        page
          .getByRole("region", { name: "Recently visited" })
          .getByRole("button")
          .evaluateAll((all) =>
            all.map((card) => (card as HTMLElement).innerText.split(/\n+/).at(-2)),
          ),
      tabs: () =>
        page.getByRole("tab").evaluateAll((all) => all.map((tab) => tab.getAttribute("title"))),
      focused: (locator: Locator) => locator.and(page.locator(":focus")).waitFor(),
      /** The keyboard is somewhere on the page, not lost with what it was on. */
      keepsFocus: () =>
        page.waitForFunction(() =>
          document.querySelector("#sheet")?.contains(document.activeElement),
        ),
      go: async (url: string) => {
        await page.goto(url);
      },
      searchFor: async (text: string) => {
        // The keyboard goes back to the page a moment after a window closes.
        await page.getByRole("dialog").waitFor({ state: "hidden" });
        await page.waitForTimeout(100);
        await page.keyboard.press("Control+k");
        await page.getByRole("combobox").fill(text);
      },
      signOut: async () => {
        await button("Settings").press("Enter");
        await button("Log out this device").click();
        await button("Sign in").waitFor();
      },
      signIn: async (name: string) => {
        await page.getByLabel("Username").fill(name);
        await page.getByLabel("Password", { exact: true }).fill("synthetic workspace passphrase");
        await button("Sign in").click();
      },
    });
    return { ...on(visitor.page), on };
  }

  /** What stands there for a text that nothing here has, once all records were asked. */
  const unknown = (text: string) => [
    `Search contacts for “${text}”\nCommand`,
    ...["company", "contact", "deal"].map((kind) => `New ${kind} “${text}”\nCommand`),
  ];

  type Cases = Record<string, () => Promise<Visitor>>;
  /** These leave the blocks and each other's access alone. */
  const reading: Cases = {
    "recent places": async () => {
      const alex = await start("alex");
      await alex.says("No recent places yet.");
      // Seven places, one after another. Home keeps the last six.
      for (const name of ["Sales", "Wiki", "Mail", "Docs", "Chat", "Billing"]) {
        await alex.tile(name).press("Enter");
        await alex.heading(name);
      }
      await alex.button("alex, account menu").press("Enter");
      await alex.page.getByRole("menuitem", { name: "Keyboard shortcuts" }).press("Enter");
      await alex.heading("Keyboard shortcuts");
      await alex.button("Home").press("Enter");
      await alex.heading("Welcome back, alex");
      const seven = ["Keyboard shortcuts", "Billing", "Chat", "Docs", "Mail", "Wiki"];
      assert.deepEqual(await alex.recent(), seven);
      // Going back to one moves it to the front.
      await alex.cards.filter({ hasText: "Mail" }).press("Enter");
      await alex.heading("Mail");
      await alex.keepsFocus();
      assert.equal(alex.page.url(), linkTo(blocks.Mail!.block_id));
      await alex.button("Home").press("Enter");
      const order = ["Mail", ...seven.filter((name) => name !== "Mail")];
      assert.deepEqual(await alex.recent(), order);
      // They are still there after closing the page and opening another one.
      const page = await alex.context.newPage();
      await alex.page.close();
      const again = alex.on(page);
      await again.go(northUrl);
      await again.cards.first().waitFor();
      assert.deepEqual(await again.recent(), order);
      await again.cards.filter({ hasText: "Docs" }).click({ modifiers: ["ControlOrMeta"] });
      await page.getByRole("tab", { name: "Docs", selected: true }).waitFor();
      assert.equal(await page.getByRole("tab").count(), 2);
      // This device remembers which places, never what they are called or lead to.
      const stored = await page.evaluate(() => JSON.stringify(localStorage));
      assert(stored.includes(blocks.Docs!.block_id));
      for (const value of ["Docs", "Mail", outside.url, "mail"]) assert(!stored.includes(value));
      assert.equal(alex.context.pages().length, 1);
      // Another workspace has its own.
      await again.go(southUrl);
      await page.getByText("No recent places yet.").waitFor();
      return alex;
    },

    "each window keeps its own tabs": async () => {
      const alex = await start("alex");
      await alex.tile("Sales").press("Enter");
      await alex.heading("Sales");
      // Another window starts from what was used last, then goes its own way.
      const two = alex.on(await alex.context.newPage());
      const at = (window: typeof two, name: string) =>
        window.page.getByRole("heading", { name, exact: true }).waitFor();
      const open = (window: typeof two, name: string, modifiers: ["ControlOrMeta"] | [] = []) =>
        window.page
          .getByRole("button", { name: new RegExp(`^${name}, opens `) })
          .click({ modifiers });
      await two.go(origin);
      await at(two, "Sales");
      await open(two, "Mail", ["ControlOrMeta"]);
      await at(two, "Mail");
      await open(alex, "Docs");
      await at(alex, "Docs");
      for (const reload of [false, true]) {
        if (reload) await Promise.all([alex.page.reload(), two.page.reload()]);
        await at(alex, "Docs");
        await at(two, "Mail");
        assert.deepEqual(await alex.tabs(), ["Docs"]);
        assert.deepEqual(await two.tabs(), ["Sales", "Mail"]);
      }
      await two.page.getByRole("button", { name: "Home", exact: true }).click();
      await two.cards.first().waitFor();
      assert.deepEqual(new Set(await two.recent()), new Set(["Docs", "Mail", "Sales"]));
      // Closing the window used last and opening the app again brings its tabs back.
      await alex.page.close();
      await two.page.close();
      const again = alex.on(await alex.context.newPage());
      await again.go(origin);
      await at(again, "Welcome back, alex");
      assert.deepEqual(await again.tabs(), ["Sales", "Home"]);
      await again.page.getByRole("button", { name: "Back", exact: true }).click();
      await at(again, "Mail");

      return alex;
    },

    "the browser's own Back and Forward": async () => {
      const alex = await start("alex");
      const { page } = alex;
      for (const name of ["Sales", "Wiki"]) {
        await alex.tile(name).press("Enter");
        await alex.heading(name);
      }
      await alex.tile("Mail").click({ modifiers: ["ControlOrMeta"] });
      const shows = async (name: string, tabs: string[], back: boolean, forward: boolean) => {
        await alex.heading(name);
        assert.deepEqual(await alex.tabs(), tabs);
        const shown = name.startsWith("Welcome") ? "Home" : name;
        await page.getByRole("tab", { name: shown, selected: true }).waitFor();
        assert.equal(await alex.button("Back").isEnabled(), back, `Back at ${name}`);
        assert.equal(await alex.button("Forward").isEnabled(), forward, `Forward at ${name}`);
      };
      await shows("Mail", ["Wiki", "Mail"], false, false);
      // It goes back to the tab that was open then, and leaves the other one alone.
      await page.goBack();
      await shows("Wiki", ["Wiki", "Mail"], true, false);
      await page.goBack();
      await shows("Sales", ["Sales", "Mail"], true, true);
      await page.reload();
      await shows("Sales", ["Sales", "Mail"], true, true);
      await page.goForward();
      await shows("Wiki", ["Wiki", "Mail"], true, false);
      await page.goForward();
      await shows("Mail", ["Wiki", "Mail"], false, false);
      return alex;
    },

    "a link wins over saved tabs": async () => {
      const alex = await start("alex", desktop, linkTo(blocks.Sales!.block_id));
      await alex.heading("Sales");
      await alex.tile("Wiki").click({ modifiers: ["ControlOrMeta"] });
      await alex.heading("Wiki");
      await alex.signOut();
      await alex.go(linkTo(blocks.Docs!.block_id));
      await alex.signIn("alex");
      await alex.heading("Docs");
      assert.deepEqual(await alex.tabs(), ["Sales", "Docs"]);
      await alex.button("Home").press("Enter");
      assert.deepEqual(await alex.recent(), ["Docs", "Wiki", "Sales"]);

      // South has a block with the same name. Its address opens nothing here.
      for (const id of [southSales.block_id, crypto.randomUUID()]) {
        await alex.go(linkTo(id));
        await alex.heading("Block unavailable");
        assert.equal(await alex.page.getByRole("link").count(), 0);
        await alex.button("Go Home").press("Enter");
        await alex.heading("Welcome back, alex");
        await alex.keepsFocus();
        assert.deepEqual(await alex.recent(), ["Docs", "Wiki", "Sales"]);
        const stored = await alex.page.evaluate(() => JSON.stringify(localStorage));
        assert(!stored.includes(id), "A block that is not here was remembered");
      }
      await alex.go(northUrl + "?page=block-nothing");
      await alex.heading("Page unavailable");
      await alex.button("Go Home").press("Enter");
      await alex.heading("Welcome back, alex");

      // The next person on this browser finds nothing of Alex's.
      await alex.signOut();
      await alex.signIn("cam");
      await alex.heading("Welcome back, cam");
      await alex.says("No recent places yet.");
      assert.deepEqual(await alex.tabs(), ["Home"]);
      await alex.signOut();
      await alex.signIn("alex");
      await alex.cards.first().waitFor();
      assert.deepEqual(await alex.recent(), ["Docs", "Wiki", "Sales"]);
      return alex;
    },

    "search by keyboard": async () => {
      const alex = await start("alex");
      // Nothing moves under someone who types, from every result to the way on.
      await alex.searchFor("");
      await inTheMiddle(alex.page);
      const many = await alex.options.count();
      const place = await alex.window.boundingBox();
      for (const [text, first, count] of [
        ["wik", "Wiki", 1],
        ["nothing like this", "Search contacts for", 4],
      ] as const) {
        await alex.input.fill(text);
        await alex.selected.filter({ hasText: first }).waitFor();
        // The last of them comes with the answer about the records.
        await alex.options.nth(count - 1).waitFor();
        assert.equal(await alex.options.count(), count);
        assert(many > 1);
        assert.deepEqual(await alex.window.boundingBox(), place, "The search window moved");
      }
      await alex.input.press("Escape");
      await alex.searchFor("wik");
      await alex.preview.getByText(blocks.Wiki!.destination, { exact: true }).waitFor();
      await alex.input.press("Enter");
      await alex.window.waitFor({ state: "hidden" });
      await alex.heading("Wiki");
      // Nothing of South is here except its name, whatever is asked.
      for (const text of ["orchard", "south-sales", southSales.block_id]) {
        await alex.searchFor(text);
        await alex.says("No matches");
        await alex.option(`New deal “${text}”`).waitFor();
        assert.deepEqual(await alex.options.allInnerTexts(), unknown(text));
        await alex.input.press("Escape");
      }
      // A name that nobody has begins a new one, and the keyboard goes along into its window.
      await alex.searchFor("Fjellpost");
      await alex.option("New contact “Fjellpost”").click();
      const name = alex.page.getByRole("dialog", { name: "New contact" }).locator("[name=who]");
      await alex.focused(name);
      assert.equal(await name.inputValue(), "Fjellpost");
      await alex.page.keyboard.press("Escape");
      await alex.searchFor("sales");
      assert.equal(await alex.options.count(), 1);
      await alex.preview.getByText(blocks.Sales!.destination, { exact: true }).waitFor();
      await alex.input.fill("south");
      await alex.selected.filter({ hasText: "South" }).waitFor();
      assert.equal(await alex.options.count(), 1);
      assert.deepEqual((await alex.preview.innerText()).split(/\n+/).filter(Boolean), [
        "South",
        "Switch to this workspace",
      ]);
      await alex.input.press("Enter");
      await alex.heading("South");
      await alex.says("No recent places yet.");
      await alex.searchFor("orchard");
      await alex.option("Orchard ledger").waitFor();
      await alex.input.fill("wiki");
      await alex.says("No matches");
      await alex.input.press("Escape");
      assert.equal(alex.context.pages().length, 1);
      return alex;
    },

    "commands by role": async () => {
      const dev = await start("dev");
      // The role ends while the command is on screen.
      await dev.searchFor("team");
      await dev.option("Team settings").waitFor();
      const inviting = dev.preview.getByText("Members, their roles and invitations");
      await inviting.waitFor();
      role("dev", "editor");
      await dev.recheck();
      await inviting.waitFor({ state: "detached" });
      await dev.preview.getByText("Members and their roles").waitFor();
      // Everyone can add one, if only for themselves.
      await dev.input.fill("add");
      await dev.option("Add to your rail").waitFor();
      role("dev", "admin");
      await dev.context.close();
      const cam = await start("cam");
      await cam.searchFor("");
      await cam.option("Wiki").waitFor();
      assert.equal(await cam.option("New workspace").count(), 0, "An Editor was offered one");
      return cam;
    },

    "someone else's workspace": async () => {
      const bea = await start("bea", desktop, southUrl);
      await bea.tile("Orchard ledger").press("Enter");
      await bea.heading("Orchard ledger");
      const secret = blocks.Billing!;
      const hidden = async () => {
        const content = await bea.page.content();
        for (const value of ["North", "Billing", secret.destination])
          assert(!content.includes(value), "Bea learned about North");
        assert.equal(await bea.page.title(), "Snowblocks");
      };
      await bea.go(linkTo(secret.block_id, southUrl));
      await bea.heading("Block unavailable");
      await hidden();
      await bea.searchFor(secret.block_id);
      await bea.says("No matches");
      await hidden();
      await bea.go(linkTo(secret.block_id));
      await bea.heading("Workspace unavailable");
      await hidden();
      await bea.page.getByRole("link", { name: "Back to Snowblocks" }).press("Enter");
      await bea.heading("South");
      await hidden();
      await bea.page.goBack();
      await bea.heading("Workspace unavailable");
      await hidden();
      for (const membership_id of [
        north.context.membership_id,
        (await beaApi.enter("South")).context.membership_id,
      ])
        await expect(
          await post(
            running.url,
            `workspaces/${north.context.workspace_id}/blocks`,
            { workspace: { ...north.context, actor: beaApi.actor, membership_id }, seen: [] },
            beaApi.cookie,
          ),
          403,
          { error: "forbidden" },
        );
      return bea;
    },
  };
  const changing: Cases = {
    "renamed, then removed": async () => {
      const block = await save(north, "Outreach");
      const alex = await start("alex", desktop, linkTo(block.block_id));
      await alex.heading("Outreach");
      await alex.button("New tab").press("Enter");
      await alex.heading("Welcome back, alex");
      assert.deepEqual(await alex.recent(), ["Outreach"]);
      await alex.searchFor("outreach");
      await alex.option("Outreach").waitFor();
      const { block: renamed } = await added(await edit(north, block, { name: "Forecast" }));
      await alex.says("No matches");
      await alex.input.fill("forecast");
      await alex.option("Forecast").waitFor();
      await alex.input.press("Escape");
      const everywhere = async () => {
        await alex.tile("Forecast").waitFor();
        assert.deepEqual(await alex.recent(), ["Forecast"]);
        assert.deepEqual(await alex.tabs(), ["Forecast", "Home"]);
        assert(!(await alex.page.content()).includes("Outreach"));
      };
      await everywhere();
      await alex.page.reload();
      await everywhere();

      // It is removed while it is the result about to be opened.
      await alex.searchFor("re");
      await alex.selected.filter({ hasText: "Forecast" }).waitFor();
      assert((await alex.options.count()) > 1);
      await removed(await remove(north, renamed));
      await alex.option("Forecast").waitFor({ state: "detached" });
      await alex.input.press("Enter");
      assert(await alex.input.isVisible(), "Something else opened in its place");
      assert.equal(await alex.selected.count(), 0);
      await alex.input.press("Escape");
      const nowhere = async () => {
        await alex.says("No recent places yet.");
        assert.equal(await alex.tile("Forecast").count(), 0);
        assert.deepEqual(await alex.tabs(), ["Home"]);
        const stored = await alex.page.evaluate(() => JSON.stringify(localStorage));
        assert(!stored.includes(block.block_id), "A removed block is still remembered");
      };
      await nowhere();
      await alex.page.reload();
      await nowhere();
      await alex.go(linkTo(block.block_id));
      await alex.heading("Block unavailable");
      await alex.button("Go Home").press("Enter");
      await nowhere();

      return alex;
    },

    "on a phone, until access ends": async () => {
      const cam = await start("cam", { width: 430, height: 800 });
      const { page } = cam;
      const tapSearch = () => page.locator("header").getByRole("button", { name: "Search" }).tap();
      await tapSearch();
      await cam.input.fill("wik");
      await cam.option("Wiki").tap();
      await cam.heading("Wiki");

      // Cam loses North with a result under their thumb.
      await tapSearch();
      await cam.option("Sales").waitFor();
      database.sql(`DELETE FROM memberships m USING accounts a, workspaces w
        WHERE a.id=m.account_id AND w.id=m.workspace_id AND w.name='North' AND a.username='cam'`);
      await cam.recheck();
      await cam.heading("Your access to this workspace ended");
      const nothing = async () => {
        assert.equal(await cam.window.count(), 0);
        const content = await page.content();
        for (const value of ["North", "Wiki", blocks.Wiki!.destination])
          assert(!content.includes(value), "Something of North is still on the page");
        assert.equal(await page.title(), "Snowblocks");
      };
      await nothing();
      await page.getByRole("button", { name: /Open South/ }).tap();
      await cam.heading("South");
      await cam.says("No recent places yet.");
      await nothing();
      await page.goBack();
      await cam.heading("Workspace unavailable");
      await nothing();
      return cam;
    },
  };
  for (const cases of [reading, changing]) {
    const outcomes = await Promise.allSettled(
      Object.entries(cases).map(async ([name, run]) => {
        try {
          await (await run()).context.close();
        } catch (error) {
          throw new Error(`Case "${name}" failed`, { cause: error });
        }
      }),
    );
    const failures = outcomes.flatMap((o) => (o.status === "rejected" ? [o.reason] : []));
    if (failures.length) throw new AggregateError(failures);
  }

  // Looking for a block, previewing it and coming back to it never open it.
  assert.deepEqual(outside.visits, [], "The app a block leads to was contacted");
  outside.close();
  await running.stop();
  const logs =
    consoles.join("\n") +
    running.logs() +
    readFileSync(path.join(database.socket, "data/server.log"), "utf8");
  for (const value of [
    ...Object.keys(blocks).filter((name) => name !== "Chat"),
    "Pipeline",
    "Forecast",
    "Orchard",
    new URL(outside.url).host,
    ...Object.values(blocks).map((block) => block.block_id),
  ])
    assert(!logs.includes(value), "Private block data in diagnostics");
}

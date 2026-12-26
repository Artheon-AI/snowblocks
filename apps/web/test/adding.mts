// The window that adds apps: people tick what they use and add all of it with one button.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import type { Browser } from "playwright";

import { add, added, crm, fillOwn, visit, type Block, type Visitor } from "./blocks.mts";
import { remove } from "./block-edits.mts";
import type { Layout } from "./layout.mts";
import { inLanes, nextRequest, webOrigin } from "./support.mts";
import { expect, inTheMiddle, seedTeam, signIn, touchable } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

const desk = { width: 1200, height: 768 };
const phone = { width: 390, height: 800 };

export async function browserAdding(database: Postgres, browser: Browser) {
  const { running, instance_id } = await seedTeam(database, "adding-browser");
  const origin = await webOrigin("127.0.0.1", running.url);

  /** A workspace for one case, so that no case is about the apps of another. */
  async function start(name: string, roles: Record<string, string>) {
    database.sql(`WITH made AS (INSERT INTO workspaces (name, created_by, creation_id, first_setup)
        SELECT '${name}', id, 'fixture-${name}', false FROM accounts WHERE username = 'alex'
        RETURNING id, created_by),
      owner AS (INSERT INTO memberships (workspace_id, account_id, role)
        SELECT id, created_by, 'owner' FROM made)
      INSERT INTO memberships (workspace_id, account_id, role)
        SELECT made.id, a.id, team.role FROM made,
          (VALUES ${Object.entries(roles)
            .map(([person, role]) => `('${person}', '${role}')`)
            .join(", ")}) AS team(person, role) JOIN accounts a ON a.username = team.person`);
    const enter = async (person: string) =>
      (await signIn(running.url, instance_id, person)).enter(name);
    const owner = await enter("alex");
    const { workspace_id } = owner.context;
    const address = `${origin}/instances/${instance_id}/workspaces/${workspace_id}`;
    return {
      name,
      owner: () => enter("alex"),
      /** What someone sees there, in the order it was added. */
      async blocks(person = "alex") {
        return (await this.list(person)).blocks;
      },
      async list(person = "alex") {
        const place = person === "alex" ? owner : await enter(person);
        const text = await expect(await place.send("blocks", { workspace: place.context }), 200);
        return JSON.parse(text) as { blocks: Block[]; layout: Layout };
      },
      role: (person: string, role: string) =>
        database.sql(`UPDATE memberships SET role = '${role}' WHERE workspace_id = '${workspace_id}'
          AND account_id = (SELECT id FROM accounts WHERE username = '${person}')`),
      removes: (person: string) =>
        database.sql(`DELETE FROM memberships WHERE workspace_id = '${workspace_id}'
          AND account_id = (SELECT id FROM accounts WHERE username = '${person}')`),
      open: (person: string, viewport = desk) =>
        visit(browser, address, name, person, viewport).then(look),
    };
  }
  const names = (blocks: Block[]) => blocks.map(({ name }) => name);

  const cases: Record<string, () => Promise<void>> = {
    "for everyone and for oneself": async () => {
      const place = await start("Admins", { dev: "admin", cam: "editor" });
      const dev = await place.open("dev");
      const { page, tile, button } = dev;
      const window = await dev.window("Add a block");
      await inTheMiddle(page);
      await page.getByRole("searchbox", { name: "Search apps" }).and(dev.focused).waitFor();
      assert.equal(await button("Add apps").isDisabled(), true);
      // In any order. They are added in that of the list.
      await tile("Slack").click();
      await button("Add 1 app").waitFor();
      await tile("Salesforce").click();
      await window.getByRole("heading", { name: "Add Salesforce" }).waitFor();
      const domain = page.getByLabel("Domain");
      await domain.and(dev.focused).waitFor();
      await domain.fill("not a domain");
      await domain.press("Enter");
      await dev.says("Use letters, numbers and hyphens.");
      await domain.fill("https://acme.my.salesforce.com/lightning");
      await dev.says("https://acme.my.salesforce.com");
      await domain.press("Enter");
      await dev.ticked("Salesforce").and(dev.focused).waitFor();
      await tile("Apollo").click();
      await fillOwn(page, "Folk", "folk.example");
      await dev.ticked("Folk").and(dev.focused).waitFor();
      assert.equal((await place.blocks()).length, 0, "Something was added too early");
      await button("Add 4 apps").click();
      await window.waitFor({ state: "hidden" });
      await button("Add a block").and(dev.focused).waitFor();
      const all = await place.blocks("cam");
      assert.deepEqual(
        all.map(({ name, app, glyph, destination }) => [name, app, glyph, destination]),
        [
          ["Apollo", "apollo", "logo", "https://app.apollo.io/"],
          ["Salesforce", "salesforce", "logo", "https://acme.my.salesforce.com/"],
          ["Slack", "slack", "logo", "https://app.slack.com/client"],
          ["Folk", null, null, "https://folk.example/"],
        ],
      );

      await dev.window("Add a block");
      await page.getByText("Just me", { exact: true }).click();
      await tile("n8n").click();
      await page.getByText("Our own server", { exact: true }).click();
      await page.getByLabel("Web address").fill("flows.example/home");
      await button("Continue").click();
      await dev.ticked("n8n").waitFor();
      await tile("Clay").click();
      await fillOwn(page, "Diary", "diary.example");
      await button("Add 3 apps").click();
      await window.waitFor({ state: "hidden" });
      assert.deepEqual(names(await place.blocks("cam")), names(all), "Others heard of it");
      const own = (await place.blocks("dev")).filter(({ personal }) => personal);
      assert.deepEqual(
        own.map(({ name, destination }) => [name, destination]),
        [
          ["Clay", "https://app.clay.com/"],
          ["n8n", "https://flows.example/home"],
          ["Diary", "https://diary.example/"],
        ],
      );
      await dev.context.close();
    },

    "an Editor and a Viewer": async () => {
      const place = await start("Members", { cam: "editor", bea: "viewer" });
      await Promise.all(
        [["cam", desk] as const, ["bea", phone] as const].map(async ([person, viewport]) => {
          const at = await place.open(person, viewport);
          const { page, tile, button } = at;
          const window = await at.window("Add to your rail");
          assert.equal(await window.getByRole("radio").count(), 0, "They are asked who gets it");
          const box = async () => (await window.boundingBox())!;
          const before = await box();
          if (viewport === phone) {
            // A sheet from below, which leaves some of the page in sight.
            assert.deepEqual([before.x, before.width], [0, phone.width]);
            assert.equal(Math.round(before.y + before.height), phone.height);
            assert(before.y > 20);
            await touchable(page, "dialog");
          }
          const search = page.getByRole("searchbox");
          await search.fill("sales nav");
          await tile("Sales Nav").click();
          await search.fill("nothing like it");
          await at.says("No app called “nothing like it” here");
          assert.deepEqual(await box(), before, "The window jumped");
          await search.fill("");
          await tile("Confluence").click();
          if (viewport === phone) await touchable(page, "dialog");
          await page.getByLabel("Site").fill("acme");
          await button("Continue").click();
          await at.ticked("Confluence").waitFor();
          await fillOwn(page, `Diary of ${person}`, "diary.example");
          await button("Add 3 apps").click();
          await window.waitFor({ state: "hidden" });
          assert.deepEqual(
            (await place.blocks(person)).map(({ name, personal }) => [name, personal]),
            [
              ["LinkedIn Sales Navigator", true],
              ["Confluence", true],
              [`Diary of ${person}`, true],
            ],
          );
          await at.context.close();
        }),
      );
      assert.deepEqual(await place.blocks(), []);
    },

    "another one, and one that is in no list": async () => {
      const place = await start("Twice", { dev: "admin" });
      const dev = await place.open("dev");
      const { page, tile, button } = dev;
      const name = page.getByLabel("Name", { exact: true });
      await dev.window("Add a block");
      await tile("Notion").click();
      await button("Add 1 app").click();
      await dev.closed();

      await dev.window("Add a block");
      await button("Add another Notion").click();
      await name.and(dev.focused).waitFor();
      assert.equal(await name.inputValue(), "Notion 2");
      await name.fill("notion");
      await name.press("Enter");
      await dev.says("You already have “notion”. Use another name.");
      await name.and(dev.focused).waitFor();
      await name.fill("Notion 2");
      await name.press("Enter");
      await dev.ticked("Notion 2").and(dev.focused).waitFor();
      // The next one knows of a name that is only waiting.
      await button("Add another Notion").click();
      assert.equal(await name.inputValue(), "Notion 3");
      await button("Back").click();
      await page.getByRole("searchbox").fill("folk");
      await dev.says("No app called “folk” here");
      await button("Add folk").click();
      assert.equal(await name.inputValue(), "Folk");
      const web = page.getByLabel("Web address");
      await web.fill("https://me:secret@folk.example");
      await web.press("Enter");
      await dev.says(/without a username or password/);
      await web.and(dev.focused).waitFor();
      await web.fill("folk.example");
      await web.press("Enter");
      await dev.ticked("Folk").waitFor();
      await button("Add 2 apps").click();
      await dev.closed();
      assert.deepEqual(
        (await place.blocks()).map(({ name, app, glyph }) => [name, app, glyph]),
        [
          ["Notion", "notion", "logo"],
          ["Notion 2", "notion", "logo"],
          ["Folk", null, null],
        ],
      );
      await dev.context.close();
    },

    "back, and closing without adding": async () => {
      const place = await start("Around", { dev: "admin" });
      const dev = await place.open("dev", { width: 1200, height: 520 });
      const { page, tile, button } = dev;
      const search = page.getByRole("searchbox");
      const list = page.locator('[role="dialog"] [data-scroll]');
      const window = await dev.window("Add a block");
      await tile("Apollo").click();
      await search.fill("a");
      await list.evaluate((element) => element.scrollTo(0, 120));
      const top = await list.evaluate((element) => element.scrollTop);
      assert(top > 50, "There is no place to keep");
      // Pressed where it is, because bringing it into view would be another place.
      await tile("Confluence").evaluate((element: HTMLElement) => element.click());
      await button("Back").click();
      await tile("Confluence").and(dev.focused).waitFor();
      assert.equal(await search.inputValue(), "a");
      assert.equal(await list.evaluate((element) => element.scrollTop), top);
      await dev.ticked("Apollo").waitFor();
      assert.equal(await dev.ticked("Confluence").count(), 0);

      const ways = {
        Cancel: () => button("Cancel").click(),
        Close: () => button("Close").click(),
        Escape: () => page.keyboard.press("Escape"),
        "Escape from a form": async () => {
          await tile("Salesforce").click();
          await page.getByLabel("Domain").fill("acme");
          await page.keyboard.press("Escape");
        },
      };
      let asked = 0;
      page.on("request", (request) => {
        if (request.url().endsWith("/blocks/add")) asked++;
      });
      for (const [way, close] of Object.entries(ways)) {
        await dev.ticked("Apollo").waitFor();
        await close();
        await window.waitFor({ state: "hidden" });
        await dev.window("Add a block");
        assert.equal(await dev.ticked(/.*/).count(), 0, `${way} kept a tick`);
        await tile("Apollo").click();
      }
      assert.equal(asked, 0);
      await dev.context.close();
    },

    "the keyboard alone": async () => {
      const place = await start("Keys", { cam: "editor" });
      const cam = await place.open("cam");
      const { page, button, tile } = cam;
      const { keyboard } = page;
      const press = async (...keys: string[]) => {
        for (const key of keys) await keyboard.press(key);
      };
      await button("Add to your rail").focus();
      await press("Enter");
      await page.getByRole("searchbox").and(cam.focused).waitFor();
      await press("ArrowDown");
      await tile("Apollo").and(cam.focused).waitFor();
      await press("ArrowRight", "ArrowDown", "Space");
      await cam.ticked("HubSpot").and(cam.focused).waitFor();
      await page.getByRole("status").filter({ hasText: "1 ticked" }).waitFor();
      await press("Space");
      await page.getByRole("status").filter({ hasText: "0 ticked" }).waitFor();
      await press("Space", "ArrowRight", "Enter");
      await page.getByLabel("Domain").and(cam.focused).waitFor();
      await keyboard.type("acme");
      await press("Enter");
      await cam.ticked("Salesforce").and(cam.focused).waitFor();
      await press("ArrowUp", "ArrowUp");
      await page.getByRole("searchbox").and(cam.focused).waitFor();
      // From the field backwards to the last button.
      await press("Shift+Tab", "Shift+Tab");
      await button("Add 2 apps").and(cam.focused).waitFor();
      await press("Enter");
      await cam.closed();
      await button("Add to your rail").and(cam.focused).waitFor();
      assert.deepEqual(names(await place.blocks("cam")), ["HubSpot", "Salesforce"]);
      await cam.context.close();
    },

    "one refused and one lost": async () => {
      const place = await start("Broken", { dev: "admin" });
      const dev = await place.open("dev");
      const { page, tile, button } = dev;
      const operations: [string, string][] = [];
      page.on("request", (request) => {
        if (!request.url().endsWith("/blocks/add")) return;
        const { name, operation_id } = request.postDataJSON() as Record<string, string>;
        operations.push([name!, operation_id!]);
      });
      const ids = (name: string) =>
        new Set(operations.filter(([one]) => one === name).map(([, id]) => id));
      let broken = true;
      await page.route("**/blocks/add", async (route) => {
        const { app } = route.request().postDataJSON() as { app: string };
        if (broken && app === "clay")
          return route.fulfill({ status: 422, json: { error: "app_unavailable" } });
        if (!broken || app !== "attio") return route.continue();
        // It is saved, and nobody hears of it.
        assert.equal((await route.fetch()).status(), 200);
        await route.abort();
      });
      await dev.window("Add a block");
      for (const name of ["Apollo", "Clay", "Attio", "Linear"]) await tile(name).click();
      await button("Add 4 apps").click();
      await dev.says("Added Apollo and Linear.");
      await dev.says("Clay was not added. This Snowblocks does not offer it.");
      await dev.says("Could not confirm that Attio was added. Try again. It won’t be added twice.");
      assert.deepEqual(await dev.ticked(/.*/).evaluateAll(labels), ["Clay", "Attio"]);
      await button("Add another Apollo").waitFor();
      broken = false;
      await button("Try again").click();
      await dev.closed();
      assert.deepEqual(names(await place.blocks()), ["Apollo", "Attio", "Linear", "Clay"]);
      assert.deepEqual([ids("Attio").size, ids("Clay").size], [1, 2]);

      // Nobody answers at all. What was not even asked for stays ticked and is not called added.
      await page.unroute("**/blocks/add");
      operations.length = 0;
      await page.route("**/blocks/add", (route) => route.abort());
      await dev.window("Add a block");
      for (const name of ["Canva", "Webflow", "GitHub"]) await tile(name).click();
      await button("Add 3 apps").click();
      await dev.says(/Could not confirm that Canva and Webflow were added/);
      await dev.says("GitHub was not added yet.");
      await button("Try again").and(page.locator(":enabled")).waitFor();
      assert.deepEqual(
        operations.map(([name]) => name),
        ["Canva", "Webflow"],
      );
      // It may be there, so it can neither be left out nor go to anyone else.
      await tile("Canva").press("Space");
      await dev.ticked("Canva").waitFor();
      assert.equal(await page.getByRole("radio", { name: "Just me" }).isDisabled(), true);
      await page.unroute("**/blocks/add");
      await button("Try again").click();
      await dev.closed();
      assert.deepEqual(names(await place.blocks()).slice(4), ["Canva", "Webflow", "GitHub"]);
      assert.equal(ids("Canva").size, 1, "Another operation could add it twice");

      // While something is on its way, the window stays and says so.
      await dev.window("Add a block");
      await tile("Gmail").click();
      const held = await nextRequest(page, "**/blocks/add").holdsReply();
      await button("Add 1 app").click();
      await held.done;
      await button("Adding…").waitFor();
      await page.keyboard.press("Escape");
      await tile("Outlook").press("Space");
      await delay(100);
      assert.equal(await dev.ticked("Outlook").count(), 0, "It took a tick that it would not add");
      await held.release();
      await dev.closed();
      await dev.context.close();
    },

    "a lost role": async () => {
      const place = await start("Demoted", { dev: "admin" });
      const dev = await place.open("dev");
      const { page, tile, button } = dev;
      await dev.window("Add a block");
      await tile("Apollo").click();
      await fillOwn(page, "Folk", "folk.example");
      place.role("dev", "viewer");
      await dev.says("Only the Owner and Admins can add apps for everyone in Demoted.");
      // What they ticked is still there, and they can have it for themselves.
      assert.equal(await button("Add 2 apps").isDisabled(), true);
      await page.getByText("Just me", { exact: true }).click();
      await button("Add 2 apps").click();
      await dev.closed();
      assert.deepEqual(await place.blocks(), []);
      assert.deepEqual(names(await place.blocks("dev")), ["Apollo", "Folk"]);
      await dev.context.close();
    },

    "lost access": async () => {
      const place = await start("Gone", { dev: "admin" });
      const dev = await place.open("dev");
      await dev.window("Add a block");
      await dev.tile("Apollo").click();
      place.removes("dev");
      await dev.page.getByRole("dialog").waitFor({ state: "detached" });
      await dev.heading("Your access to this workspace ended");
      assert.deepEqual(await place.blocks(), []);
      await dev.context.close();
    },

    "the blocks in Settings": async () => {
      const place = await start("Depot", { dev: "admin", cam: "editor" });
      const [dev, cam] = await Promise.all([place.open("dev"), place.open("cam", phone)]);
      const { page, button, focused } = dev;
      const settings = page.getByRole("dialog", { name: "Settings" });
      const rows = settings.getByRole("list", { name: "Blocks" }).getByRole("listitem");
      /** What the page lists, in its order. */
      const lists = async (...names: string[]) => {
        for (const [at, name] of names.entries())
          await rows.nth(at).getByText(name, { exact: true }).waitFor();
        await page.waitForFunction(
          (many) => document.querySelectorAll('ul[aria-label="Blocks"] > li').length === many,
          names.length,
        );
      };

      // One of their own first. The page neither lists it nor says that there is one.
      await dev.window("Add a block");
      await page.getByText("Just me", { exact: true }).click();
      await dev.tile("Gmail").click();
      await button("Add 1 app").click();
      await dev.closed();
      await button("Settings").press("Enter");
      await button("Workspace").press("Enter");
      await button("Blocks").press("Enter");
      await dev.says("Depot has no blocks yet");
      assert(!/gmail|personal/i.test((await settings.textContent())!));

      // Add, with the keyboard alone. The window takes the place of Settings, which come back.
      await button("Add a block").press("Enter");
      await page.getByRole("searchbox").and(focused).waitFor();
      assert.equal(await page.getByRole("dialog").count(), 1, "Two windows are open");
      await page.keyboard.press("Escape");
      await button("Add a block").and(focused).waitFor();
      await page.keyboard.press("Enter");
      await dev.tile("Notion").press("Space");
      await dev.tile("Stripe").press("Space");
      await button("Add 2 apps").press("Enter");
      await lists("Notion", "Stripe");
      await cam.menu();
      await cam.button(/^Stripe, opens/).waitFor();

      // Someone else adds and removes while the page is open, and the keyboard stays in it.
      const alex = await place.owner();
      const wiki = await added(await add(alex, { ...crm, name: "Wiki" }));
      await lists("Notion", "Stripe", "Wiki");
      await button("Edit Wiki").focus();
      await expect(await remove(alex, wiki.block), 200);
      await lists("Notion", "Stripe");
      await page.getByRole("heading", { name: "Blocks", exact: true }).and(focused).waitFor();

      await button("Edit Notion").press("Enter");
      const form = page.getByRole("dialog", { name: "Edit block" });
      await form.getByLabel("Name", { exact: true }).fill("Handbook");
      await button("Save").press("Enter");
      await button("Edit Handbook").and(focused).waitFor();
      await lists("Handbook", "Stripe");
      await cam.button(/^Handbook, opens/).waitFor();

      // One that is off their own rail is still the workspace's.
      await page.keyboard.press("Escape");
      await dev.closed();
      await button("Settings").and(focused).waitFor();
      await button(/^Handbook, opens/).press("Shift+F10");
      await delay(100);
      await page.getByRole("menuitem", { name: "Remove from my rail" }).click();
      await page
        .getByRole("region", { name: "Off your rail" })
        .getByText("Handbook is off your rail")
        .waitFor();
      await button("Settings").press("Enter");
      await button("Workspace").press("Enter");
      await button("Blocks").press("Enter");
      await lists("Handbook", "Stripe");
      await button("Remove Handbook").press("Enter");
      const question = page.getByRole("alertdialog", { name: "Remove Handbook from Depot?" });
      await question.waitFor();
      await page.locator(".scrim").nth(1).waitFor({ state: "detached" });
      await settings.waitFor({ state: "detached" });
      await question.getByRole("button", { name: "Cancel" }).press("Enter");
      await button("Remove Handbook").and(focused).waitFor();
      await page.keyboard.press("Enter");
      await question.getByRole("button", { name: "Remove", exact: true }).press("Enter");
      await page.getByRole("heading", { name: "Blocks", exact: true }).and(focused).waitFor();
      await lists("Stripe");
      await cam.button(/^Handbook, opens/).waitFor({ state: "detached" });

      // Someone else removes the one that the question is about.
      await button("Remove Stripe").press("Enter");
      await page.getByRole("alertdialog", { name: /Stripe/ }).waitFor();
      const [stripe] = await place.blocks();
      await expect(await remove(alex, stripe!), 200);
      await dev.says("Depot has no blocks yet");
      await page.getByRole("alertdialog").waitFor({ state: "hidden" });

      // The page goes with the role, and an Editor never had it.
      place.role("dev", "editor");
      await button("Blocks").waitFor({ state: "detached" });
      await page.getByRole("heading", { name: "Workspace details" }).waitFor();
      await cam.button("Settings").tap();
      await cam.button("Workspace").tap();
      await cam.heading("Workspace details");
      assert.equal(await cam.button("Blocks").count(), 0, "An Editor is offered the page");
      await Promise.all([dev, cam].map(({ context }) => context.close()));
    },

    "what is off the rail": async () => {
      const place = await start("Away", { dev: "admin", cam: "editor" });
      const dev = await place.open("dev");
      await dev.window("Add a block");
      assert.equal(await dev.page.getByRole("region", { name: "Off your rail" }).count(), 0);
      for (const name of ["Notion", "Stripe"]) await dev.tile(name).click();
      await fillOwn(dev.page, "Wiki", "wiki.example");
      await dev.button("Add 3 apps").click();
      await dev.closed();

      const cam = await place.open("cam");
      const { page, tile, button } = cam;
      const rail = () =>
        page
          .locator('nav button[aria-label*="outside Snowblocks"]')
          .evaluateAll((all) => all.map((one) => one.getAttribute("aria-label")!.split(",")[0]));
      const notice = page.getByRole("region", { name: "Off your rail" });
      for (const name of ["Notion", "Stripe", "Wiki"]) {
        await button(new RegExp(`^${name}, opens`)).press("Shift+F10");
        await delay(100);
        await page.getByRole("menuitem", { name: "Remove from my rail" }).click();
        await notice.getByText(`${name} is off your rail`).waitFor();
      }
      // No tile is left, and so no menu. The notice names the way back.
      await cam.says(/the plus on your rail puts it back/);
      assert.deepEqual(await rail(), []);
      const window = await cam.window("Add to your rail");
      const off = window.getByRole("region", { name: "Off your rail" });
      assert.deepEqual(await off.getByRole("checkbox").evaluateAll(labels), [
        "Notion",
        "Stripe",
        "Wiki",
      ]);
      await off.getByRole("checkbox", { name: "Wiki" }).click();
      await off.getByRole("checkbox", { name: "Notion" }).click();
      // It stands in the list as well, and counts once.
      await window
        .getByRole("group", { name: "Apps" })
        .getByRole("checkbox", { name: "Notion", checked: true })
        .waitFor();
      await tile("Clay").click();
      await button("Add 3 blocks").click();
      await cam.closed();
      assert.deepEqual(await rail(), ["Notion", "Wiki", "Clay"]);
      // The window closes before the rail is saved, and a reload then loses what was not.
      for (let i = 0; (await place.list("cam")).layout.off.length > 1; i++) {
        assert(i < 100, "The rail was never saved");
        await delay(50);
      }
      await page.reload();
      await button(/^Clay, opens/).waitFor();
      assert.deepEqual(await rail(), ["Notion", "Wiki", "Clay"]);
      assert.deepEqual(names(await place.blocks()), ["Notion", "Stripe", "Wiki"]);
      await Promise.all([dev, cam].map(({ context }) => context.close()));
    },
  };
  await inLanes(cases, (run) => run());
  await running.stop();
}

const labels = (all: Element[]) =>
  all.map((one) => one.getAttribute("aria-label") ?? one.textContent);

/** What someone does with the window, over what they do anywhere. */
function look(at: Visitor) {
  const { page } = at;
  const box = (name: string | RegExp, checked?: boolean) =>
    page.getByRole("dialog").getByRole("checkbox", {
      ...{ name, exact: typeof name === "string" },
      ...(checked !== undefined && { checked }),
    });
  return {
    ...at,
    focused: page.locator(":focus"),
    /** What can be ticked in the list. */
    tile: (name: string) => box(name).last(),
    ticked: (name: string | RegExp) => box(name, true),
    /** Open it with the plus. */
    async window(name: string) {
      await at.menu();
      await at.button(name).click();
      const window = page.getByRole("dialog", { name });
      await window.waitFor();
      // A form in it has a title of its own.
      return page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Close" }) });
    },
    closed: () => page.getByRole("dialog").waitFor({ state: "hidden" }),
  };
}

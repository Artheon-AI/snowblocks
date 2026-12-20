// PROTOTYPE ONLY. Drives the shell through every tweak and reports anything that fails to draw.
//
//   SNOWBLOCKS_WEB_PORT=5173 bun apps/web/prototype-smoke.ts
//
// It needs the dev server running (`just prototype`). It checks that pages draw without console
// errors or a failed part, and walks a few journeys; it does not judge how they look. Use
// prototype-shot.ts for that.
import { chromium, type Page } from "playwright";

import type { TweakDef } from "./src/prototype/tweaks";

const port = process.env.SNOWBLOCKS_WEB_PORT ?? "5173";
const PLACES = ["home", "inbox", "b/crm/companies", "b/outreach", "b/linear"];
const FAILED = ["This part of the prototype failed to draw", "Something went wrong"];
/** Tweaks that change the chrome around a page, so they are checked on a block page. */
const CHROME_GROUPS = ["rail", "panel", "titlebar", "list"];

const browser = await chromium.launch();

// The tweak list is read from the running app, because its modules need a browser to load.
const probe = await browser.newPage();
await probe.goto(`http://127.0.0.1:${port}/prototype?bare=1`, { waitUntil: "networkidle" });
const tweaks = await probe.evaluate(async () => {
  const path = "/src/prototype/tweaks.ts";
  const module = await import(/* @vite-ignore */ path);
  return JSON.parse(JSON.stringify(module.TWEAKS)) as TweakDef[];
});
await probe.close();

const cases: string[] = [];
for (const at of PLACES) {
  cases.push(`at=${at}`);
  cases.push(`at=${at}&device=tablet`);
  cases.push(`at=${at}&device=phone`);
}
for (const tweak of tweaks) {
  for (const option of tweak.options) {
    const at = CHROME_GROUPS.includes(tweak.group) ? "b/crm/companies" : "home";
    const extra = tweak.id.startsWith("settings-")
      ? "&set=workspace/general"
      : tweak.id === "onboarding"
        ? "&scenario=first"
        : "";
    cases.push(`at=${at}&${tweak.id}=${option.value}${extra}`);
    if (tweak.group !== "frame")
      cases.push(`at=${at}&${tweak.id}=${option.value}${extra}&device=phone`);
  }
}
// The bottom-left panel meets every way of anchoring the workspace menu and the Inbox.
for (const panel of ["float", "glass", "docked", "list", "rail", "none"]) {
  for (const menu of ["header", "corner", "panel"])
    cases.push(`at=b/crm/companies&panel=${panel}&ws-menu=${menu}&inbox-at=panel&inbox-tray=off`);
  for (const top of ["workspace", "home", "none"])
    cases.push(`at=home&panel=${panel}&rail-top=${top}&tabs=off`);
}
for (const set of ["you/profile", "workspace/blocks", "instance/overview"]) {
  for (const open of ["window", "layer", "page"]) {
    for (const layout of ["grouped", "scopes", "index", "split"])
      cases.push(`set=${set}&settings-open=${open}&settings-nav=${layout}`);
  }
}
for (const overlay of ["catalogue", "invite", "new-workspace", "palette", "sign-in:glasswing"])
  cases.push(`o=${overlay}`);
for (const ws of ["advisory", "sandbox"]) cases.push(`ws=${ws}`);

const failures: string[] = [];
let done = 0;

async function check(page: Page, query: string) {
  const errors: string[] = [];
  const onError = (error: Error) => errors.push(error.message);
  page.on("pageerror", onError);
  const phone = query.includes("device=phone");
  await page.setViewportSize(
    phone
      ? { width: 390, height: 844 }
      : query.includes("device=tablet")
        ? { width: 820, height: 1000 }
        : { width: 1280, height: 800 },
  );
  await page.goto(`http://127.0.0.1:${port}/prototype?${query}&bare=1`, {
    waitUntil: "networkidle",
  });
  await page.waitForTimeout(250);
  const text = await page.locator("body").innerText();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  page.off("pageerror", onError);
  const failed = FAILED.find((phrase) => text.includes(phrase));
  if (failed) failures.push(`${query}\n    drew "${failed}"`);
  else if (errors.length > 0) failures.push(`${query}\n    ${errors[0]}`);
  else if (text.trim().length < 20) failures.push(`${query}\n    drew an empty page`);
  else if (overflow > 1) failures.push(`${query}\n    scrolls sideways by ${overflow}px`);
  done += 1;
}

const queue = [...cases];
await Promise.all(
  Array.from({ length: 8 }, async () => {
    const page = await browser.newPage();
    for (let query = queue.shift(); query !== undefined; query = queue.shift())
      await check(page, query);
  }),
);

// A few journeys by hand: open a record, search, answer in the Inbox, switch workspace and come
// back, then what the rail, the page list and the title bar each promise.
type Step = (page: Page) => Promise<unknown>;
const click =
  (selector: string): Step =>
  (page) =>
    page.locator(selector).first().click({ timeout: 4000 });
const press =
  (key: string): Step =>
  (page) =>
    page.keyboard.press(key);
const type =
  (text: string): Step =>
  (page) =>
    page.keyboard.type(text);
const expectText =
  (text: string): Step =>
  async (page) => {
    await page.getByText(text).first().waitFor({ state: "visible", timeout: 4000 });
  };
const expectUrl =
  (part: string): Step =>
  async (page) => {
    await page.waitForFunction((value) => location.search.includes(value), part, { timeout: 4000 });
  };
const expectVisible =
  (selector: string): Step =>
  async (page) => {
    await page.locator(selector).first().waitFor({ state: "visible", timeout: 4000 });
  };
const expectGone =
  (selector: string): Step =>
  async (page) => {
    await page.locator(selector).first().waitFor({ state: "hidden", timeout: 4000 });
  };
const railOrder = (page: Page) =>
  page.$$eval('nav[aria-label="Blocks"] [data-block]', (tiles) =>
    tiles.map((tile) => tile.getAttribute("data-block") ?? ""),
  );
/** Drags one rail tile onto another: near its top edge to reorder, its middle to make a folder. */
const drag =
  (from: string, to: string, offset: number): Step =>
  async (page) => {
    const box = async (id: string) => {
      const found = await page.locator(`[data-block="${id}"]`).first().boundingBox();
      if (!found) throw new Error(`No tile for ${id}`);
      return found;
    };
    const start = await box(from);
    const end = await box(to);
    await page.mouse.move(start.x + 20, start.y + 20);
    await page.mouse.down();
    await page.mouse.move(end.x + 20, end.y + 30, { steps: 8 });
    await page.mouse.move(end.x + 20, end.y + offset, { steps: 4 });
    await page.mouse.up();
  };
const JOURNEYS: { name: string; query: string; steps: Step[] }[] = [
  {
    name: "name the workspace, add CRM, skip, reopen and finish onboarding",
    query: "scenario=first",
    steps: [
      click("input"),
      type("Atlas Works"),
      press("Enter"),
      expectText("Get Atlas Works ready"),
      click("main button:has-text('CRM')"),
      click("button:has-text('Skip onboarding')"),
      click("button:has-text('Open settings')"),
      click("button:has-text('Show Get started again')"),
      expectText("1 of 5 steps"),
      ...Array.from({ length: 4 }, () => click("button:has-text('Skip this step')")),
      click("button:has-text('Finish')"),
      click("button:has-text('Got it')"),
      expectUrl("at=home"),
    ],
  },
  {
    name: "switch one peek, then change the default for Companies alone",
    query: "at=b/crm/companies",
    steps: [
      click("text=Northgate Freight"),
      click('[aria-label="Switch peek mode"]'),
      click('[role=menuitemradio]:has-text("Center peek")'),
      expectUrl("pm=c"),
      press("Escape"),
      click("text=Northgate Freight"),
      expectUrl("pm=s"),
      press("Escape"),
      click('[aria-label="View settings"]'),
      click('[role=menuitemradio]:has-text("Center peek")'),
      click("text=Northgate Freight"),
      expectUrl("pm=c"),
      press("Escape"),
      click("button:has-text('People')"),
      click('[aria-label="View settings"]'),
      async (page) =>
        page
          .getByRole("menuitemradio", { name: "Side peek", checked: true })
          .waitFor({ timeout: 4000 }),
    ],
  },
  ...["on", "off"].map((icons) => ({
    name: `switch CRM pages with icons ${icons}`,
    query: `at=b/crm/companies&page-icons=${icons}`,
    steps: [
      click("button:has-text('People')"),
      expectUrl("at=b/crm/people"),
      async (page: Page) => {
        const active = page.locator('button[aria-current="page"]').filter({ hasText: "People" });
        if (
          !(await active.isVisible()) ||
          (await active.locator("svg").count()) !== (icons === "on" ? 1 : 0)
        )
          throw new Error("Missing active page or incorrect icon");
      },
    ],
  })),
  {
    name: "open a record from a table, then close it",
    query: "at=b/crm/companies",
    steps: [click("text=Northgate Freight"), expectUrl("company"), press("Escape")],
  },
  {
    name: "open a record as a page",
    query: "at=b/crm/companies&record=page",
    steps: [click("text=Northgate Freight"), expectUrl("at=b/crm/companies/company:")],
  },
  {
    name: "search for a record and open it",
    query: "at=home",
    steps: [press("Meta+k"), type("kestrel"), press("Enter"), expectText("Kestrel Payments")],
  },
  {
    name: "approve what an automation asks",
    query: "at=inbox",
    steps: [click("text=Send 42 follow-ups"), click("button:has-text('Approve')")],
  },
  {
    name: "switch workspace with the keyboard and come back",
    query: "at=b/crm/deals",
    steps: [
      press("Control+2"),
      expectUrl("ws=advisory"),
      press("Control+1"),
      expectUrl("ws=labs&at=b/crm/deals"),
    ],
  },
  {
    name: "open settings with the keyboard",
    query: "at=home",
    steps: [press("Meta+,"), expectText("Profile"), expectVisible("[role=dialog]")],
  },
  {
    name: "open settings as a page",
    query: "at=home&settings-open=page",
    steps: [
      click('[aria-label="Your settings"]'),
      expectText("Profile"),
      async (page) => {
        if ((await page.locator("[role=dialog]").count()) > 0)
          throw new Error("Settings drew a window");
      },
    ],
  },
  {
    name: "drag a block above another, then onto one to make a folder",
    query: "at=b/crm/companies",
    steps: [
      drag("booking", "leads", 5),
      async (page) => {
        const order = await railOrder(page);
        if (order.indexOf("booking") !== order.indexOf("leads") - 1)
          throw new Error(`Booking did not land above Leads: ${order.join(", ")}`);
      },
      drag("content", "crm", 20),
      expectVisible('[aria-label="New folder, close folder"]'),
    ],
  },
  {
    name: "open and close a folder of blocks",
    query: "at=home&rail-groups=folders",
    steps: [
      click('[aria-label$="close folder"]'),
      click('[aria-label*="folder of"]'),
      expectVisible('[aria-label$="close folder"]'),
    ],
  },
  {
    name: "the last tile scrolls clear of the floating panel",
    query: "at=home&rail-labels=on",
    steps: [
      async (page) => {
        await page.setViewportSize({ width: 1280, height: 520 });
        const gap = await page.evaluate(() => {
          const last = document.querySelector('[aria-label="Browse blocks"]');
          const menu = document.querySelector('[aria-label$="account menu"]');
          if (!last || !menu) return null;
          last.scrollIntoView({ block: "end" });
          for (let node = last.parentElement; node; node = node.parentElement) {
            if (node.scrollHeight > node.clientHeight + 1) node.scrollTop = node.scrollHeight;
          }
          return menu.getBoundingClientRect().top - last.getBoundingClientRect().bottom;
        });
        await page.setViewportSize({ width: 1280, height: 800 });
        if (gap === null || gap < 0)
          throw new Error(`The last tile ends ${String(gap)}px behind the panel`);
      },
    ],
  },
  {
    name: "hide the page list and bring it back",
    query: "at=b/crm/companies",
    steps: [
      click('[aria-label="Hide the page list"]'),
      expectGone('nav[aria-label="CRM pages"]'),
      press("Meta+b"),
      expectVisible('nav[aria-label="CRM pages"]'),
    ],
  },
  {
    name: "open a block in a new tab from the rail",
    query: "at=home",
    steps: [
      async (page) => {
        const before = await page.locator('[aria-label="Open tabs"] [role=tab]').count();
        await page.locator('[data-block="knowledge"]').click({ modifiers: ["Meta"] });
        await page.waitForTimeout(200);
        const after = await page.locator('[aria-label="Open tabs"] [role=tab]').count();
        if (after !== before + 1) throw new Error(`Tabs went from ${before} to ${after}`);
      },
    ],
  },
  {
    name: "an external block hands off by default",
    query: "at=home",
    steps: [click('[data-block="linear"]'), expectUrl("at=home")],
  },
  {
    name: "an external block can be selected first",
    query: "at=home&ext-click=select",
    steps: [click('[data-block="linear"]'), expectUrl("at=b/linear")],
  },
  {
    name: "switch workspace from the Home header",
    query: "at=home",
    steps: [
      click('button[aria-haspopup="menu"]:has-text("Tidewater Labs")'),
      click('[role=menu] :text("Tidewater Advisory")'),
      expectUrl("ws=advisory"),
    ],
  },
  {
    name: "go back and forward from the title bar",
    query: "at=home",
    steps: [
      click('[data-block="crm"]'),
      expectUrl("at=b/crm"),
      click('[aria-label="Back"]'),
      expectUrl("at=home"),
      click('[aria-label="Forward"]'),
      expectUrl("at=b/crm"),
    ],
  },
  {
    name: "move a block into a folder and back out from its menu",
    query: "at=home&rail-groups=folders",
    steps: [
      async (page) => {
        const folderOf = (id: string) =>
          page.evaluate(
            (block) =>
              document
                .querySelector(`[data-block="${block}"]`)
                ?.closest("[data-folder]")
                ?.getAttribute("data-folder") ?? null,
            id,
          );
        const before = await folderOf("leads");
        if (before === null) throw new Error("Leads did not start in a folder");
        await page.locator('[data-block="leads"]').click({ button: "right" });
        await page.locator('[role=menuitem]:has-text("Move to")').hover();
        await page.locator('[role=menuitem]:has-text("No folder")').click();
        await page.waitForTimeout(200);
        if ((await folderOf("leads")) !== null) throw new Error("Leads stayed in its folder");
      },
    ],
  },
  {
    name: "name and colour a folder",
    query: "at=home&rail-groups=folders",
    steps: [
      async (page) => {
        await page.locator('[aria-label$="close folder"]').first().click({ button: "right" });
      },
      click('[role=menuitem]:has-text("Folder settings")'),
      click("[role=dialog] input"),
      press("Meta+a"),
      type("Pipeline"),
      click('[role=radio][aria-label="Colour 200"]'),
      click('[role=dialog] button:has-text("Done")'),
      expectVisible('[aria-label="Pipeline, close folder"]'),
    ],
  },
  {
    name: "open settings as a layer and leave with Esc",
    query: "at=home&settings-open=layer",
    steps: [
      press("Meta+,"),
      expectVisible('[role=dialog] button:has-text("Esc")'),
      press("Escape"),
      expectGone("[role=dialog]"),
    ],
  },
  {
    name: "step through pages and blocks with the keyboard",
    query: "at=b/crm/companies",
    steps: [
      press("Alt+ArrowDown"),
      expectUrl("at=b/crm/people"),
      press("Alt+ArrowUp"),
      expectUrl("at=b/crm/companies"),
      press("Meta+Alt+ArrowDown"),
      expectUrl("at=b/booking"),
    ],
  },
  {
    name: "a short rail counts what needs you out of view",
    query: "at=home&rail-labels=on",
    steps: [
      async (page) => {
        await page.setViewportSize({ width: 1280, height: 420 });
        await page.locator('[aria-label$="you below"]').first().waitFor({ timeout: 4000 });
        await page.setViewportSize({ width: 1280, height: 800 });
      },
    ],
  },
  {
    name: "Home's header searches when the workspace name lives elsewhere",
    query: "at=home&ws-menu=corner",
    steps: [click("button:has-text('Find or jump to')"), expectText("Where you were")],
  },
];
let journeys = 0;
const journeyQueue = [...JOURNEYS];
await Promise.all(
  Array.from({ length: 6 }, async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    for (let next = journeyQueue.shift(); next !== undefined; next = journeyQueue.shift()) {
      const journey = next;
      errors.length = 0;
      const label = journey.name;
      try {
        await page.goto(`http://127.0.0.1:${port}/prototype?${journey.query}&bare=1`, {
          waitUntil: "networkidle",
        });
        await page
          .locator("body")
          .click({ position: { x: 2, y: 2 } })
          .catch(() => {});
        for (const step of journey.steps) {
          await step(page);
          await page.waitForTimeout(200);
        }
        const text = await page.locator("body").innerText();
        const failed = FAILED.find((phrase) => text.includes(phrase));
        if (failed) failures.push(`${label}\n    drew "${failed}"`);
        else if (errors.length > 0) failures.push(`${label}\n    ${errors[0]}`);
      } catch (error) {
        failures.push(`${label}\n    ${String(error).split("\n").slice(0, 3).join(" ")}`);
      }
      journeys += 1;
    }
  }),
);
await browser.close();

console.log(`${done} states and ${journeys} journeys checked, ${failures.length} failed`);
for (const failure of failures) console.log(`  ${failure}`);
process.exit(failures.length > 0 ? 1 : 0);

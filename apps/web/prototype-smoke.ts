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
    const extra = tweak.id.startsWith("settings-")
      ? "&set=workspace/general"
      : tweak.id === "onboarding"
        ? "&scenario=first"
        : "";
    // Every tweak is checked on Home and on a block page, because the frame differs between them.
    for (const at of ["home", "b/crm/companies"]) {
      cases.push(`at=${at}&${tweak.id}=${option.value}${extra}`);
      if (tweak.group !== "frame")
        cases.push(`at=${at}&${tweak.id}=${option.value}${extra}&device=phone`);
    }
  }
}
// Home's parts in the combinations the panel starts from, against its optional tabs, the agent's
// session list, a sparse workspace and the dark theme.
const HOME_PAGES = [
  "home-search=on",
  "home-hello=mark&home-search=on&home-recents=off&home-place=middle",
  "home-line=agent&home-recents=off&home-place=middle",
  "home-line=date&home-recents=rows&home-blocks=icons",
  "home-hello=none&home-line=keys&home-blocks=chips&home-search=on&palette-ask=row",
  "home-hello=none&home-recents=off&home-blocks=off&home-search=on&home-place=middle",
];
for (const page of HOME_PAGES) {
  cases.push(`at=home&${page}`);
  cases.push(`at=home&${page}&device=phone`);
  cases.push(`at=home&${page}&home-tabs=on&home-list=sessions`);
  cases.push(`at=home&${page}&device=tablet&theme=dark`);
  for (const scenario of ["external", "one", "native"])
    cases.push(`at=home&${page}&scenario=${scenario}`);
}
// ⌘K in each form, open, with and without the agent row, and the separate search window.
const paletteForms = tweaks.find((tweak) => tweak.id === "palette")?.options ?? [];
for (const form of paletteForms) {
  for (const ask of ["off", "row"]) {
    cases.push(`at=b/crm/companies&o=palette&palette=${form.value}&palette-ask=${ask}`);
    cases.push(`at=home&o=palette&palette=${form.value}&palette-ask=${ask}&device=phone`);
  }
  cases.push(`at=b/crm/companies&peek=company:halden&o=palette&palette=${form.value}&theme=dark`);
}
cases.push("at=inbox&o=search&palette=context");
const settingsNav = tweaks.find((tweak) => tweak.id === "settings-nav")?.options ?? [];
for (const set of ["you/profile", "you/preferences", "workspace/blocks", "instance/overview"]) {
  for (const layout of settingsNav) {
    cases.push(`set=${set}&settings-nav=${layout.value}`);
    cases.push(`set=${set}&settings-nav=${layout.value}&device=phone`);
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
// back, then what the rail, the page list, the title bar and the phone drawer each promise.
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
/** Which folder a block's tile sits in, or null when it stands alone in the rail. */
const folderOf = (page: Page, id: string) =>
  page.evaluate(
    (block) =>
      document
        .querySelector(`[data-block="${block}"]`)
        ?.closest("[data-folder]")
        ?.getAttribute("data-folder") ?? null,
    id,
  );
const listWidth = (page: Page) =>
  page.evaluate(
    () => document.querySelector('nav[aria-label="CRM pages"]')?.getBoundingClientRect().width ?? 0,
  );
const JOURNEYS: { name: string; query: string; phone?: boolean; steps: Step[] }[] = [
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
  {
    name: "switch CRM pages, each with its icon",
    query: "at=b/crm/companies",
    steps: [
      click("button:has-text('People')"),
      expectUrl("at=b/crm/people"),
      async (page: Page) => {
        const active = page.locator('button[aria-current="page"]').filter({ hasText: "People" });
        if (!(await active.isVisible()) || (await active.locator("svg").count()) !== 1)
          throw new Error("Missing active page or its icon");
      },
    ],
  },
  {
    name: "a block may file pages under a plain heading",
    query: "at=b/leads/prospects",
    steps: [
      expectVisible('nav[aria-label="Leads pages"] :text("Sources")'),
      click("button:has-text('Research')"),
      expectUrl("at=b/leads/research"),
    ],
  },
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
    query: "at=home",
    steps: [
      drag("content", "crm", 20),
      click('[aria-label$="close folder"]'),
      click('[aria-label*="folder of"]'),
      expectVisible('[aria-label$="close folder"]'),
    ],
  },
  {
    name: "the page list resizes between its limits and never hides",
    query: "at=b/crm/companies",
    steps: [
      async (page) => {
        if ((await page.locator('[aria-label="Hide the page list"]').count()) > 0)
          throw new Error("The page list still has a hide control");
        const handle = page.locator('[aria-label="Resize the page list"]');
        await handle.focus();
        await page.keyboard.press("Home");
        await page.waitForTimeout(150);
        const narrow = await listWidth(page);
        await page.keyboard.press("End");
        await page.waitForTimeout(150);
        const wide = await listWidth(page);
        await page.keyboard.press("Meta+b");
        await page.waitForTimeout(150);
        const after = await listWidth(page);
        if (narrow < 160 || wide <= narrow || after !== wide)
          throw new Error(`List widths were ${narrow}, ${wide} and ${after}`);
      },
    ],
  },
  {
    name: "Home and Inbox have no page list and keep the account as an avatar in the rail",
    query: "at=home",
    steps: [
      expectVisible('[aria-label$="account menu"]'),
      expectGone('[aria-label="Your settings"]'),
      click('[data-rail="inbox"]'),
      expectUrl("at=inbox"),
      expectVisible('[aria-label$="account menu"]'),
      async (page) => {
        if ((await page.locator('nav[aria-label$=" pages"]').count()) > 0)
          throw new Error("Inbox drew a page list");
        if ((await page.locator('[aria-label="Your settings"]').count()) > 0)
          throw new Error("Inbox drew the account card");
      },
      click('[data-block="crm"]'),
      expectVisible('[aria-label="Your settings"]'),
      click('[data-rail="home"]'),
      expectUrl("at=home"),
    ],
  },
  {
    name: "Home opens a recent and a block",
    query: "at=home",
    steps: [
      expectText("Good morning, Mara"),
      click('[data-home-block="knowledge"]'),
      expectUrl("at=b/knowledge"),
      click('[data-rail="home"]'),
      expectUrl("at=home"),
      (page) =>
        page
          .getByRole("button", { name: /Halden Robotics/ })
          .first()
          .click(),
      expectUrl("company:halden"),
    ],
  },
  {
    name: "typing in Home's search field opens ⌘K with what was typed",
    query: "at=home&home-search=on",
    steps: [
      click('input[placeholder^="Search Tidewater Labs"]'),
      type("deal"),
      expectText("New deal"),
      async (page) => {
        const value = await page.locator('[role="dialog"] input').first().inputValue();
        if (value !== "deal") throw new Error(`⌘K opened with "${value}"`);
      },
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
    name: "an external block is selected first, then opened from its page",
    query: "at=home",
    steps: [
      click('[data-block="linear"]'),
      expectUrl("at=b/linear"),
      expectVisible("main button:has-text('Open Linear')"),
    ],
  },
  {
    name: "a preference opens external blocks straight away",
    query: "at=home",
    steps: [
      press("Meta+,"),
      click("[role=dialog] button:has-text('Preferences')"),
      async (page) =>
        page
          .getByRole("switch", { name: "Open external blocks straight away" })
          .click({ timeout: 4000 }),
      press("Escape"),
      expectGone("[role=dialog]"),
      click('[data-block="linear"]'),
      expectUrl("at=home"),
    ],
  },
  {
    name: "switch workspace from Home's header",
    query: "at=home",
    steps: [
      click('[aria-label$="switch workspace"]'),
      click('[role=menu] :text("Tidewater Advisory")'),
      expectUrl("ws=advisory"),
    ],
  },
  {
    name: "search from the title bar",
    query: "at=b/crm/companies",
    steps: [click('[aria-label="Search"]'), expectText("Where you were")],
  },
  {
    name: "the quick switcher narrows to pages with a prefix",
    query: "at=home&palette=switcher",
    steps: [
      press("Meta+k"),
      type("#deals"),
      expectText("Searching pages"),
      press("Enter"),
      expectUrl("at=b/crm/deals"),
    ],
  },
  {
    name: "Tab moves between kinds of result",
    query: "at=home&palette=tabs",
    steps: [
      press("Meta+k"),
      type("hal"),
      press("Tab"),
      press("Tab"),
      press("Tab"),
      expectVisible('[role=tab][aria-selected=true]:has-text("Records")'),
      press("Enter"),
      expectUrl("halden"),
    ],
  },
  {
    name: "search previews the highlighted result and filters by kind",
    query: "at=home&palette=preview",
    steps: [
      press("Meta+k"),
      type("hal"),
      expectText("Results (7)"),
      expectVisible('aside :text("Warehouse automation, Rotterdam")'),
      click('button[aria-pressed]:has-text("Pages")'),
      expectText("Nothing matches"),
    ],
  },
  {
    name: "a command for the open record asks a second question",
    query: "at=b/crm/companies&peek=company:halden&palette=context",
    steps: [
      press("Meta+k"),
      expectText("This record"),
      press("Enter"),
      type("nego"),
      press("Enter"),
      expectText("Halden Robotics moved to Negotiation"),
    ],
  },
  {
    name: "commands hand a query to the search window",
    query: "at=home&palette=context",
    steps: [
      press("Meta+k"),
      type("kestrel"),
      press("Enter"),
      expectText("Results (3)"),
      press("Enter"),
      expectUrl("kestrel"),
    ],
  },
  {
    name: "Tab hands the query to the agent",
    query: "at=home&palette-ask=row",
    steps: [
      press("Meta+k"),
      type("what changed"),
      press("Tab"),
      expectText("Copied for Claude Code"),
    ],
  },
  {
    name: "create a record from the button beside search",
    query: "at=home&quick-create=button",
    steps: [
      click('[aria-label="Quick create"]'),
      click('[role=menuitem]:has-text("Deal")'),
      expectText("New deal"),
    ],
  },
  {
    name: "on a phone, pick a block and then a page from one drawer",
    query: "at=home&device=phone",
    phone: true,
    steps: [
      click('[aria-label="Open navigation"]'),
      expectVisible('[role=dialog] nav[aria-label="Workspace"]'),
      click('[role=dialog] [data-block="crm"]'),
      expectVisible('[role=dialog] nav[aria-label="CRM pages"]'),
      click("[role=dialog] button:has-text('Deals')"),
      expectUrl("at=b/crm/deals"),
      expectGone("[role=dialog]"),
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
    name: "move a block out of a folder from its menu",
    query: "at=home",
    steps: [
      drag("content", "crm", 20),
      async (page) => {
        if ((await folderOf(page, "content")) === null)
          throw new Error("Content did not land in a folder");
        await page.locator('[data-block="content"]').click({ button: "right" });
        await page.locator('[role=menuitem]:has-text("Move to")').hover();
        await page.locator('[role=menuitem]:has-text("No folder")').click();
        await page.waitForTimeout(200);
        if ((await folderOf(page, "content")) !== null)
          throw new Error("Content stayed in its folder");
      },
    ],
  },
  {
    name: "name and colour a folder",
    query: "at=home",
    steps: [
      drag("content", "crm", 20),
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
    query: "at=home",
    steps: [
      async (page) => {
        await page.setViewportSize({ width: 1280, height: 420 });
        await page.locator('[aria-label$="you below"]').first().waitFor({ timeout: 4000 });
        await page.setViewportSize({ width: 1280, height: 800 });
      },
    ],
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
        await page.setViewportSize(
          journey.phone ? { width: 390, height: 844 } : { width: 1280, height: 800 },
        );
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

// PROTOTYPE ONLY. Drives the shell through every state and reports anything that fails to draw.
//
//   SNOWBLOCKS_WEB_PORT=5173 bun apps/web/prototype-smoke.ts
//
// It needs the dev server running (`just prototype`). It checks that pages draw without console
// errors or a failed part, and walks a few journeys; it does not judge how they look. Use
// prototype-shot.ts for that.
import { chromium, type Page } from "playwright";

import type { ProtoStore } from "./src/prototype/state";
import type { TweakDef } from "./src/prototype/tweaks";

declare global {
  interface Window {
    __snowblocksProto?: ProtoStore;
  }
}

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
    // Every tweak is checked on Home and on a block page, because the frame differs between them.
    for (const at of ["home", "b/crm/companies"]) {
      cases.push(`at=${at}&${tweak.id}=${option.value}`);
      if (tweak.group !== "frame") cases.push(`at=${at}&${tweak.id}=${option.value}&device=phone`);
    }
  }
}
// Home and a block in each workspace, sparse and full, and the dark theme on each device.
for (const device of ["desktop", "tablet", "phone"])
  cases.push(`at=home&theme=dark&device=${device}`);
for (const scenario of ["external", "one", "native"]) {
  cases.push(`at=home&scenario=${scenario}`);
  cases.push(`at=b/crm/companies&scenario=${scenario}&device=phone`);
}
for (const at of [
  "inbox/n-approve-followups",
  "inbox/n-question-halden",
  "inbox/n-auto-enrichment",
  "b/crm/companies/company:halden",
  "b/outreach",
])
  cases.push(`at=${at}&device=phone`);
cases.push("set=you/preferences&device=phone");
cases.push("scenario=first&device=phone");
// The search window, open: over a block, over a record in the dark, and on a phone.
cases.push("at=b/crm/companies&o=palette");
cases.push("at=b/crm/companies&peek=company:halden&o=palette&theme=dark");
cases.push("at=home&o=palette&device=phone");
for (const set of ["you/profile", "you/preferences", "workspace/blocks", "instance/overview"]) {
  cases.push(`set=${set}`);
  cases.push(`set=${set}&device=tablet&theme=dark`);
  cases.push(`set=${set}&device=phone`);
}
cases.push("scenario=first");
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
/** The marks of a rail size that its drag and its counts depend on, in px. */
const railNow = (page: Page) =>
  page.evaluate(() => {
    const box = (selector: string) => {
      const found = document.querySelector(selector)?.getBoundingClientRect();
      if (!found) throw new Error(`No ${selector}`);
      return found;
    };
    const list = box('nav[aria-label="Blocks"] .hover-scrollbar');
    const tiles = [...document.querySelectorAll('nav[aria-label="Blocks"] [data-block]')].map(
      (tile) => tile.getBoundingClientRect(),
    );
    const [first, second] = tiles;
    if (!first || !second) throw new Error("The rail has fewer than two blocks");
    return {
      rail: box('nav[aria-label="Blocks"]').width,
      bar: box("header").height,
      tab: box('[role="tab"]').height,
      tile: first.width,
      gap: second.top - first.bottom,
      fits: tiles.filter((tile) => tile.bottom <= list.bottom).length,
      places: box('[data-rail="home"]').width,
    };
  });
/** What one size of the rail promises: its hint, targets, drag and folders. */
const railSize = (size: string, hint: string): Step[] => [
  async (page) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    // The counts in the hints are for a rail with no folders in it.
    await page.evaluate(() =>
      window.__snowblocksProto?.set({
        railOrder: { "labs|many": [{ kind: "block", id: "leads" }] },
      }),
    );
    await page.waitForTimeout(200);
    const now = await railNow(page);
    for (const [says, is] of [
      [/Fits (\d+) blocks/, now.fits],
      [/Rail (\d+)/, now.rail],
      [/tile (\d+)/, now.tile],
    ] as const) {
      const said = says.exec(hint)?.[1];
      if (said !== undefined && Number(said) !== is)
        throw new Error(`The hint says "${says.exec(hint)?.[0] ?? ""}" and the rail has ${is}`);
    }
    if (now.tile + now.gap < 24 || now.places < 24)
      throw new Error(`Targets are ${now.tile + now.gap} and ${now.places}, under 24`);
    if (size.startsWith("square") && (now.rail !== now.bar || now.tile !== now.tab))
      throw new Error(`Not square: ${JSON.stringify(now)}`);
  },
  async (page) => {
    const box = async (id: string) => {
      const found = await page.locator(`[data-block="${id}"]`).boundingBox();
      if (!found) throw new Error(`No tile for ${id}`);
      return found;
    };
    const { gap } = await railNow(page);
    const grab = async (id: string) => {
      const from = await box(id);
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
    };
    // Near the top edge of a tile: the line stands in the middle of the gap, whatever its size.
    await grab("booking");
    const leads = await box("outreach");
    await page.mouse.move(leads.x + 12, leads.y + leads.height / 2, { steps: 5 });
    await page.mouse.move(leads.x + 12, leads.y + 3, { steps: 3 });
    const line = page.locator(".rail-line[data-on]");
    await line.waitFor({ timeout: 2000 });
    await page.waitForTimeout(200);
    const mark = await line.boundingBox();
    if (!mark || Math.abs(mark.y + mark.height / 2 - (leads.y - gap / 2)) > 0.6)
      throw new Error("The line is not in the middle of the gap");
    if (mark.width <= leads.width) throw new Error("The line is no wider than a tile");
    await page.mouse.up();
    await page.locator(".rail-ghost").waitFor({ state: "detached", timeout: 2000 });
    const order = await railOrder(page);
    if (order.indexOf("booking") !== order.indexOf("outreach") - 1)
      throw new Error(`Booking did not land above Outreach: ${order.join(", ")}`);
    // The middle of a tile: the two become a folder.
    await grab("content");
    const crm = await box("crm");
    await page.mouse.move(crm.x + 12, crm.y + crm.height / 2, { steps: 6 });
    await page.locator('[data-block="crm"][data-drop-into]').waitFor({ timeout: 2000 });
    await page.mouse.up();
    await page.locator('[aria-label="New folder, close folder"]').waitFor({ timeout: 2000 });
  },
];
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
      async (page) => {
        const first = await page
          .locator('nav[aria-label="Blocks"] [data-rail]')
          .first()
          .getAttribute("data-rail");
        if (first !== "start") throw new Error(`The rail starts with ${String(first)}`);
      },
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
    name: "a dragged block leaves the rail still, a line marks where it would land, and Escape puts it back",
    query: "at=home",
    steps: [
      async (page) => {
        const before = await railOrder(page);
        const above = before[before.indexOf("booking") - 1];
        const tile = await page.$('[data-block="booking"]');
        const box = await tile?.boundingBox();
        if (!tile || !box || !above) throw new Error("No tile for booking with one above it");
        // Where every tile stands. The pressed tile gives a little under the pointer, so it is
        // counted for its turn in the order and not for its edge.
        const places = () =>
          page.$$eval('nav[aria-label="Blocks"] [data-block]', (tiles) =>
            tiles
              .map((each) => {
                const id = each.getAttribute("data-block") ?? "";
                return id === "booking"
                  ? id
                  : `${id} ${String(Math.round(each.getBoundingClientRect().top))}`;
              })
              .join(", "),
          );
        const stood = await places();
        await page.mouse.move(box.x + 20, box.y + 20);
        await page.mouse.down();
        // To the top edge of the tile above: a release here would put Booking before it.
        await page.mouse.move(box.x + 24, box.y - 46, { steps: 6 });
        // A tile that is redrawn when its drag starts drops the drag. That was the first-drag bug.
        if (!(await tile.evaluate((element) => element.isConnected)))
          throw new Error("The tile was redrawn when its drag started");
        await page.locator(".rail-ghost").waitFor({ timeout: 2000 });
        const line = page.locator(".rail-line[data-on]");
        await line.waitFor({ timeout: 2000 });
        // Nothing in the rail moves until the block is dropped. Only the line shows the place.
        const during = await places();
        if (during !== stood)
          throw new Error(`The rail moved while a block was dragged: ${during}`);
        const mark = await line.boundingBox();
        const target = await page.locator(`[data-block="${above}"]`).boundingBox();
        if (!mark || !target || Math.abs(mark.y + mark.height / 2 - (target.y - 4)) > 1.5)
          throw new Error(`The line is not in the gap above ${above}`);
        if (mark.width <= box.width)
          throw new Error("The line is no wider than a tile, so the dragged tile hides it");
        await page.keyboard.press("Escape");
        await page.mouse.up();
        await page.locator(".rail-ghost").waitFor({ state: "detached", timeout: 2000 });
        const after = await railOrder(page);
        if (after.join() !== before.join())
          throw new Error(`Escape did not put the block back: ${after.join(", ")}`);
        if ((await page.locator("[data-lifted]").count()) > 0)
          throw new Error("The block stayed dimmed after the drag ended");
        if ((await page.locator(".rail-line").count()) > 0)
          throw new Error("The line stayed after the drag ended");
      },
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
    name: "The account sits at the foot of the rail in every view, and its menu has no settings",
    query: "at=home",
    steps: [
      expectVisible('nav[aria-label="Blocks"] [aria-label$="account menu"]'),
      expectVisible('nav[aria-label="Blocks"] [aria-label="Your settings"]'),
      click('[data-rail="inbox"]'),
      expectUrl("at=inbox"),
      expectVisible('nav[aria-label="Blocks"] [aria-label="Your settings"]'),
      async (page) => {
        if ((await page.locator('nav[aria-label$=" pages"]').count()) > 0)
          throw new Error("Inbox drew a page list");
      },
      click('[data-block="crm"]'),
      expectVisible('nav[aria-label="Blocks"] [aria-label="Your settings"]'),
      expectVisible('nav[aria-label="Blocks"] [aria-label$="account menu"]'),
      async (page) => {
        if ((await page.locator('[aria-label="Your settings"]').count()) !== 1)
          throw new Error("A block's view drew the settings cog somewhere besides the rail");
      },
      click('nav[aria-label="Blocks"] [aria-label$="account menu"]'),
      expectVisible('[role="menu"] >> text=Switch workspace'),
      expectGone('[role="menu"] >> text=Your settings'),
      press("Escape"),
      click('[data-rail="home"]'),
      expectUrl("at=home"),
    ],
  },
  {
    name: "Home is a greeting, search and six recents, and nothing else",
    query: "at=home",
    steps: [
      expectText("Welcome back, Mara"),
      async (page) => {
        const cards = await page.locator("section ul > li:visible").count();
        if (cards !== 6) throw new Error(`Home shows ${String(cards)} recent cards`);
        for (const gone of ["[data-home-block]", 'button:has-text("View all")'])
          if ((await page.locator(gone).count()) > 0) throw new Error(`Home still draws ${gone}`);
      },
      (page) =>
        page
          .getByRole("button", { name: /Halden Robotics/ })
          .first()
          .click(),
      expectUrl("company:halden"),
    ],
  },
  {
    name: "a block's list holds its pages and no row into the Inbox",
    query: "at=b/outreach",
    steps: [
      expectVisible('nav[aria-label="Outreach pages"]'),
      async (page) => {
        if ((await page.getByText(/\d+ needs? you/).count()) > 0)
          throw new Error("The page list still links to the Inbox");
      },
    ],
  },
  {
    name: "on a phone, the Inbox filters fit the screen and an item has one header",
    query: "at=inbox&device=phone",
    phone: true,
    steps: [
      async (page) => {
        const wide = await page.evaluate(() =>
          [...document.querySelectorAll("main *")].some(
            (element) =>
              element.scrollWidth > element.clientWidth + 1 &&
              getComputedStyle(element).overflowX !== "visible" &&
              getComputedStyle(element).overflowX !== "hidden",
          ),
        );
        if (wide) throw new Error("Something in the Inbox scrolls sideways");
      },
      click('button:has-text("Source")'),
      click('[role=menuitemradio]:has-text("Outreach")'),
      expectGone("[role=menu]"),
      expectText("Tomás Ferreira replied"),
      expectGone('button:has-text("Send 42 follow-ups")'),
      click('button:has-text("Tomás Ferreira replied")'),
      expectUrl("at=inbox/n-reply-tomas"),
      expectVisible('[aria-label="Back to the Inbox"]'),
      expectGone('[aria-label="Open navigation"]'),
      click('[aria-label="Previous item"]'),
      expectUrl("at=inbox/n-credentials-linkedin"),
      click('[aria-label="Back to the Inbox"]'),
      expectUrl("at=inbox"),
      expectVisible('[aria-label="Open navigation"]'),
    ],
  },
  {
    name: "Home's field opens the same search window as the title bar",
    query: "at=home",
    steps: [
      async (page) => {
        const top = async () => {
          const popup = page.locator('[data-slot="dialog-content"]');
          await popup.waitFor({ state: "visible", timeout: 4000 });
          await page.waitForTimeout(300);
          const box = await popup.boundingBox();
          if (!box) throw new Error("No search window");
          return `${String(Math.round(box.x))},${String(Math.round(box.y))},${String(Math.round(box.width))}`;
        };
        await page.locator("[data-home-search]").click();
        const fromField = await top();
        await page.keyboard.press("Escape");
        await page.locator('[data-slot="dialog-content"]').waitFor({ state: "hidden" });
        await page.locator('[aria-label="Search"]').click();
        const fromBar = await top();
        if (fromField !== fromBar)
          throw new Error(
            `The window opened at ${fromField} from the field, ${fromBar} from the bar`,
          );
      },
      type("kestrel"),
      press("Enter"),
      expectText("Kestrel Payments"),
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
    steps: [
      click('[aria-label="Search"]'),
      expectVisible('[cmdk-group-heading]:has-text("Recent")'),
    ],
  },
  {
    name: "search previews the highlighted result and filters by kind",
    query: "at=b/crm/companies",
    steps: [
      press("Meta+k"),
      type("hal"),
      expectVisible('aside :text("Warehouse automation, Rotterdam")'),
      click('button[aria-pressed]:has-text("Pages")'),
      expectText("Nothing matches"),
    ],
  },
  {
    name: "create a record with a command in search",
    query: "at=inbox",
    steps: [
      press("Meta+k"),
      type("new deal"),
      expectVisible('[cmdk-group-heading]:has-text("Commands")'),
      press("Enter"),
      expectText("The prototype stops here"),
    ],
  },
  {
    name: "settings switch between You, Workspace and Snowblocks instance",
    query: "at=home",
    steps: [
      press("Meta+,"),
      click('nav[aria-label="Settings scope"] button:has-text("Snowblocks instance")'),
      expectVisible('nav[aria-label="Snowblocks instance settings"]'),
      click('nav[aria-label="Settings scope"] button:has-text("Workspace")'),
      expectVisible('nav[aria-label="Workspace settings"]'),
    ],
  },
  {
    name: "on a phone, the drawer is the rail alone on Home and adds the pages in a block",
    query: "at=home&device=phone",
    phone: true,
    steps: [
      click('[aria-label="Open navigation"]'),
      expectVisible('[role=dialog] nav[aria-label="Blocks"]'),
      async (page) => {
        if ((await page.locator('[role=dialog] nav[aria-label$=" pages"]').count()) > 0)
          throw new Error("Home's drawer drew a list");
        await page.waitForTimeout(300);
        const box = await page.locator("[role=dialog]").boundingBox();
        if (!box || box.width > 90)
          throw new Error(`Home's drawer is ${String(box?.width)} wide, wider than the rail`);
      },
      click('[role=dialog] [data-rail="inbox"]'),
      expectUrl("at=inbox"),
      expectGone("[role=dialog]"),
      click('[aria-label="Open navigation"]'),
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
  ...(tweaks.find((tweak) => tweak.id === "rail")?.options ?? []).map((option) => ({
    name: `rail size ${option.value} keeps what its hint says, its targets and its drag`,
    query: `at=home&scenario=many&rail=${option.value}`,
    steps: railSize(option.value, option.hint ?? ""),
  })),
  {
    name: "a phone keeps today's rail whatever the rail size is",
    query: "at=home&scenario=many&rail=small&device=phone",
    phone: true,
    steps: [
      click('[aria-label="Open navigation"]'),
      expectVisible('[role=dialog] [data-block="crm"]'),
      async (page) => {
        await page.waitForTimeout(300);
        const tile = await page.locator('[role=dialog] [data-block="crm"]').boundingBox();
        const next = await page.locator('[role=dialog] [data-block="booking"]').boundingBox();
        if (!tile || !next || tile.width !== 40 || next.y - tile.y !== 48)
          throw new Error(`The drawer's tiles are ${String(tile?.width)} wide`);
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

// The design page stands outside the shell, so it has to bring the system's tokens with it: a
// page that loads without them still draws, in the stock theme.
let designPages = 0;
for (const theme of ["light", "dark"]) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  const label = `design page, ${theme}`;
  try {
    await page.goto(`http://127.0.0.1:${port}/design?theme=${theme}`, { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Rules" }).waitFor({ timeout: 4000 });
    await page.waitForTimeout(300);
    const root = await page.evaluate(() => ({
      scoped: document.documentElement.classList.contains("proto-doc"),
      dark: document.documentElement.classList.contains("dark"),
      font: getComputedStyle(document.body).fontFamily,
    }));
    if (!root.scoped) failures.push(`${label}\n    drew without the system's tokens`);
    else if (root.dark !== (theme === "dark"))
      failures.push(`${label}\n    drew in the other theme`);
    else if (!root.font.includes("IBM Plex Sans"))
      failures.push(`${label}\n    set in ${root.font}`);
    else if (errors.length > 0) failures.push(`${label}\n    ${errors[0]}`);
  } catch (error) {
    failures.push(`${label}\n    ${String(error).split("\n").slice(0, 3).join(" ")}`);
  }
  designPages += 1;
  await page.close();
}
await browser.close();

console.log(
  `${done} states, ${journeys} journeys and ${designPages} design pages checked, ${failures.length} failed`,
);
for (const failure of failures) console.log(`  ${failure}`);
process.exit(failures.length > 0 ? 1 : 0);

// PROTOTYPE ONLY. Drives the shell through every state and reports anything that fails to draw.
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
  "b/crm/contacts/person:ines",
  "b/crm/deals/deal:halden-pilot",
  "b/outreach",
])
  cases.push(`at=${at}&device=phone`);
cases.push("scenario=first&device=phone");
// The search window, open: over a block, over a record in the dark, and on a phone.
cases.push("at=b/crm/companies&o=palette");
// The page of connections, one connection, what each block uses, and what the CRM shows without a
// mailbox.
const connections = "at=b/crm/companies&set=connections/all";
cases.push(
  connections,
  `${connections}&crmApps=google`,
  `${connections}&crmMail=unset&device=phone`,
);
for (const set of [
  "connections/all/mara",
  "connections/all/app-gmail",
  "connections/app",
  "blocks/crm/connections",
  "blocks/booking/connections",
  "blocks/outreach/connections",
]) {
  cases.push(`at=b/crm/companies&set=${set}`);
  cases.push(`at=b/crm/companies&set=${set}&crmMail=lost&device=phone`);
}
cases.push("at=b/automations&o=crm/tools");
for (const mail of ["lost", "off", "unset"]) cases.push(`at=b/crm/companies&crmMail=${mail}`);
cases.push("at=b/crm/companies&crmData=empty", "at=b/crm/companies&crmData=empty&device=phone");
cases.push("at=b/crm/companies&peek=company:halden&o=palette&theme=dark");
cases.push("at=home&o=palette&device=phone");
for (const set of [
  "you/account",
  "you/preferences",
  "you/notifications",
  "you/agents",
  "workspace/general",
  "workspace/blocks",
  "workspace/plugins",
  "workspace/automations",
  "instance/overview",
  "instance/access",
  "instance/workspaces",
  "instance/health",
  "instance/version",
  "instance/backups",
]) {
  cases.push(`set=${set}&pages=later`);
  cases.push(`set=${set}&pages=later&look=compact`);
  cases.push(`set=${set}&pages=later&device=tablet&theme=dark`);
  cases.push(`set=${set}&pages=later&device=phone`);
}
cases.push("scenario=first");
for (const page of ["help", "help/shortcuts", "help/new"]) {
  cases.push(`at=${page}`);
  cases.push(`at=${page}&device=phone&theme=dark`);
}
for (const overlay of [
  "add",
  "add:Ledgerly",
  "choose-blocks",
  "choose-apps",
  "choose-apps/own",
  "choose-apps/app:jira",
  "add/own",
  "add/app:n8n",
  "add/app:jira",
  "add/app:make",
  "add/app:confluence",
  "add/app:notion",
  "add/repository",
  "edit-block:linear",
  "remove-block:linear",
  "remove-block:booking",
  "invite",
  "end-setup",
  "new-workspace",
  "palette",
  "sign-in:glasswing",
]) {
  cases.push(`o=${overlay}`);
  cases.push(`o=${overlay}&device=phone&theme=dark`);
}
// The three windows in which blocks are picked: every tab, for every role, in both looks.
const SETUP = "at=start&scenario=first&o=choose";
for (const window of [
  `${SETUP}-blocks`,
  `${SETUP}-apps`,
  "o=add/native&rail=off",
  "o=add/external",
  "o=add/custom",
  "o=add&rail=off&role=editor",
  "o=add&rail=off&role=viewer",
]) {
  cases.push(window, `${window}&look=compact&theme=dark`);
  cases.push(`${window}&device=tablet`, `${window}&device=phone`);
}
// A block's settings.
for (const set of ["blocks/crm", "blocks/outreach", "blocks/knowledge"]) {
  cases.push(`set=${set}`, `set=${set}&role=viewer`);
  cases.push(`set=${set}&device=phone&theme=dark`);
}
// Whatever opens over Settings takes its place.
for (const overlay of ["add", "edit-block:linear", "remove-block:booking"])
  cases.push(`set=workspace/blocks&o=${overlay}`);
cases.push("at=b/crm/companies&peek=company:halden&o=add");
cases.push("at=b/crm/companies&peek=company:halden&set=you/preferences");
for (const device of ["desktop", "tablet", "phone"]) {
  cases.push(`at=start&scenario=first&device=${device}`);
  for (const rail of ["both", "twice"]) cases.push(`at=home&rail=${rail}&device=${device}`);
  cases.push(`at=b/my-gmail&rail=own&device=${device}`);
  cases.push(`o=share-block:my-gmail&rail=own&device=${device}`);
}
for (const step of [
  "where",
  "server",
  "connect",
  "create",
  "setup",
  "signin",
  "ended",
  "code",
  "google",
  "join",
  "join-signin",
  "join-as",
  "join-member",
  "join-unknown",
  "join-used",
  "join-revoked",
  "join-replaced",
  "join-expired",
  "join-elsewhere",
  "paste-link",
  "forgot",
  "reset",
  "reset-done",
  "reset-used",
  "reset-expired",
  "connections",
  "new-address",
  "known",
  "replaced",
  "different",
  "app-too-old",
  "server-too-old",
  "connection-lost",
  "no-workspaces",
  "cannot-create",
  "access-ended",
  "command-line",
  "command-line-allowed",
  "command-line-refused",
  "command-line-used",
  "command-line-expired",
  "command-line-unknown",
  "agent",
  "agent-web",
  "agent-allowed",
  "agent-refused",
  "agent-expired",
  "agent-unknown",
  "stopped",
]) {
  cases.push(`o=entry/${step}&host=app&login=google`);
  cases.push(`o=entry/${step}&device=phone&theme=dark`);
}
for (const domain of ["ip", "local"]) {
  cases.push(`set=instance/overview&domain=${domain}`);
  cases.push(`set=instance/overview&domain=${domain}&device=phone&theme=dark`);
}
for (const version of ["new", "failed", "docker"])
  cases.push(
    `set=instance/version&version=${version}`,
    `set=instance/version&version=${version}&device=phone&theme=dark`,
  );
cases.push(
  "set=instance/overview&domain=local&host=app",
  "set=you/agents&scenario=first",
  "at=start&scenario=first&pages=later",
);
// Each role meets the pages that change with what it may do.
for (const role of ["admin", "editor", "viewer"])
  for (const set of ["you/account", "workspace/general", "workspace/blocks"])
    cases.push(`set=${set}&role=${role}`);
cases.push("o=move-server&domain=local", "o=move-server&domain=local&device=phone&theme=dark");
for (const ws of ["advisory", "sandbox"]) cases.push(`ws=${ws}`);

const failures: string[] = [];
let done = 0;

/** How many columns a window lists its blocks in, or none for a case that opens none. */
function columnsOf(query: string): number | undefined {
  const phone = query.includes("device=phone");
  if (query.includes("o=add/custom")) return phone ? 1 : 2;
  if (/o=(choose-blocks|add\/native)/.test(query)) return phone ? 3 : 6;
  if (/o=(choose-apps|add\/external)(&|$)/.test(query)) return phone ? 4 : 6;
  return undefined;
}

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
  const { windows, columns, cut } = await page.evaluate(() => {
    const seen = (each: Element) => each.checkVisibility({ visibilityProperty: true });
    const tiles = [...document.querySelectorAll<HTMLElement>("[data-tile], [data-here]")].filter(
      (tile) => !tile.closest("section[aria-label='Off your rail']"),
    );
    return {
      windows: [...document.querySelectorAll("[role=dialog], [role=alertdialog]")].filter(seen)
        .length,
      columns: new Set(tiles.map((tile) => Math.round(tile.getBoundingClientRect().left))).size,
      cut: tiles
        .map((tile) => tile.querySelector<HTMLElement>(".truncate.font-medium"))
        .filter((name) => name && name.scrollWidth > name.clientWidth)
        .map((name) => name?.textContent),
    };
  });
  page.off("pageerror", onError);
  const wide = columnsOf(query);
  const failed = FAILED.find((phrase) => text.includes(phrase));
  if (failed) failures.push(`${query}\n    drew "${failed}"`);
  else if (errors.length > 0) failures.push(`${query}\n    ${errors[0]}`);
  else if (text.trim().length < 20) failures.push(`${query}\n    drew an empty page`);
  else if (overflow > 1) failures.push(`${query}\n    scrolls sideways by ${overflow}px`);
  else if (windows > 1) failures.push(`${query}\n    shows ${String(windows)} windows at once`);
  else if (wide && columns !== wide)
    failures.push(`${query}\n    stands in ${String(columns)} columns instead of ${String(wide)}`);
  else if (cut.length > 0) failures.push(`${query}\n    cuts the name of ${cut.join(", ")}`);
  done += 1;
}

// `--only <text>` runs the journeys whose name holds the text, for a quick answer while editing.
const onlyAt = process.argv.indexOf("--only");
const only = onlyAt > 0 ? process.argv[onlyAt + 1] : undefined;
// `--part 1/2` takes every second state and journey, so two runs side by side cover them all.
const partAt = process.argv.indexOf("--part");
const [part = 1, parts = 1] =
  partAt > 0 ? (process.argv[partAt + 1] ?? "1/1").split("/").map(Number) : [];
const mine = (_: unknown, index: number) => index % parts === part - 1;
const queue = only ? [] : cases.filter(mine);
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
  page.$$eval('nav[aria-label="Workspace navigation"] [data-block]', (tiles) =>
    tiles.map((tile) => tile.getAttribute("data-block") ?? ""),
  );
/** Drags one rail tile onto another: near its top edge to reorder, its middle to make a folder. */
const drag =
  (from: string, to: string, onto: "top" | "middle"): Step =>
  async (page) => {
    const box = async (id: string) => {
      const found = await page.locator(`[data-block="${id}"]`).first().boundingBox();
      if (!found) throw new Error(`No tile for ${id}`);
      return found;
    };
    const start = await box(from);
    const end = await box(to);
    const x = end.x + end.width / 2;
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, end.y + end.height * 0.75, { steps: 8 });
    await page.mouse.move(x, end.y + end.height * (onto === "top" ? 0.125 : 0.5), { steps: 4 });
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
/** A measure of the look in use, in px. */
const token = (page: Page, name: string) =>
  page.evaluate(
    (key) => Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue(key)),
    name,
  );
const lookOf = (page: Page) => page.evaluate(() => document.documentElement.dataset.look);
/** What has to line up in either look, and the smallest thing a pointer has to hit. */
const linesUp: Step = async (page) => {
  const { rows, small } = await page.evaluate(() => {
    const middle = (each: Element) => {
      const { top, height } = each.getBoundingClientRect();
      return top + height / 2;
    };
    return {
      // Home in the rail, the block's name over its pages, and the page's own header.
      rows: [...document.querySelectorAll('[data-rail="home"], [class*="--head-h"]')].map(middle),
      small: [
        ...document.querySelectorAll('[data-block], [data-rail], [data-slot="button"], nav button'),
      ]
        .filter((each) => {
          const { height } = each.getBoundingClientRect();
          return height > 0 && height < 24;
        })
        .map((each) => each.getAttribute("aria-label") ?? each.textContent),
    };
  });
  if (rows.length !== 3 || rows.some((row) => Math.abs(row - (rows[0] ?? 0)) > 0.5))
    throw new Error(`Home and the two headers stand at ${rows.join(", ")}`);
  if (small.length > 0) throw new Error(`Lower than 24px: ${small.join(", ")}`);
};
/** The side view, the rows of a table, and the icon that opens one of them beside the list. */
const SIDE = '[aria-label="Side view"]';
const ROWS = '[data-keep="table"]';
const beside =
  (name: string): Step =>
  async (page) => {
    await page.locator(`main button:text-is("${name}")`).first().hover({ timeout: 4000 });
    await page.locator(`[aria-label="Open ${name} beside"]`).first().click({ timeout: 4000 });
  };
const rightClick =
  (selector: string): Step =>
  (page) =>
    page.locator(selector).first().click({ button: "right", timeout: 4000 });
const expectRail =
  (blocks: string[]): Step =>
  async (page) => {
    const found = await railOrder(page);
    // An app that is not listed gets an id that starts with "own".
    if (found.length !== blocks.length || blocks.some((id, at) => !found[at]?.startsWith(id)))
      throw new Error(`The rail holds ${found.join(", ")}`);
  };
const PLUS = 'nav [data-rail="add"]';
const tab = (name: "Snowblocks" | "External" | "Custom") =>
  click(`nav[aria-label="Kinds of blocks"] button:has-text("${name}")`);
/** The button at the foot of a window for choosing. */
const add = (amount: string) => click(`[role=dialog] button:text-is("Add ${amount}")`);
const JUST_ME =
  "[role=dialog] [role=radio]:has-text('Just me'), [role=dialog] label:has-text('Just me')";
/** In the middle of the app, to the pixel that rounding takes. */
const expectCentred: Step = async (page) => {
  await page.waitForTimeout(250);
  const box = await page.locator("[role=dialog]").last().boundingBox();
  const size = page.viewportSize();
  if (!box || !size) throw new Error("There is no window");
  const off = [
    box.x + box.width / 2 - size.width / 2,
    box.y + box.height / 2 - size.height / 2,
  ].map(Math.round);
  if (off.some((by) => Math.abs(by) > 1))
    throw new Error(`The window is ${off.join(" and ")}px off the middle`);
};
const BACK = "[role=dialog] button[aria-label='Back']";
/** What the focus has to be on, so that the keyboard goes on from there. */
const expectFocus =
  (selector: string): Step =>
  async (page) => {
    await page.waitForFunction((value) => document.activeElement?.matches(value), selector, {
      timeout: 4000,
    });
  };
const scrollTop = (page: Page) =>
  page.evaluate(() => document.querySelector("[data-scroll]")?.scrollTop ?? 0);
const OPEN_DEALS = "at=b/crm/deals&crmView=deals-open";
/** A chip by the sentence it reads as. */
const expectFilter = (sentence: string) => expectVisible(`[role=group][aria-label="${sentence}"]`);
const ASKED: [typed: string, said: string][] = [
  ["next q", "is next quarter"],
  ["45", "is in the next 45 days"],
  ["no move for 30 days", "is more than 30 days ago"],
  ["before 20 january", "is before 20 Jan"],
  ["since 1 dec", "is after 30 Nov"],
  ["until 20 jan", "is before 21 Jan"],
  ["last month or empty", "is last month or empty"],
  ["empty", "is empty"],
];
const NATIVE = [
  "Leads",
  "Outreach",
  "Booking",
  "Advertising",
  "Content",
  "Knowledge",
  "Projects",
  "Automations",
];
const listWidth = (page: Page) =>
  page.evaluate(
    () => document.querySelector('nav[aria-label="CRM pages"]')?.getBoundingClientRect().width ?? 0,
  );
const JOURNEYS: { name: string; query: string; phone?: boolean; steps: Step[] }[] = [
  {
    name: "install on a server, create an account, then set a domain from Get started",
    query: "o=entry/where&host=app",
    steps: [
      click("text=On a server"),
      click("button:has-text('Continue')"),
      expectText("203.0.113.24"),
      click("button:has-text('Create account')"),
      expectText("Name your workspace"),
      click("input"),
      type("Atlas Works"),
      press("Enter"),
      click("[data-step=domain] button"),
      click("input[placeholder^='snowblocks']"),
      type("work.atlas.example"),
      press("Enter"),
      expectText("Add this record at your domain provider"),
      click("button:has-text('Use this domain')"),
      async (page) =>
        page.locator("[aria-label='More for work.atlas.example']").waitFor({ timeout: 9000 }),
      press("Escape"),
      expectVisible("[aria-label='Use your own domain, done']"),
    ],
  },
  {
    name: "set up this machine, then move to a server",
    query: "o=entry/where&host=app&pages=later",
    steps: [
      click("text=On this machine"),
      async (page) => page.locator("text=Create your account").waitFor({ timeout: 9000 }),
      click("button:has-text('Create account')"),
      click("input"),
      type("Atlas Works"),
      press("Enter"),
      expectVisible("[aria-label='Choose your blocks, to do']"),
      expectGone("[data-step=domain]"),
      click("button[aria-label^='Address']"),
      expectText("Only this machine can open it."),
      press("Escape"),
      press("Meta+,"),
      click('nav[aria-label="Settings scope"] button:has-text("Snowblocks instance")'),
      click("button:text-is('Move')"),
      click("button[type=submit]:has-text('Move')"),
      async (page) =>
        page.locator("[role=dialog] button:text-is('Done'):enabled").click({ timeout: 9000 }),
      press("Escape"),
      click("button[aria-label^='Address']"),
      expectText("203.0.113.24"),
    ],
  },
  {
    name: "allow the command line to sign in",
    query: "o=entry/command-line",
    steps: [
      expectText("BXKR-PMTW"),
      click("button:text-is('Allow')"),
      expectText("Go back to the terminal"),
    ],
  },
  {
    name: "sign out, then sign in with a password and a code",
    query: "at=home&host=app&login=code",
    steps: [
      click("button[aria-label$='account menu']"),
      click("[role=menuitem]:has-text('Log out')"),
      click("button:has-text('Sign in')"),
      type("123456"),
      expectText("Welcome back"),
    ],
  },
  {
    name: "join by pasting an invitation",
    query: "o=entry/connect&host=app",
    steps: [
      click("input"),
      type("https://blocks.tidewater.example/join#x"),
      press("Enter"),
      async (page) => page.waitForTimeout(700),
      expectText("Join Tidewater Labs"),
      click("button:has-text('Join')"),
      expectText("Welcome back"),
    ],
  },
  {
    name: "copy the address and open its settings",
    query: "at=home&domain=ip",
    steps: [
      click("button[aria-label^='Address']"),
      click("[role=menuitem]:has-text('203.0.113.24')"),
      expectText("Copied"),
      click("[role=menuitem]:has-text('Use your own domain')"),
      expectUrl("set=instance"),
    ],
  },
  {
    name: "a Viewer copies the address and has no way to its settings",
    query: "at=home&role=viewer",
    steps: [
      click("button[aria-label^='Address']"),
      expectText("Your server’s IP address"),
      async (page) => {
        if ((await page.locator("text=Address settings").count()) > 0)
          throw new Error("A Viewer sees the address settings");
      },
    ],
  },
  {
    name: "appoint a second administrator, who then lets the first one stop",
    query: "at=home",
    steps: [
      press("Meta+,"),
      click('nav[aria-label="Settings scope"] button:has-text("Snowblocks instance")'),
      expectGone("button[aria-label='More for mara']"),
      click("button[aria-label='More for jonas']"),
      click("[role=menuitem]:has-text('Make administrator')"),
      click("[role=alertdialog] input[type=password]"),
      type("a synthetic password"),
      click("[role=alertdialog] button:has-text('Make administrator')"),
      expectGone("[role=alertdialog]"),
      click("button[aria-label='More for mara']"),
      click("[role=menuitem]:has-text('Remove as administrator')"),
      expectText("Stop being an administrator?"),
    ],
  },
  {
    name: "a new workspace has four steps, and connecting an agent is one of them",
    query: "at=start&scenario=first&domain=ip",
    steps: [
      async (page) => {
        const steps = await page.locator("[data-step]").count();
        if (steps !== 4) throw new Error(`Get started has ${String(steps)} steps`);
      },
      click("[data-step=agent] button"),
      expectText("claude mcp login snowblocks"),
      click("[data-step=agent] label:has-text('Codex')"),
      expectText("codex mcp add snowblocks"),
      click("[data-step=agent] button:has-text('Copy')"),
      expectVisible("[aria-label='Connect your agent, done']"),
    ],
  },
  {
    name: "allow an agent, then disconnect it",
    query: "o=entry/agent",
    steps: [
      expectText("a program on this machine"),
      click("button:text-is('Allow')"),
      expectText("Your agent is connected"),
      async (page) => page.goto(`http://127.0.0.1:${port}/prototype?set=you/agents&bare=1`),
      click("button[aria-label='Disconnect Codex']"),
      click("[role=alertdialog] button:text-is('Disconnect')"),
      expectGone("button[aria-label='Disconnect Codex']"),
      expectVisible("button[aria-label='Disconnect Claude Code']"),
    ],
  },
  {
    name: "an administrator hears of an update and installs it",
    query: "at=home&notice=update",
    steps: [
      click("button:has-text('Open settings')"),
      click("[role=dialog] button:text-is('Update')"),
      click("[role=alertdialog] button:text-is('Update')"),
      expectText("Snowblocks is updated to 1.1.0"),
      expectText("Up to date"),
    ],
  },
  {
    name: "stop Snowblocks on this machine and start it again",
    query: "at=home&domain=local&host=app",
    steps: [
      press("Meta+,"),
      click('nav[aria-label="Settings scope"] button:has-text("Snowblocks instance")'),
      click("button:text-is('Stop')"),
      click("[role=alertdialog] button:text-is('Stop')"),
      expectText("Snowblocks is stopped"),
      click("button:text-is('Start')"),
      expectVisible('nav[aria-label="Workspace navigation"]'),
    ],
  },
  {
    name: "an administrator makes a password link, and it sets a new password",
    query: "at=home",
    steps: [
      async (page) => page.goto(`http://127.0.0.1:${port}/prototype?set=instance/overview&bare=1`),
      click("button[aria-label='More for jonas']"),
      click("[role=menuitem]:has-text('Make a password link')"),
      click("[role=alertdialog] input[type=password]"),
      type("a synthetic password"),
      click("[role=alertdialog] button:has-text('Make link')"),
      expectText("Send it only to them"),
      async (page) => page.goto(`http://127.0.0.1:${port}/prototype?o=entry/forgot&bare=1`),
      click("button:has-text('I have a link')"),
      click("button:has-text('Set password')"),
      expectText("Username or email"),
    ],
  },
  {
    name: "name the workspace, choose blocks, end setup, then find Get started again in Help",
    query: "scenario=first&pages=later",
    steps: [
      click("input"),
      type("Atlas Works"),
      press("Enter"),
      expectText("Atlas Works is ready for your team"),
      async (page) => {
        const first = await page
          .locator('nav[aria-label="Workspace navigation"] [data-rail]')
          .first()
          .getAttribute("data-rail");
        if (first !== "start") throw new Error(`The rail starts with ${String(first)}`);
      },
      click("[data-step=block] button"),
      expectVisible("[role=dialog] button:text-is('Add 8 blocks')"),
      click("[role=dialog] [role=checkbox][aria-label='Content']"),
      click("[role=dialog] [role=checkbox][aria-label='Advertising']"),
      click("[role=dialog] button:text-is('Add 6 blocks')"),
      expectVisible("[aria-label='Choose your blocks, done']"),
      expectRail(["crm", "leads", "outreach", "booking", "knowledge", "projects", "automations"]),
      click("button:has-text('Skip setup')"),
      click("[role=alertdialog] button:has-text('Skip setup')"),
      expectUrl("at=home"),
      expectGone('[data-rail="start"]'),
      click('[aria-label="Help"]'),
      click('nav[aria-label="Help pages"] button:has-text("Get started")'),
      expectVisible('[data-rail="start"]'),
    ],
  },
  {
    name: "keep CRM and add one optional block",
    query: "at=start&scenario=first&pages=later",
    steps: [
      click("button:has-text('Choose blocks')"),
      ...NATIVE.map((name) => click(`[role=dialog] [role=checkbox][aria-label="${name}"]`)),
      expectVisible("[role=dialog] button:text-is('Continue with CRM')"),
      click("[role=dialog] [role=checkbox][aria-label='Leads']"),
      click("[role=dialog] button:text-is('Add 1 block')"),
      expectGone("[role=dialog]"),
      expectRail(["crm", "leads"]),
      expectVisible("[aria-label='Choose your blocks, done']"),
    ],
  },
  {
    name: "Enter adds all eight optional blocks alongside CRM",
    query: "at=start&scenario=first&pages=later",
    steps: [
      click("[data-step=block] button"),
      expectVisible("[role=dialog] button:text-is('Add 8 blocks')"),
      press("Enter"),
      expectGone("[role=dialog]"),
      async (page) => {
        const count = (await railOrder(page)).length;
        if (count !== 9) throw new Error(`Enter added ${String(count)} blocks`);
      },
    ],
  },
  {
    name: "add the apps a team uses: one of them asks for its address, and one is their own",
    query: "at=start&scenario=first",
    steps: [
      click("[data-step=external] button"),
      expectVisible("[role=dialog] button:text-is('Add apps'):disabled"),
      expectVisible("[role=dialog] :text-is('Everyone')"),
      expectCentred,
      click("[data-pick=attio]"),
      click("[data-pick=gmail]"),
      click("[data-pick=gmail]"),
      expectVisible("[role=dialog] button:text-is('Add 1 app')"),
      // Going back from the address leaves the app unticked, and the rest as it was.
      click("[data-pick=jira]"),
      expectFocus("[role=dialog] input"),
      expectGone("[data-pick=gmail]"),
      click(BACK),
      expectVisible("[data-pick=jira][aria-checked=false]"),
      expectVisible("[data-pick=attio][aria-checked=true]"),
      expectFocus("[data-pick=jira]"),
      click("[data-pick=jira]"),
      type("tidewater"),
      expectText("https://tidewater.atlassian.net"),
      press("Enter"),
      expectVisible("[data-pick=jira][aria-checked=true]"),
      click("[role=dialog] button:has-text('Add your own app')"),
      type("Ledgerly"),
      press("Tab"),
      type("https://ledgerly.example.com"),
      press("Enter"),
      expectVisible("[data-pick=new-0][aria-checked=true]"),
      expectFocus("[data-pick=new-0]"),
      click("[role=dialog] button:text-is('Add 3 apps')"),
      expectGone("[role=dialog]"),
      expectRail(["crm", "attio", "jira", "own"]),
      expectVisible("[aria-label='Add the apps you use, done']"),
    ],
  },
  {
    name: "add your own app, change it, then remove it",
    query: "at=home",
    steps: [
      click(PLUS),
      tab("External"),
      click("button:has-text('Add your own app')"),
      type("Ledger"),
      press("Tab"),
      type("ledger"),
      press("Enter"),
      expectText("Use a web address that starts with http"),
      press("Meta+a"),
      type("https://ledger.example.com"),
      press("Enter"),
      expectVisible("[data-pick=new-0][aria-checked=true]"),
      expectGone('[data-block][aria-label^="Ledger"]'),
      add("1 app"),
      expectGone("[role=dialog]"),
      click('[data-block][aria-label^="Ledger"]'),
      click("main [aria-label^='Edit']"),
      press("Meta+a"),
      type("Books"),
      click("[role=dialog] button:has-text('Save')"),
      expectVisible('[data-block][aria-label^="Books"]'),
      click("main [aria-label^='Remove']"),
      click("[role=alertdialog] button:has-text('Remove')"),
      expectUrl("at=home"),
      expectGone('[data-block][aria-label^="Books"]'),
    ],
  },
  {
    name: "a search by another name finds the app, and one that finds nothing offers to add it",
    query: "at=home",
    steps: [
      click(PLUS),
      tab("External"),
      click("[role=dialog] input"),
      type("GoHighLevel"),
      expectVisible('[data-pick="highlevel"]'),
      press("Meta+a"),
      type("Facebook Ads"),
      expectVisible('[data-pick="meta-ads-manager"]'),
      press("Meta+a"),
      type("Ledgerly"),
      expectText("No app called “Ledgerly” here"),
      click("button:has-text('Add Ledgerly')"),
      async (page) => {
        const name = await page.getByLabel("Name", { exact: true }).inputValue();
        if (name !== "Ledgerly") throw new Error(`The name is filled in as "${name}"`);
      },
      // Back leads to the search, and Escape closes the window with the form in it.
      click(BACK),
      expectText("No app called “Ledgerly” here"),
      async (page) => {
        const typed = await page.locator("[role=dialog] input[type=search]").inputValue();
        if (typed !== "Ledgerly") throw new Error(`The search holds "${typed}"`);
      },
      click("button:has-text('Add Ledgerly')"),
      press("Escape"),
      expectGone("[role=dialog]"),
    ],
  },
  {
    name: "Back from a form finds the list where it was left",
    query: "at=home",
    steps: [
      click(PLUS),
      tab("External"),
      async (page) => {
        // Low enough that the list has to scroll.
        await page.setViewportSize({ width: 1280, height: 660 });
        await page.locator("[data-scroll]").evaluate((list) => {
          list.scrollTop = 60;
        });
        const before = await scrollTop(page);
        if (before === 0) throw new Error("The list does not scroll, so this checks nothing");
        await page.locator('[data-pick="n8n"]').click();
        await page.locator(BACK).click();
        await page.locator('[data-pick="n8n"]').waitFor();
        const after = await scrollTop(page);
        if (Math.abs(after - before) > 1)
          throw new Error(`The list went from ${String(before)} to ${String(after)}`);
      },
      expectFocus('[data-pick="n8n"]'),
      expectVisible('nav[aria-label="Kinds of blocks"] [aria-current=true]:text-is("External")'),
      // On the page of a form, too, the close button closes the window.
      click("button:has-text('Add your own app')"),
      click("[role=dialog] button[aria-label='Close']"),
      expectGone("[role=dialog]"),
    ],
  },
  {
    name: "add an app twice, under a name of its own, and give it another picture",
    query: "at=home",
    steps: [
      click(PLUS),
      tab("External"),
      expectVisible('button[data-pick="notion"][aria-label*="Add another"]'),
      click('[data-pick="notion"]'),
      expectText("Add another Notion"),
      async (page) => {
        const name = page.getByLabel("Name", { exact: true });
        if ((await name.inputValue()) !== "Notion 2") throw new Error("The name is not filled in");
        const address = await page.getByLabel("Web address").inputValue();
        if (!address.startsWith("https://")) throw new Error("The address is not filled in");
      },
      expectVisible("[role=dialog] label:has(input[aria-label='Notion logo']:checked)"),
      expectGone("[role=dialog] :text-is('Colour')"),
      type("Notion"),
      press("Enter"),
      expectText("You already have “Notion”. Use another name."),
      press("Meta+a"),
      type("Team wiki"),
      press("Enter"),
      expectFocus('[data-pick="new-0"][aria-checked=true]'),
      add("1 app"),
      // The logo stays under another name. Another picture asks for a colour, and the logo returns.
      expectVisible('nav [data-block].plate[aria-label^="Team wiki"]'),
      click('nav [data-block][aria-label^="Team wiki"]'),
      click("main [aria-label^='Edit']"),
      click("[role=dialog] label:has(input[aria-label='First letter'])"),
      expectVisible("[role=dialog] :text-is('Colour')"),
      click("[role=dialog] button:has-text('Save')"),
      expectGone('nav [data-block].plate[aria-label^="Team wiki"]'),
      click("main [aria-label^='Edit']"),
      click("[role=dialog] label:has(input[aria-label='Notion logo'])"),
      expectGone("[role=dialog] :text-is('Colour')"),
      click("[role=dialog] button:has-text('Save')"),
      expectVisible('nav [data-block].plate[aria-label^="Team wiki"]'),
    ],
  },
  {
    name: "add a custom block from the link of its repository",
    query: "at=home",
    steps: [
      click(PLUS),
      tab("Custom"),
      expectGone("[role=dialog] :text-is('Everyone')"),
      click("button:has-text('Add from a repository')"),
      type("deal room"),
      press("Enter"),
      expectText("Use a link such as"),
      press("Meta+a"),
      type("https://github.com/acme/deal-room"),
      press("Enter"),
      expectFocus('[data-pick="new-repository-0"][aria-checked=true]'),
      add("1 block"),
      click('nav [data-block][aria-label^="Deal room"]'),
      expectVisible("main"),
    ],
  },
  {
    name: "CRM stays below Inbox and offers no move or removal actions",
    query: "at=home&scenario=one",
    steps: [
      expectRail(["crm"]),
      rightClick('[data-block="crm"]'),
      expectVisible('[role=menuitem]:has-text("Settings")'),
      expectGone('[role=menuitem]:has-text("Remove")'),
      expectGone('[role=menuitem]:has-text("Move")'),
      press("Escape"),
      click('[data-block="crm"]'),
      expectVisible('nav[aria-label="CRM pages"]'),
    ],
  },
  {
    name: "take a block off the rail, undo it, take it off again and bring it back with the plus",
    query: "at=home&role=viewer",
    steps: [
      rightClick('[data-block="leads"]'),
      click("[role=menuitem]:has-text('Remove from my rail')"),
      expectGone('nav [data-block="leads"]'),
      click("button:has-text('Undo')"),
      expectVisible('nav [data-block="leads"]'),
      rightClick('[data-block="leads"]'),
      async (page) => {
        if ((await page.locator("[role=menuitem]:has-text('workspace')").count()) > 0)
          throw new Error("A Viewer can remove a block from the workspace");
      },
      click("[role=menuitem]:has-text('Remove from my rail')"),
      expectGone('nav [data-block="leads"]'),
      // Search still opens it, and that does not put it back.
      press("Meta+k"),
      type("All leads"),
      click("[role=dialog] [cmdk-item]:has-text('All leads')"),
      expectUrl("b/leads/leads"),
      expectGone('nav [data-block="leads"]'),
      click(PLUS),
      click('[data-pick="leads"]'),
      add("1 block"),
      expectVisible('nav [data-block="leads"]'),
      async (page) => {
        const last = (await railOrder(page)).at(-1);
        if (last !== "leads") throw new Error(`The last tile is ${String(last)}`);
      },
    ],
  },
  {
    name: "add an app just for me, share it, and it cannot become personal again",
    query: "at=home",
    steps: [
      click(PLUS),
      tab("External"),
      click(JUST_ME),
      click('[data-pick="slack"]'),
      add("1 app"),
      click('[data-block="my-slack"]'),
      expectVisible("main :text-is('Personal')"),
      click("main button:has-text('Share with everyone')"),
      click("[role=alertdialog] button:has-text('Share')"),
      expectGone("main :text-is('Personal')"),
      rightClick('[data-block$="slack"]'),
      expectVisible("[role=menuitem]:has-text('Remove from workspace')"),
      expectGone("[role=menuitem]:has-text('Share')"),
    ],
  },
  {
    name: "someone's own Gmail stays when everyone gets Gmail, and there is nothing left to share",
    query: "at=home&rail=own",
    steps: [
      click(PLUS),
      tab("External"),
      click('[data-pick="gmail"]'),
      expectText("Add another Gmail"),
      press("Enter"),
      add("1 app"),
      expectVisible('nav [data-block][aria-label^="Gmail 2"]'),
      expectVisible('nav [data-block="my-gmail"]'),
      click('nav [data-block="my-gmail"]'),
      expectVisible("main :text-is('Personal')"),
      expectGone("main button:has-text('Share')"),
    ],
  },
  {
    name: "resetting the rail brings back what was taken off, ends folders and keeps own blocks last",
    query: "at=home&rail=both",
    steps: [
      expectGone('nav [data-block="content"]'),
      drag("booking", "outreach", "middle"),
      rightClick('nav [data-block="leads"]'),
      click("[role=menuitem]:has-text('Reset')"),
      expectText("Blocks you took off come back"),
      click("[role=alertdialog] button:has-text('Reset')"),
      expectVisible('nav [data-block="content"]'),
      async (page) => {
        const order = await railOrder(page);
        if (order.at(-1) !== "my-gmail") throw new Error(`The rail ends with ${order.join(", ")}`);
        if ((await folderOf(page, "booking")) !== null) throw new Error("The folder stayed");
      },
    ],
  },
  {
    name: "each tab is confirmed for itself: leaving one with ticks asks, and Cancel stays",
    query: "at=home",
    steps: [
      click(PLUS),
      expectCentred,
      // Native blocks that are here have a check and do nothing. One is missing.
      expectVisible('div[data-here]:has-text("CRM")'),
      expectVisible("[role=dialog] button:text-is('Add blocks'):disabled"),
      expectGone("[role=dialog] :text-is('Everyone')"),
      expectGone('[data-pick="partner-desk"]'),
      click('[data-pick="advertising"]'),
      tab("External"),
      expectText("Add 1 block?"),
      click("[role=alertdialog] button:has-text('Cancel')"),
      expectGone("[role=alertdialog]"),
      expectVisible('[data-pick="advertising"][aria-checked=true]'),
      expectGone('nav [data-block="advertising"]'),
      // Escape answers the question and not the window under it.
      tab("External"),
      expectVisible("[role=alertdialog]"),
      press("Escape"),
      expectGone("[role=alertdialog]"),
      expectVisible('[data-pick="advertising"][aria-checked=true]'),
      tab("Custom"),
      click("[role=alertdialog] button:has-text('Add 1 block')"),
      expectVisible('nav [data-block="advertising"]'),
      expectText("From the community"),
      // Nothing is ticked any more, so nothing is asked.
      tab("External"),
      expectVisible('[data-pick="attio"][aria-checked=false]'),
      expectVisible("[role=dialog] :text-is('Everyone')"),
      tab("Custom"),
      click("[role=dialog] input"),
      type("quote"),
      expectVisible('[data-pick="quote-builder"]'),
      expectGone('[data-pick="partner-desk"]'),
      click('[data-pick="quote-builder"]'),
      click("[role=dialog] input"),
      press("Meta+a"),
      type("partner"),
      click('[data-pick="partner-desk"]'),
      add("2 blocks"),
      expectGone("[role=dialog]"),
      expectVisible('nav [data-block="quote-builder"]'),
      expectVisible('nav [data-block="partner-desk"]'),
    ],
  },
  {
    name: "several apps are added at once, and closing the window adds none",
    query: "at=home",
    steps: [
      click(PLUS),
      tab("External"),
      click('[data-pick="apollo"]'),
      click('[data-pick="attio"]'),
      press("Escape"),
      expectGone("[role=dialog]"),
      expectGone('nav [data-block="apollo"]'),
      click(PLUS),
      tab("External"),
      expectVisible('[data-pick="apollo"][aria-checked=false]'),
      click('[data-pick="apollo"]'),
      click('[data-pick="attio"]'),
      click('[data-pick="notion"]'),
      press("Enter"),
      // The next one waits for its name as well, though neither is added yet.
      click('[data-pick="notion"]'),
      async (page) => {
        const name = await page.getByLabel("Name", { exact: true }).inputValue();
        if (name !== "Notion 3") throw new Error(`The name is filled in as "${name}"`);
      },
      click(BACK),
      click(JUST_ME),
      add("3 apps"),
      expectVisible('nav [data-block="my-apollo"]'),
      expectVisible('nav [data-block="my-attio"]'),
      expectVisible('nav [data-block][aria-label^="Notion 2"]'),
    ],
  },
  {
    name: "what is off the rail stands above the tabs and counts once",
    query: "at=home&rail=off",
    steps: [
      click(PLUS),
      tab("Snowblocks"),
      click('section[aria-label="Off your rail"] button:has-text("Content")'),
      expectVisible('[role=dialog] [data-scroll] [data-pick="content"][aria-checked=true]'),
      add("1 block"),
      expectVisible('nav [data-block="content"]'),
    ],
  },
  {
    name: "the arrow keys walk the offers and Enter ticks one",
    query: "at=home",
    steps: [
      click(PLUS),
      tab("External"),
      click("[role=dialog] input"),
      press("ArrowDown"),
      press("ArrowDown"),
      press("ArrowRight"),
      async (page) => {
        const id = await page.evaluate(
          () => document.activeElement?.getAttribute("data-pick") ?? "nothing",
        );
        if (id === "nothing") throw new Error("The arrow keys reached no offer");
        await page.keyboard.press("Enter");
        await page
          .locator(`[data-pick="${id}"][aria-checked=true]`)
          .first()
          .waitFor({ timeout: 4000 });
      },
    ],
  },
  {
    name: "remove a block from the workspace and add it back from Settings",
    query: "at=home",
    steps: [
      async (page) => page.goto(`http://127.0.0.1:${port}/prototype?set=workspace/blocks&bare=1`),
      click("[role=dialog] button[aria-label='Remove Outreach']"),
      click("[role=alertdialog] button:has-text('Remove')"),
      expectGone("[role=dialog] button[aria-label='Remove Outreach']"),
      expectGone('nav [data-block="outreach"]'),
      click("[role=dialog] button:has-text('Add a block')"),
      // One window at a time: Settings steps aside and is there again afterwards.
      expectGone('nav[aria-label="Settings scope"]'),
      click('[data-pick="outreach"]'),
      add("1 block"),
      expectVisible('nav [data-block="outreach"]'),
      expectVisible("[role=dialog] button[aria-label='Remove Outreach']"),
      press("Escape"),
      expectGone("[role=dialog]"),
    ],
  },
  {
    name: "what an agent can do with an app opens from the keyboard",
    query: "at=home&role=editor",
    steps: [
      click('nav [aria-label="Add to your rail"]'),
      press("Shift+Tab"),
      press("Enter"),
      expectText("the app’s official MCP server"),
    ],
  },
  {
    name: "an Editor uses an external block and has no way to change it",
    query: "at=b/linear&role=editor",
    steps: [
      expectVisible("main button:has-text('Open')"),
      async (page) => {
        for (const gone of ["main [aria-label^='Edit']", "main [aria-label^='Remove']"])
          if ((await page.locator(gone).count()) > 0) throw new Error(`An Editor sees ${gone}`);
      },
    ],
  },
  {
    name: "an Editor adds an app of their own and is offered nothing for everyone",
    query: "at=home&role=editor&rail=off",
    steps: [
      click('nav [aria-label="Add to your rail"]'),
      expectVisible('[data-pick="content"]'),
      async (page) => {
        for (const id of ["advertising", "partner-desk"])
          if ((await page.locator(`[data-pick="${id}"]`).count()) > 0)
            throw new Error(`An Editor is offered ${id}`);
        if ((await page.getByText("Everyone", { exact: true }).count()) > 0)
          throw new Error("An Editor is asked who an app is for");
      },
      click('[data-pick="n8n"]'),
      type("tidewater"),
      press("Enter"),
      add("1 app"),
      click('[data-block="my-n8n"]'),
      expectText("https://tidewater.app.n8n.cloud"),
      expectVisible("main :text-is('Personal')"),
      expectGone("main button:has-text('Share')"),
      click("main [aria-label^='Remove']"),
      click("[role=alertdialog] button:has-text('Remove')"),
      expectGone('[data-block="my-n8n"]'),
    ],
  },
  {
    name: "an outcome nobody knows stays on screen until it is checked",
    query: "at=home&notice=unknown",
    steps: [expectVisible("[role=alert], [role=status]")],
  },
  {
    name: "switch CRM pages, each with its icon",
    query: "at=b/crm/companies",
    steps: [
      click("button:has-text('Contacts')"),
      expectUrl("at=b/crm/contacts"),
      async (page: Page) => {
        const active = page
          .locator('nav[aria-label="CRM pages"] button[aria-current="page"]')
          .filter({ hasText: "Contacts" });
        if (!(await active.isVisible()) || (await active.locator("svg").count()) !== 1)
          throw new Error("Missing active page or its icon");
      },
    ],
  },
  {
    name: "a block may file pages under a plain heading",
    query: "at=b/leads/leads",
    steps: [
      expectVisible('nav[aria-label="Leads pages"] :text("Sources")'),
      click("button:has-text('Research')"),
      expectUrl("at=b/leads/research"),
    ],
  },
  {
    name: "a name opens the page, and Escape leads back to the list as it was",
    query: "at=b/crm/companies",
    steps: [
      click('[aria-label="Select Lumen & Rye"]'),
      async (page) => {
        await page.locator(ROWS).evaluate((each) => each.scrollTo({ top: 600 }));
        await page.waitForTimeout(200);
      },
      click('main button:text-is("Paysail")'),
      expectUrl("at=b/crm/companies/company:"),
      expectText("of 60 in All companies"),
      click('main button[aria-label="Next"]'),
      click('main button[aria-label="Next"]'),
      press("Escape"),
      expectGone('main :text("in All companies")'),
      expectText("1 selected"),
      async (page) => {
        const top = await page.locator(ROWS).evaluate((each) => each.scrollTop);
        if (Math.abs(top - 600) > 1) throw new Error(`The list came back at ${String(top)}`);
      },
      async (page) => {
        if ((await page.locator(SIDE).count()) > 0) throw new Error("The side view opened");
      },
    ],
  },
  {
    name: "the icon of a row opens the side view, another row's changes it, and its own closes it",
    query: "at=b/crm/companies",
    steps: [
      beside("Halden Robotics"),
      expectVisible(`${SIDE} h1:text-is("Halden Robotics"), ${SIDE} :text-is("Halden Robotics")`),
      expectUrl("at=b/crm/companies&"),
      beside("Brakel Distributie"),
      expectVisible(`${SIDE} :text-is("Brakel Distributie")`),
      press("ArrowDown"),
      expectVisible(`${SIDE} :text-is("Hollin Bridge Vets")`),
      press("j"),
      expectVisible(`${SIDE} :text-is("Meridian Cleaning")`),
      press("k"),
      expectVisible(`${SIDE} :text-is("Hollin Bridge Vets")`),
      click('[aria-label="Close the side view"]'),
      expectGone(SIDE),
      press("Space"),
      expectVisible(`${SIDE} :text-is("Hollin Bridge Vets")`),
      press("Space"),
      expectGone(SIDE),
      press("Enter"),
      expectUrl("at=b/crm/companies/company:"),
    ],
  },
  {
    name: "a link in the side view opens a page, and Back finds the side view open",
    query: "at=b/crm/contacts&peek=person:ines&crmTab=details",
    steps: [
      click(`${SIDE} button:has(:text-is("Halden Robotics"))`),
      expectUrl("at=b/crm/companies/company:halden"),
      expectGone(SIDE),
      click('[aria-label="Back"]'),
      expectUrl("at=b/crm/contacts"),
      expectVisible(`${SIDE} :text-is("Ines Castell")`),
      click(`${SIDE} [aria-label="Open the full page"]`),
      expectUrl("at=b/crm/contacts/person:ines"),
      press("Escape"),
      expectVisible(`${SIDE} :text-is("Ines Castell")`),
      press("Escape"),
      expectGone(SIDE),
    ],
  },
  {
    name: "the edge of the side view is dragged, its width stays, and a double click ends it",
    query: "at=b/crm/deals&peek=deal:halden-pilot",
    steps: [
      async (page) => {
        const wide = async () => Math.round((await page.locator(SIDE).boundingBox())?.width ?? 0);
        const edge = page.locator('[aria-label="Resize the side view"]');
        const from = await wide();
        const box = await edge.boundingBox();
        if (!box) throw new Error("No edge to drag");
        const [x, y] = [box.x + box.width / 2, box.y + 200];
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 40, y, { steps: 5 });
        await page.mouse.up();
        const dragged = await wide();
        await page.reload({ waitUntil: "networkidle" });
        const later = await wide();
        await edge.focus();
        await page.keyboard.press("ArrowLeft");
        await page.waitForTimeout(100);
        const wider = await wide();
        await edge.dblclick();
        await page.waitForTimeout(100);
        const again = await wide();
        if (from - dragged !== 40 || later !== dragged || wider !== later + 10 || again !== from)
          throw new Error(`Widths were ${[from, dragged, later, wider, again].join(", ")}`);
      },
    ],
  },
  {
    name: "a card opens beside the board from its icon, and the page from the rest of it",
    query: "at=b/crm/deals",
    steps: [
      (page) => page.locator('[data-card]:has-text("Stonecroft Homes")').hover(),
      click('[aria-label^="Open Stonecroft Homes"][aria-label$="beside"]'),
      expectVisible(`${SIDE} :text("Stonecroft Homes")`),
      press("ArrowDown"),
      expectVisible(`${SIDE} :text("Ashgrove Wholesale")`),
      click('[data-card]:has-text("Meridian Cleaning")'),
      expectUrl("at=b/crm/deals/deal:"),
      press("Escape"),
      expectVisible(`${SIDE} :text("Ashgrove Wholesale")`),
    ],
  },
  {
    name: "no tab of a deal is out of reach in the side view",
    query: "at=b/crm/deals&peek=deal:halden-pilot",
    steps: [
      click(`${SIDE} [aria-label$="more tabs"]`),
      click('[role=menuitem]:has-text("Files")'),
      expectVisible(`${SIDE} [role=tab][aria-selected=true]:has-text("Files")`),
      expectUrl("crmTab=files"),
    ],
  },
  {
    name: "a deal that was added opens beside the list",
    query: "at=b/crm/deals",
    steps: [
      press("n"),
      expectVisible("[role=dialog]"),
      click('[role=dialog] button:has-text("Find or add")'),
      type("Paysail"),
      press("Enter"),
      click('[role=dialog] button:text-is("Add deal")'),
      expectGone("[role=dialog]"),
      expectVisible(SIDE),
      expectUrl("at=b/crm/deals&"),
    ],
  },
  {
    name: "an old address with a window in the centre opens the record beside the list",
    query: "at=b/crm/companies&peek=company:halden&pm=c&record=page",
    steps: [
      expectVisible(`${SIDE} :text-is("Halden Robotics")`),
      press("Escape"),
      expectGone(SIDE),
      async (page) => {
        if (/[?&](pm|record)=/.test(page.url())) throw new Error(`It stays at ${page.url()}`);
      },
    ],
  },
  {
    name: "a lead opens as a page or beside the list, and the keys go through the list",
    query: "at=b/leads/leads",
    steps: [
      click('main [data-record-name^="lead:"]'),
      expectUrl("at=b/leads/leads/lead:"),
      press("Escape"),
      expectVisible('main [data-record-name^="lead:"]'),
      async (page) => {
        const names = page.locator('main [data-record-name^="lead:"]');
        await names.first().focus();
        await page.keyboard.press("Space");
        await page.locator(SIDE).waitFor({ timeout: 4000 });
        await page.keyboard.press("j");
        const second = await names.nth(1).innerText();
        await page
          .locator(`${SIDE} h2:text-is("${second}")`)
          .waitFor({ state: "visible", timeout: 4000 });
      },
    ],
  },
  {
    name: "on a phone a name opens the page, and its arrow leads back to the list",
    query: "at=b/crm/companies",
    phone: true,
    steps: [
      click('main button:has-text("Halden Robotics")'),
      expectUrl("at=b/crm/companies/company:halden"),
      expectGone("[role=dialog]"),
      click('header button[aria-label="Back"], button[aria-label="Back"]'),
      expectUrl("at=b/crm/companies&"),
      expectVisible('main button:has-text("Halden Robotics")'),
    ],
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
    steps: [press("Meta+,"), expectText("Theme on this device"), expectVisible("[role=dialog]")],
  },
  {
    name: "settings open on the block you are in, and its menu leads there too",
    query: "at=b/crm/companies",
    steps: [
      press("Meta+,"),
      expectText("From mail and calendar"),
      click('nav[aria-label="Settings scope"] button[aria-current="true"]'),
      click('[role=menuitemradio]:has-text("Outreach")'),
      expectText("Stop when a meeting is booked"),
      press("Escape"),
      click('button:has-text("CRM"):has(svg.lucide-chevron-down)'),
      click('[role=menuitem]:text-is("Settings")'),
      click('[role=dialog] nav[aria-label="CRM pages"] button:has-text("Connections")'),
      expectText("Your mail and calendar"),
    ],
  },
  {
    name: "the CRM reads another account, and the page of connections says so",
    query: "at=b/crm/companies",
    steps: [
      async (page) =>
        page.goto(
          `http://127.0.0.1:${port}/prototype?at=b/crm/companies&set=blocks/crm/connections&bare=1`,
        ),
      click("#crm-account"),
      click('[role=menuitemradio]:has-text("mara.voss@mail.example")'),
      click('[role=alertdialog] button:text-is("Change account")'),
      expectVisible('#crm-account:has-text("mara.voss@mail.example")'),
      click('nav[aria-label="Settings scope"] button:has-text("Connections")'),
      click('[role=dialog] button:has-text("Google"):has-text("3 accounts")'),
      click('[role=dialog] button:has-text("mara.voss@mail.example")'),
      expectText("Reads your mail and calendar"),
    ],
  },
  {
    name: "connect Google from the CRM without leaving it",
    query: "at=b/crm/companies&crmMail=off",
    steps: [
      async (page) =>
        page.goto(
          `http://127.0.0.1:${port}/prototype?at=b/crm/companies&crmMail=off&set=blocks/crm/connections&bare=1`,
        ),
      click("#crm-account"),
      click('[role=dialog] button:has-text("mara@tidewater.example")'),
      click('button:text-is("Allow")'),
      click('button:has-text("Read my mailbox")'),
      click('[role=dialog] button:text-is("Close")'),
      expectVisible('#crm-account:has-text("mara@tidewater.example")'),
    ],
  },
  {
    name: "an automation uses the account you choose, and Google asks for what is missing",
    query: "at=b/automations",
    steps: [
      click('button:has-text("New automation")'),
      click('button:has-text("Add a tool")'),
      click('[role=menuitem]:has-text("Google Drive")'),
      click('[aria-label^="Account for Google Drive"]'),
      click('[role=menuitemradio]:has-text("mara@tidewater.example")'),
      expectText("See your files in Google Drive"),
      click('button:text-is("Allow")'),
      expectVisible('[aria-label="Account for Google Drive: mara@tidewater.example"]'),
    ],
  },
  {
    name: "drag a block above another, then onto one to make a folder",
    query: "at=b/crm/companies",
    steps: [
      drag("booking", "leads", "top"),
      async (page) => {
        const order = await railOrder(page);
        if (order.indexOf("booking") !== order.indexOf("leads") - 1)
          throw new Error(`Booking did not land above Leads: ${order.join(", ")}`);
      },
      drag("content", "outreach", "middle"),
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
          page.$$eval('nav[aria-label="Workspace navigation"] [data-block]', (tiles) =>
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
        const upper = await page.locator(`[data-block="${above}"]`).boundingBox();
        if (!upper) throw new Error(`No tile for ${above}`);
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        // To the top edge of the tile above: a release here would put Booking before it.
        await page.mouse.move(box.x + box.width / 2 + 4, upper.y + 2, { steps: 6 });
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
        const gap = await token(page, "--rail-gap");
        if (!mark || !target || Math.abs(mark.y + mark.height / 2 - (target.y - gap / 2)) > 1.5)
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
      drag("content", "outreach", "middle"),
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
      expectVisible('nav[aria-label="Workspace navigation"] [aria-label$="account menu"]'),
      expectVisible('nav[aria-label="Workspace navigation"] [aria-label="Settings"]'),
      click('[data-rail="inbox"]'),
      expectUrl("at=inbox"),
      expectVisible('nav[aria-label="Workspace navigation"] [aria-label="Settings"]'),
      async (page) => {
        if ((await page.locator('nav[aria-label$=" pages"]').count()) > 0)
          throw new Error("Inbox drew a page list");
      },
      click('[data-block="crm"]'),
      expectVisible('nav[aria-label="Workspace navigation"] [aria-label="Settings"]'),
      expectVisible('nav[aria-label="Workspace navigation"] [aria-label$="account menu"]'),
      async (page) => {
        if ((await page.locator('[aria-label="Settings"]').count()) !== 1)
          throw new Error("A block's view drew the settings cog somewhere besides the rail");
      },
      click('nav[aria-label="Workspace navigation"] [aria-label$="account menu"]'),
      expectVisible('[role="menu"] >> text=Switch workspace'),
      expectGone('[role="menu"] >> text=Settings'),
      press("Escape"),
      click('[data-rail="home"]'),
      expectUrl("at=home"),
    ],
  },
  {
    name: "Home is a greeting, search and six recents, and nothing else",
    query: "at=home",
    steps: [
      expectText("Welcome back, mara"),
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
    query: "at=home&pages=later",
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
      click('[aria-label$="Switch workspace"]'),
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
    name: "a mailbox that lost its permission is connected again from the Inbox",
    query: "at=inbox/crm-google&crmMail=lost",
    steps: [
      click("button:has-text('Connect again')"),
      click("[role=dialog] button:has-text('Allow')"),
      expectGone("text=Connect Google again"),
    ],
  },
  {
    name: "a lead becomes a contact, and undo makes it a lead again",
    query: "at=b/leads/leads",
    steps: [
      click('[aria-label="Add Signe Toft to the CRM"]'),
      click("[role=dialog] button:has-text('Add contact')"),
      expectVisible('[aria-label="Open Signe Toft in the CRM"]'),
      click("[data-sonner-toast] button:has-text('Undo')"),
      expectGone('[aria-label="Open Signe Toft in the CRM"]'),
    ],
  },
  {
    name: "two leads go into the CRM together, and one undo takes both back",
    query: "at=b/leads/leads",
    steps: [
      (page) => page.getByRole("checkbox", { name: "Select Signe Toft" }).click({ timeout: 4000 }),
      (page) =>
        page
          .getByRole("row")
          .filter({ has: page.locator('[aria-label$="to the CRM"]') })
          .filter({ hasNotText: "Signe Toft" })
          .getByRole("checkbox")
          .first()
          .click({ timeout: 4000 }),
      click('[aria-label="Selected leads"] button:has-text("Add to CRM")'),
      click('[role=dialog] button:text-is("Add 2 contacts")'),
      expectVisible('[aria-label="Open Signe Toft in the CRM"]'),
      click("[data-sonner-toast] button:has-text('Undo')"),
      expectGone('[aria-label="Open Signe Toft in the CRM"]'),
    ],
  },
  {
    name: "a deal is lost, opened again and won, and its project starts",
    query: "at=b/crm/deals",
    steps: [
      click('[data-card]:has-text("Stonecroft Homes")'),
      click('main button:text-is("Lost"):visible'),
      click('[role=dialog] label:has-text("Timing")'),
      click('[role=dialog] button:text-is("Move to Lost")'),
      click('main button:text-is("Reopen"):visible'),
      click('main button:text-is("Won"):visible'),
      click('button:text-is("Start a project")'),
      click('[data-block="projects"]'),
      expectVisible('main :text("Stonecroft Homes")'),
    ],
  },
  {
    name: "a Viewer reads the CRM and is offered no change",
    query: "at=b/crm/companies&role=viewer",
    steps: [
      expectVisible('button:text-is("Halden Robotics")'),
      expectGone('button:has-text("New company")'),
      // Everything in this menu brings records in or takes them out.
      expectGone('[aria-label="More for Companies"]'),
      press("n"),
      expectGone("[role=dialog]"),
      click('button:text-is("Halden Robotics")'),
      expectText("Last conversation"),
      expectGone('button:text-is("Note")'),
    ],
  },
  {
    name: "what your agent changed in many records is undone at once",
    query: "at=b/crm/companies",
    steps: [
      (page) =>
        page.evaluate(() => {
          window.postMessage({ moment: "Your agent changes many companies" }, location.origin);
        }),
      (page) => page.locator('button:text-is("Undo all")').click({ timeout: 15_000 }),
      expectGone('button:text-is("Undo all")'),
    ],
  },
  {
    name: "a file goes into a list, and one undo takes it out",
    query: "at=b/crm/list-event-march",
    steps: [
      click('[aria-label="More for this list"]'),
      click('[role=menuitem]:has-text("Import a file")'),
      (page) =>
        page.locator("[role=dialog] input[type=file]").setInputFiles({
          name: "guests.csv",
          mimeType: "text/csv",
          buffer: Buffer.from("Name,Email\nOda Lindqvist,oda@brennholt.example\n"),
        }),
      click('[role=dialog] button:text-is("Continue")'),
      click('[role=dialog] button:text-is("Import 1 contact")'),
      click('[role=dialog] button:text-is("Show it")'),
      expectVisible('main :text-is("Oda Lindqvist")'),
      press("Meta+z"),
      expectGone('main :text-is("Oda Lindqvist")'),
    ],
  },
  {
    name: "a contact gets a second address, which becomes the main one and is found in search",
    query: "at=b/crm/contacts/person:callum",
    steps: [
      click('[aria-label="More about email"]'),
      click('button:text-is("Add another email address")'),
      type("callum@reid.example"),
      press("Enter"),
      click('[aria-label="More about callum@reid.example"]'),
      click('[role=menuitem]:has-text("Make it the main one")'),
      expectVisible('[aria-label="Change email"]:has-text("callum@reid.example")'),
      expectVisible('[aria-label^="More about callum@lumen"]'),
      press("Meta+k"),
      type("callum@reid"),
      expectVisible('[role=dialog] [cmdk-item]:has-text("Callum Reid")'),
    ],
  },
  {
    name: "a contact of two companies stands at both, with the job title of each",
    query: "at=b/crm/companies/company:northgate&crmTab=contacts",
    steps: [
      expectVisible('main li:has-text("Rhona Blake"):has-text("Adviser to the board")'),
      click('main li button:has-text("Rhona Blake")'),
      click('[aria-label="More about Northgate Freight"]:visible'),
      click('[role=menuitem]:has-text("Make it the main one")'),
      expectVisible('[aria-label="Change job title"]:has-text("Adviser to the board"):visible'),
      expectVisible('[aria-label="More about Wainwright Partners"]:visible'),
    ],
  },
  {
    name: "a deal in pounds is added up in euros at the rate in the settings",
    query: "at=b/crm/deals",
    steps: [
      expectVisible('[data-card]:has-text("Stonecroft Homes"):has-text("£6,600")'),
      expectText("€42.8k"),
      click('nav [aria-label="Settings"], [aria-label="Settings"]'),
      click('[role=dialog] :text-is("CRM")'),
      (page) => page.locator("#crm-rate-GBP").fill("2", { timeout: 4000 }),
      press("Enter"),
      expectText("Typed by hand"),
      press("Escape"),
      expectText("€48.4k"),
    ],
  },
  {
    name: "a won deal asks its owner to renew it a month before it ends",
    query: "at=b/crm/deals/deal:kestrel-team",
    steps: [
      click('main button:text-is("Won"):visible'),
      expectText("Renew: Kestrel Payments, team plan"),
      expectText("16 Nov 2027"),
    ],
  },
  {
    name: "a merge is undone from the history",
    query: "at=b/crm/contacts",
    steps: [
      click('[aria-label^="More for"]:visible'),
      click('[role=menuitem]:has-text("Duplicates")'),
      click('[role=dialog] button:text-is("Merge")'),
      click('[role=dialog] button[type=submit]:text-is("Merge")'),
      press("Escape"),
      click('main button:text-is("Lotte Vermeer")'),
      expectVisible('[aria-label^="More about l.vermeer@"], [aria-label^="More about lotte@"]'),
      click('button:text-is("Activity"):visible'),
      (page) => page.getByText("merged Lotte Vermeer into").first().hover({ timeout: 4000 }),
      click('li:has-text("merged Lotte Vermeer into") button:text-is("Undo")'),
      expectText("is a record of its own again"),
      expectGone('li:has-text("merged Lotte Vermeer into") button:text-is("Undo")'),
      expectVisible('[aria-label="Change email"]:visible'),
      expectGone('[aria-label^="More about l.vermeer@"], [aria-label^="More about lotte@"]'),
    ],
  },
  {
    name: "a merge stays once somebody changed the record",
    query: "at=b/crm/contacts",
    steps: [
      click('[aria-label^="More for"]:visible'),
      click('[role=menuitem]:has-text("Duplicates")'),
      click('[role=dialog] button:text-is("Merge")'),
      click('[role=dialog] button[type=submit]:text-is("Merge")'),
      press("Escape"),
      click('main button:text-is("Lotte Vermeer")'),
      click('[aria-label="Change job title"]:visible'),
      press("ControlOrMeta+a"),
      type("Managing director"),
      press("Enter"),
      click('button:text-is("Activity"):visible'),
      expectVisible('li:has-text("changed the job title") button:text-is("Undo")'),
      expectVisible('li:has-text("merged Lotte Vermeer into")'),
      expectGone('li:has-text("merged Lotte Vermeer into") button:text-is("Undo")'),
    ],
  },
  {
    name: "a deleted note waits in the trash and comes back",
    query: "at=b/crm/companies",
    steps: [
      click('[aria-label^="More for"]:visible'),
      click('[role=menuitem]:has-text("Trash")'),
      click(
        '[role=dialog] li:has-text("Questions for the spring event") button:text-is("Restore")',
      ),
      expectGone('[role=dialog] li:has-text("Questions for the spring event")'),
      press("Escape"),
      click('nav button:has-text("Notes")'),
      expectVisible('main :text("Questions for the spring event")'),
    ],
  },
  {
    name: "the same name in a file is a new contact unless somebody says otherwise",
    query: "at=b/crm/contacts",
    steps: [
      click('[aria-label^="More for"]:visible'),
      click('[role=menuitem]:has-text("Import a file")'),
      (page) =>
        page.locator("[role=dialog] input[type=file]").setInputFiles({
          name: "people.csv",
          mimeType: "text/csv",
          buffer: Buffer.from(
            "Name,Email,Phone\nInes Castell,ines@castell.example,+34 91 555 0100\nRuben de Wit,ruben@halden-robotics.example,+31 20 555 0199\n",
          ),
        }),
      click('[role=dialog] button:text-is("Continue")'),
      expectVisible('[role=dialog] section:has-text("Might be the same") li:has-text("Ines")'),
      expectGone('[role=dialog] section:has-text("Might be the same") li:has-text("Ruben")'),
      expectVisible('[role=dialog] button:text-is("Import 1 contact")'),
      click('[aria-label="What Ines Castell is"]'),
      click('[role=option]:has-text("The same one")'),
      expectVisible('[role=tab][aria-selected]:has-text("0"):has-text("New")'),
    ],
  },
  {
    name: "a held key opens a record in a new tab",
    query: "at=b/crm/companies",
    steps: [
      (page) =>
        page
          .locator('button:text-is("Northgate Freight")')
          .first()
          .click({ modifiers: ["ControlOrMeta"] }),
      expectUrl("at=b/crm/companies/company:"),
    ],
  },
  {
    name: "a record opens in a new tab from the menu of a row and of a card",
    query: "at=b/crm/companies",
    steps: [
      (page) =>
        page
          .locator('button:text-is("Northgate Freight")')
          .first()
          .click({ button: "right", timeout: 4000 }),
      click('[role=menuitem]:text-is("Open in new tab")'),
      expectUrl("at=b/crm/companies/company:"),
      click('nav button:has-text("Deals")'),
      (page) =>
        page.locator('[data-card]:has-text("Stonecroft Homes")').click({
          button: "right",
          timeout: 4000,
        }),
      click('[role=menuitem]:text-is("Open in new tab")'),
      expectUrl("at=b/crm/deals/deal:"),
    ],
  },
  {
    name: "a date is filtered in two presses of the keys, its parts change one by one, and it goes",
    query: OPEN_DEALS,
    steps: [
      press("/"),
      type("expected close"),
      press("Enter"),
      press("ArrowRight"),
      press("Enter"),
      expectFilter("Expected close is next month"),
      expectFocus('[aria-label="Value: next month"]'),
      press("ArrowLeft"),
      press("Enter"),
      click('[role=menuitemcheckbox]:text-is("is in the next")'),
      type("45"),
      press("Enter"),
      expectFilter("Expected close is in the next 45 days"),
      press("Enter"),
      press("Escape"),
      expectFocus('[aria-label="Value: 45 days"]'),
      press("Backspace"),
      expectGone('[role=group][aria-label^="Expected close"]'),
      expectFocus('[aria-label="Value: Won or Lost"]'),
    ],
  },
  {
    name: "Esc in a filter goes back to the part that was opened",
    query: OPEN_DEALS,
    steps: [
      press("/"),
      type("expected close"),
      press("Enter"),
      type("next q"),
      press("Enter"),
      ...["Value: next quarter", "Condition: is", "Field: Expected close"].flatMap(
        (part, index) => [
          ...(index > 0 ? [press("ArrowLeft")] : []),
          press("Enter"),
          expectVisible("[data-slot$=-content][data-open]"),
          press("Escape"),
          expectGone("[data-slot$=-content]"),
          expectFocus(`[aria-label="${part}"]`),
        ],
      ),
    ],
  },
  {
    name: "a filter that nobody finished goes away, and the view was never changed",
    query: OPEN_DEALS,
    steps: [
      press("/"),
      type("owner"),
      press("Enter"),
      expectFilter("Owner is …"),
      expectGone('button:text-is("Discard")'),
      // Another part of it is not elsewhere.
      click('[aria-label="Condition: is"]'),
      click('[role=menuitemcheckbox]:text-is("is not")'),
      expectFilter("Owner is not …"),
      expectVisible('[role=option]:has-text("Mara Voss")'),
      press("Escape"),
      expectGone('[role=group][aria-label^="Owner"]'),
      expectFocus('[aria-label="Filter"]'),
      expectGone('button:text-is("Discard")'),
      // One that lost its value goes too, with a press outside.
      press("/"),
      type("owner"),
      press("Enter"),
      click('[role=option]:has-text("Mara Voss")'),
      expectFilter("Owner is Mara"),
      click('[role=option]:has-text("Mara Voss")'),
      expectFilter("Owner is …"),
      async (page) => page.mouse.click(700, 800),
      expectGone('[role=group][aria-label^="Owner"]'),
      expectFocus('[aria-label="Value: Won or Lost"]'),
      // And one of a few in one chip.
      click('[aria-label="Condition: is not"]'),
      click('[role=menuitem]:has-text("Or something else")'),
      type("owner"),
      press("Enter"),
      expectFilter("Owner is …"),
      press("Escape"),
      expectGone('[role=group][aria-label^="Owner"]'),
      press("Escape"),
      expectFilter("Stage is not Won or Lost"),
      expectGone('button:text-is("Discard")'),
    ],
  },
  {
    name: "a filter keeps its question until another one has a value",
    query: OPEN_DEALS,
    steps: [
      press("/"),
      type("expected close"),
      press("Enter"),
      type("next q"),
      press("Enter"),
      press("ArrowLeft"),
      press("Enter"),
      click('[role=menuitemcheckbox]:text-is("is in the next")'),
      expectFilter("Expected close is in the next …"),
      press("Escape"),
      expectFilter("Expected close is next quarter"),
      expectFocus('[aria-label="Condition: is"]'),
      // The same for another field with a press outside, and for a filter that is saved.
      click('[aria-label="Field: Expected close"]'),
      type("owner"),
      press("Enter"),
      expectFilter("Owner is …"),
      async (page) => page.mouse.click(700, 800),
      expectFilter("Expected close is next quarter"),
      expectFocus('[aria-label="Field: Expected close"]'),
      press("Backspace"),
      click('[aria-label="Field: Stage"]'),
      type("owner"),
      press("Enter"),
      expectFilter("Owner is …"),
      expectGone('button:text-is("Discard")'),
      press("Escape"),
      expectFilter("Stage is not Won or Lost"),
      expectFocus('[aria-label="Field: Stage"]'),
      expectGone('button:text-is("Discard")'),
    ],
  },
  {
    name: "a date is typed as somebody says it",
    query: OPEN_DEALS,
    steps: ASKED.flatMap(([typed, said]) => [
      press("/"),
      type("expected close"),
      press("Enter"),
      type(typed),
      press("Enter"),
      expectFilter(`Expected close ${said}`),
      press("Backspace"),
    ]),
  },
  {
    name: "a filter takes several values and what is empty",
    query: OPEN_DEALS,
    steps: [
      click('[aria-label="Filter"]'),
      click('[role=option]:has-text("Owner")'),
      click('[role=option]:has-text("Mara Voss")'),
      click('[role=option]:text-is("Empty")'),
      expectFilter("Owner is Mara or empty"),
      click('[role=option]:has-text("Mara Voss")'),
      expectFilter("Owner is empty"),
    ],
  },
  {
    name: "one filter becomes one of two, and one again",
    query: OPEN_DEALS,
    steps: [
      click('[aria-label="Condition: is not"]'),
      click('[role=menuitem]:has-text("Or something else")'),
      type("value"),
      press("Enter"),
      type("10k"),
      press("Enter"),
      expectVisible('button:has-text("Stage is not Won or Lost or Value is more than €10,000")'),
      press("Backspace"),
      press("Escape"),
      expectFilter("Stage is not Won or Lost"),
    ],
  },
  {
    name: "the head of a column starts a filter at its value",
    query: OPEN_DEALS,
    steps: [
      click('[role=columnheader]:has-text("Expected close") button'),
      click('[role=menuitem]:text-is("Filter")'),
      expectVisible('[aria-label="When, Expected close"]'),
    ],
  },
  {
    name: "on a phone every part of a filter has room for a thumb",
    query: `${OPEN_DEALS}&device=phone`,
    phone: true,
    steps: [
      click('[aria-label="Filter"]'),
      click('[role=option]:has-text("Expected close")'),
      async (page) => {
        await page.waitForTimeout(250);
        const small = await page.$$eval("[data-part], [data-joins], [cmdk-item]", (all) =>
          all.flatMap((each) => {
            const { left, right, width, height } = each.getBoundingClientRect();
            return width < 44 || height < 44 || left < 0 || right > innerWidth
              ? [`${each.textContent ?? ""} ${String(width)}×${String(height)}`]
              : [];
          }),
        );
        if (small.length > 0) throw new Error(`Too small, or outside: ${small.join(", ")}`);
      },
    ],
  },
  {
    name: "a view is copied from the menu of its tab and dragged to the front",
    query: "at=b/crm/deals",
    steps: [
      (page) => page.locator('[data-view]:has-text("Won")').click({ button: "right" }),
      click('[role=menuitem]:has-text("Duplicate")'),
      expectVisible('[data-view] [aria-current=true]:has-text("Won, copy")'),
      async (page) => {
        const from = await page.locator('[data-view]:has-text("Won, copy")').boundingBox();
        const to = await page.locator('[data-view]:has-text("Pipeline")').boundingBox();
        if (!from || !to) throw new Error("A tab is missing");
        await page.mouse.move(from.x + 10, from.y + 15);
        await page.mouse.down();
        await page.mouse.move(to.x + 2, from.y + 15, { steps: 8 });
        await page.mouse.up();
      },
      expectVisible('[data-view]:first-child:has-text("Won, copy")'),
    ],
  },
  {
    name: "a file of connections brings the address of each profile",
    query: "at=b/crm/contacts",
    steps: [
      click('[aria-label^="More for"]:visible'),
      click('[role=menuitem]:has-text("Import a file")'),
      (page) =>
        page.locator("[role=dialog] input[type=file]").setInputFiles({
          name: "Connections.csv",
          mimeType: "text/csv",
          buffer: Buffer.from(
            "First Name,Last Name,URL,Email Address,Company,Position,Connected On\nOda,Lindqvist,https://linkedin.example/in/oda,,Brennholt,Planner,04 Dec 2026\n",
          ),
        }),
      click('[role=dialog] button:text-is("Continue")'),
      click('[role=dialog] button:text-is("Import 1 contact")'),
      click('[role=dialog] button:text-is("Show it")'),
      click('button:text-is("Oda Lindqvist")'),
      expectVisible(':text("linkedin.example/in/oda"):visible'),
    ],
  },
  {
    name: "search previews the highlighted result and filters by kind",
    query: "at=b/crm/companies",
    steps: [
      press("Meta+k"),
      type("hal"),
      expectVisible('aside :text("Warehousing, Rotterdam")'),
      click('button[aria-pressed]:has-text("Lists and views")'),
      expectText("Nothing in CRM for"),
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
      expectVisible('[role=dialog] :text-is("New deal")'),
    ],
  },
  {
    name: "settings switch between You, Workspace and Snowblocks instance",
    query: "at=home&pages=later",
    steps: [
      press("Meta+,"),
      click('nav[aria-label="Settings scope"] button:has-text("Snowblocks instance")'),
      expectVisible('nav[aria-label="Snowblocks instance pages"]'),
      click('nav[aria-label="Settings scope"] button:has-text("Workspace")'),
      expectVisible('nav[aria-label="Workspace pages"]'),
    ],
  },
  {
    name: "on a phone, the drawer is the rail alone on Home and adds the pages in a block",
    query: "at=home&device=phone",
    phone: true,
    steps: [
      click('[aria-label="Open navigation"]'),
      expectVisible('[role=dialog] nav[aria-label="Workspace navigation"]'),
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
    name: "on a phone, a form takes the place of the list in the same sheet",
    query: "at=home&device=phone",
    phone: true,
    steps: [
      click('[aria-label="Open navigation"]'),
      click('[role=dialog] [data-rail="add"]'),
      expectVisible('nav[aria-label="Kinds of blocks"]'),
      expectGone('nav[aria-label="Workspace navigation"]'),
      tab("External"),
      async (page) => {
        const height = async () => (await page.locator("[role=dialog]").boundingBox())?.height;
        await page.waitForTimeout(300);
        const before = await height();
        await page.locator('[data-pick="n8n"]').click();
        await page.locator("text=Instance name").waitFor({ timeout: 4000 });
        const after = await height();
        if (before !== after)
          throw new Error(`The sheet went from ${String(before)} to ${String(after)}`);
        if ((await page.locator("[role=dialog]").count()) !== 1) throw new Error("A second sheet");
      },
      click(BACK),
      expectFocus('[data-pick="n8n"]'),
      expectVisible('[data-pick="attio"]'),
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
      drag("content", "outreach", "middle"),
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
      drag("content", "outreach", "middle"),
      async (page) => {
        await page.locator('[aria-label$="close folder"]').first().click({ button: "right" });
      },
      click('[role=menuitem]:has-text("Folder settings")'),
      click("[role=dialog] input"),
      press("Meta+a"),
      type("Pipeline"),
      click('[role=dialog] label[title="Teal"]'),
      click('[role=dialog] button:has-text("Save")'),
      expectVisible('[aria-label="Pipeline, close folder"]'),
    ],
  },
  {
    name: "step through pages and blocks with the keyboard",
    query: "at=b/crm/companies",
    steps: [
      press("Alt+ArrowDown"),
      expectUrl("at=b/crm/contacts"),
      press("Alt+ArrowUp"),
      expectUrl("at=b/crm/companies"),
      press("Meta+Alt+ArrowDown"),
      expectUrl("at=b/leads"),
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
  {
    name: "Settings and the Look tweak are one choice, and it is drawn at once",
    query: "at=home",
    steps: [
      press("Meta+,"),
      async (page) => {
        if ((await lookOf(page)) !== "default") throw new Error("It did not start in Default");
      },
      click('[role=dialog] :text-is("Compact")'),
      expectUrl("look=compact"),
      async (page) => {
        if ((await lookOf(page)) !== "compact" || (await token(page, "--rail-w")) !== 52)
          throw new Error("Compact was chosen and not drawn");
      },
      click('[role=dialog] :text-is("Default")'),
      async (page) => {
        if ((await lookOf(page)) !== "default") throw new Error("Default did not come back");
        if (page.url().includes("look=")) throw new Error("The URL kept the look");
      },
    ],
  },
  { name: "the headers line up in Default", query: "at=b/crm/companies", steps: [linesUp] },
  {
    name: "a resized page list keeps its width when the look changes",
    query: "at=b/crm/companies&look=compact",
    steps: [
      async (page) => {
        const start = await listWidth(page);
        const handle = page.locator('[aria-label="Resize the page list"]');
        await handle.focus();
        await page.keyboard.press("ArrowRight");
        await page.waitForTimeout(150);
        const wider = await listWidth(page);
        if (Math.round(wider - start) !== 10)
          throw new Error(`One step took the list from ${start} to ${wider}`);
        await handle.dblclick();
        await page.waitForTimeout(150);
        if ((await listWidth(page)) !== start) throw new Error("A double click did not reset it");
      },
    ],
  },
  {
    name: "a phone keeps Default, whatever was chosen",
    query: "at=b/crm/companies&look=compact&device=phone",
    phone: true,
    steps: [
      click('[aria-label="Open navigation"]'),
      async (page) => {
        const tile = await page.locator('[role=dialog] [data-block="crm"]').boundingBox();
        if (tile?.height !== 44) throw new Error(`The tile is ${String(tile?.height)} high`);
      },
    ],
  },
  {
    name: "the headers line up in Compact",
    query: "at=b/crm/companies&look=compact",
    steps: [linesUp],
  },
];
// Dragging measures the rail, so its journeys run in both looks.
for (const journey of JOURNEYS.filter(({ name }) => /^(drag a block|a dragged block)/.test(name)))
  JOURNEYS.push({
    ...journey,
    name: `${journey.name}, in Compact`,
    query: `${journey.query}&look=compact`,
  });
let journeys = 0;
const journeyQueue = JOURNEYS.filter(({ name }) => !only || name.includes(only)).filter(mine);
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
for (const [theme, look] of [
  ["light", "default"],
  ["dark", "default"],
  ["light", "compact"],
] as const) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  const label = `design page, ${theme}, ${look}`;
  try {
    await page.goto(`http://127.0.0.1:${port}/design?theme=${theme}&look=${look}`, {
      waitUntil: "networkidle",
    });
    await page.getByRole("heading", { name: "Rules" }).waitFor({ timeout: 4000 });
    await page.waitForTimeout(300);
    const root = await page.evaluate(() => ({
      scoped: document.documentElement.classList.contains("proto-doc"),
      dark: document.documentElement.classList.contains("dark"),
      font: getComputedStyle(document.body).fontFamily,
      look: document.documentElement.dataset.look,
      scrolled: document.querySelector("main")?.scrollTop ?? 0,
      row: [...document.querySelectorAll("td")]
        .find((cell) => cell.textContent === "Title bar")
        ?.closest("tr")?.textContent,
    }));
    if (!root.scoped) failures.push(`${label}\n    drew without the system's tokens`);
    else if (root.dark !== (theme === "dark"))
      failures.push(`${label}\n    drew in the other theme`);
    else if (!root.font.includes("IBM Plex Sans"))
      failures.push(`${label}\n    set in ${root.font}`);
    else if (root.look !== look) failures.push(`${label}\n    drew in the other look`);
    else if (!root.row?.includes("40px32px"))
      failures.push(`${label}\n    lists the title bar as ${String(root.row)}`);
    else if (root.scrolled > 0) failures.push(`${label}\n    opened ${root.scrolled}px down`);
    else if (errors.length > 0) failures.push(`${label}\n    ${errors[0]}`);
  } catch (error) {
    failures.push(`${label}\n    ${String(error).split("\n").slice(0, 3).join(" ")}`);
  }
  if (theme === "light" && look === "default") {
    await page.getByRole("button", { name: "Compact", exact: true }).click();
    await page.getByRole("button", { name: "Dark", exact: true }).click();
    if (!page.url().endsWith("/design?look=compact&theme=dark"))
      failures.push(`${label}\n    its switches left the address at ${page.url()}`);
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

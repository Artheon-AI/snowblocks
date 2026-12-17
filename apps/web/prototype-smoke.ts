// PROTOTYPE ONLY. Drives every shell through every tweak and reports anything that fails to draw.
//
//   SNOWBLOCKS_WEB_PORT=5173 bun apps/web/prototype-smoke.ts
//
// It needs the dev server running (`just prototype`). It checks that pages draw without console
// errors or a failed part; it does not judge how they look. Use prototype-shot.ts for that.
import { chromium, type Page } from "playwright";

import type { TweakDef } from "./src/prototype/tweaks";

const port = process.env.SNOWBLOCKS_WEB_PORT ?? "5173";
const PLACES = ["home", "inbox", "b/crm/companies", "b/outreach", "b/linear"];
const FAILED = ["This part of the prototype failed to draw", "Something went wrong"];

const browser = await chromium.launch();

// The tweak list is read from the running app, because its modules need a browser to load.
const probe = await browser.newPage();
await probe.goto(`http://127.0.0.1:${port}/prototype?bare=1`, { waitUntil: "networkidle" });
const { shells, tweaks } = await probe.evaluate(async () => {
  const path = "/src/prototype/tweaks.ts";
  const module = await import(/* @vite-ignore */ path);
  return {
    shells: (module.SHELLS as { id: string }[]).map((shell) => shell.id),
    tweaks: JSON.parse(JSON.stringify(module.TWEAKS)) as TweakDef[],
  };
});
await probe.close();
const tweaksFor = (shell: string) =>
  tweaks.filter(
    (tweak) =>
      (tweak.shells === undefined || (tweak.shells as string[]).includes(shell)) &&
      !((tweak.notIn ?? []) as string[]).includes(shell),
  );

const cases: string[] = [];
for (const shell of shells) {
  for (const at of PLACES) {
    cases.push(`shell=${shell}&at=${at}`);
    cases.push(`shell=${shell}&at=${at}&device=phone`);
  }
  for (const tweak of tweaksFor(shell)) {
    for (const option of tweak.options.slice(1)) {
      const at = tweak.id === "inbox" ? "inbox" : tweak.id === "external" ? "b/linear" : "home";
      cases.push(`shell=${shell}&at=${at}&${tweak.id}=${option.value}`);
      if (tweak.group !== "frame")
        cases.push(`shell=${shell}&at=${at}&${tweak.id}=${option.value}&device=phone`);
    }
  }
  for (const set of ["you/profile", "workspace/blocks", "instance/overview"]) {
    for (const layout of ["mode", "page", "dialog"])
      cases.push(`shell=${shell}&set=${set}&settings=${layout}`);
  }
  for (const overlay of ["catalogue", "invite", "new-workspace", "palette", "sign-in:glasswing"])
    cases.push(`shell=${shell}&o=${overlay}`);
  for (const ws of ["advisory", "sandbox"]) cases.push(`shell=${shell}&ws=${ws}`);
}
for (const flow of tweaks.find((tweak) => tweak.id === "setup")?.options ?? []) {
  cases.push(`o=setup&setup=${flow.value}`, `o=setup&setup=${flow.value}&device=phone`);
}

const failures: string[] = [];
let done = 0;

async function check(page: Page, query: string) {
  const errors: string[] = [];
  const onError = (error: Error) => errors.push(error.message);
  page.on("pageerror", onError);
  const phone = query.includes("device=phone");
  await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1280, height: 800 });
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

// A few journeys by hand in every shell: open a record, search, answer in the Inbox, switch
// workspace and come back.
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
const JOURNEYS: { name: string; query: string; steps: Step[] }[] = [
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
    steps: [press("Meta+,"), expectText("Profile")],
  },
];
let journeys = 0;
const journeyQueue = shells.flatMap((shell) => JOURNEYS.map((journey) => ({ shell, journey })));
await Promise.all(
  Array.from({ length: 6 }, async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    for (let next = journeyQueue.shift(); next !== undefined; next = journeyQueue.shift()) {
      const { shell, journey } = next;
      errors.length = 0;
      const label = `${shell}: ${journey.name}`;
      try {
        await page.goto(
          `http://127.0.0.1:${port}/prototype?shell=${shell}&${journey.query}&bare=1`,
          {
            waitUntil: "networkidle",
          },
        );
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
        failures.push(`${label}\n    ${String(error).split("\n")[0]}`);
      }
      journeys += 1;
    }
  }),
);
await browser.close();

console.log(`${done} states and ${journeys} journeys checked, ${failures.length} failed`);
for (const failure of failures) console.log(`  ${failure}`);
process.exit(failures.length > 0 ? 1 : 0);

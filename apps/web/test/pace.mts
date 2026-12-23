import assert from "node:assert/strict";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import type { Browser, Page } from "playwright";

import { edit } from "./block-edits.mts";
import { add, added, crm, type Block } from "./blocks.mts";
import { readAll } from "./converge.mts";
import { launch, servers, setVisible, stop, workspacePassword } from "./support.mts";
import { seedTeam, signIn } from "./team.mts";
import { startHttpsProxy } from "../../../scripts/https-proxy.ts";
import type { Postgres } from "../../../scripts/postgres.ts";

/** Enough blocks that a whole list costs something. */
const installed = 100;
/** While connected, others see a change within this time. */
const soon = 2000;
/** The longest pause of a page that nobody answers, see `retryAfter` in `live.ts`. */
const AWAY = 1500 * 1.25;

/** Milliseconds: the one in the middle, and the slowest. */
function summary(times: number[]) {
  const sorted = times.toSorted((a, b) => a - b).map(Math.round);
  return { median: sorted[sorted.length >> 1]!, slowest: sorted.at(-1)! };
}

/**
 * Note when the page of a block shows a name, on a clock that every page shares. Runs there.
 * A tile in the rail has only a picture, and its name is for a screen reader.
 */
function watch() {
  const painted: Record<string, number> = {};
  const now = () => performance.timeOrigin + performance.now();
  const note = () => {
    const names = Array.from(document.querySelectorAll<HTMLElement>("#sheet h2"), (title) =>
      title.checkVisibility() ? title.innerText : "",
    );
    for (const name of names)
      if (name && !(name in painted)) {
        painted[name] = Infinity;
        // The first moment after the frame that has it.
        requestAnimationFrame(() => setTimeout(() => (painted[name] = now())));
      }
  };
  new MutationObserver(note).observe(document, {
    ...{ subtree: true, childList: true, characterData: true },
  });
  let pressed = 0;
  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Enter") pressed = performance.timeOrigin + event.timeStamp;
    },
    true,
  );
  Object.assign(globalThis, { painted, pressed: () => pressed });
}
type Watching = { painted: Record<string, number>; pressed: () => number };
const paintedAt = async (page: Page, name: string) => {
  await page.waitForFunction(
    (name) => Number.isFinite((globalThis as unknown as Watching).painted[name]),
    name,
    { polling: 20, timeout: 15_000 },
  );
  return page.evaluate((name) => (globalThis as unknown as Watching).painted[name]!, name);
};

/**
 * How long it takes until the person who changed something sees it, knows that it is saved,
 * and until somebody else sees it. Straight from the instance, through an HTTPS proxy that
 * holds back every answer until it is whole, and with other tabs open. Then what a page
 * costs that nobody uses, and how long one takes to catch up.
 *
 * The numbers are of this computer. What must hold everywhere is asserted.
 */
export async function checkPace(database: Postgres, browser: Browser) {
  // Its address is part of how the instance is set up, so the proxy is there first.
  const routes = { localhost: "http://127.0.0.1:9" };
  const proxy = await startHttpsProxy(routes, { buffers: true });
  const secure = `https://localhost:${String(proxy.port)}`;
  const hosting = {
    SNOWBLOCKS_PUBLIC_ORIGIN: secure,
    SNOWBLOCKS_WEB_DIR: path.resolve("apps/web/dist"),
  };
  const { running, instance_id } = await seedTeam(database, "pace", undefined, hosting);
  routes.localhost = running.url;
  const alex = await (await signIn(running.url, instance_id, "alex")).enter("North");
  for (let i = 0; i < installed; i++)
    await added(await add(alex, { ...crm, name: `Block ${String(i)}` }));
  const { blocks } = await readAll(alex);
  const report: Record<string, unknown> = { check: "pace", blocks: blocks.length };
  let made = 0;

  /** A signed-in browser of one person, and every request that its pages make. */
  async function person(username: string, origin: string) {
    const context = await browser.newContext({
      ...{ ignoreHTTPSErrors: true, viewport: { width: 1200, height: 768 } },
      reducedMotion: "reduce",
    });
    await context.addInitScript(watch);
    const asked: { page: Page; path: string; bytes: number }[] = [];
    async function open() {
      const page = await context.newPage();
      page.setDefaultTimeout(10_000);
      page.on("response", (response) => {
        const { pathname } = new URL(response.url());
        if (!pathname.startsWith("/api/")) return;
        const one = { page, path: pathname.replace(/[0-9a-f-]{36}/, "ID"), bytes: 0 };
        asked.push(one);
        void response.body().then(
          (body) => (one.bytes = body.length),
          () => {},
        );
      });
      await page.goto(origin);
      return page;
    }
    const page = await open();
    const button = page.getByRole("button", { name: "Sign in", exact: true });
    await button.press("Enter");
    await page.getByLabel("Username").fill(username);
    await page.getByLabel("Password", { exact: true }).fill(workspacePassword);
    await button.press("Enter");
    await page.locator("nav [data-drag]").first().waitFor();
    return { context, page, open, asked };
  }
  type Person = Awaited<ReturnType<typeof person>>;
  /** Have a block on screen, and nothing over it. */
  async function show(page: Page, { block_id }: { block_id: string }) {
    const tile = page.locator(`nav [data-drag="${block_id}"]`);
    await tile.press("Enter");
    await page.locator(`nav [data-drag="${block_id}"][aria-current="page"]`).waitFor();
    await page.locator("#sheet h2").waitFor();
  }
  /** Change names with the form, and time what both of them see. */
  async function edits(author: Person, reader: Person, count: number) {
    const own: number[] = [];
    const confirmed: number[] = [];
    const seen: number[] = [];
    // Both are waiting for news by now.
    await delay(500);
    const from = [author, reader].map(({ asked }) => asked.length);
    const { page } = author;
    for (let i = 0; i < count; i++) {
      const name = `Name ${String(++made)}`;
      await Promise.all([page, reader.page].map((one) => show(one, blocks[i]!)));
      await page.getByRole("button", { name: "Edit", exact: true }).press("Enter");
      const field = page.getByLabel("Name", { exact: true });
      await field.fill(name);
      const answer = page.waitForResponse((r) => r.url().endsWith("/blocks/edit"));
      await field.press("Enter");
      const { startTime, responseEnd } = (await answer).request().timing();
      const pressed = await page.evaluate(() => (globalThis as unknown as Watching).pressed());
      await (await answer).finished();
      const end = (await answer).request().timing().responseEnd;
      own.push((await paintedAt(page, name)) - pressed);
      confirmed.push(startTime + Math.max(responseEnd, end) - pressed);
      seen.push((await paintedAt(reader.page, name)) - pressed);
      await page.getByRole("dialog").waitFor({ state: "hidden" });
    }
    const during = [author, reader].flatMap(({ asked }, i) => asked.slice(from[i]));
    // Only the paths, because a failure prints what it compares, and a page has no end.
    const lists = during.flatMap(({ path }) => (path.endsWith("/blocks") ? [path] : []));
    assert.deepEqual(lists, [], "An ordinary change made a page read the whole list");
    const news = during.filter(({ path, bytes }) => path.endsWith("/changes") && bytes);
    const [slowest] = seen.toSorted((a, b) => b - a);
    assert(slowest! < soon, `Someone else saw a change only after ${String(slowest)} ms`);
    return {
      ...{ own_paint: summary(own), confirmed: summary(confirmed), others_paint: summary(seen) },
      largest_news_bytes: Math.max(...news.map(({ bytes }) => bytes)),
    };
  }

  try {
    const count = 12;
    const direct = [await person("alex", running.url), await person("cam", running.url)] as const;
    const list = direct[1].asked.find(({ path }) => path.endsWith("/blocks"));
    report["list_bytes"] = list?.bytes;
    report["direct"] = await edits(...direct, count);
    const far = [await person("alex", secure), await person("cam", secure)] as const;
    report["proxy"] = await edits(...far, count);
    // The one in front, and others behind it as a browser has them.
    const others = [];
    for (const { open } of far)
      for (let i = 0; i < 6; i++) {
        const tab = await open();
        await tab.locator("nav [data-drag]").first().waitFor();
        await setVisible(tab, false);
        others.push(tab);
      }
    report["proxy_with_6_hidden_tabs_each"] = await edits(...far, count);

    // What it costs while nothing happens.
    const seconds = Number(process.env["SNOWBLOCKS_IDLE_SECONDS"] ?? 10);
    const [{ page: shown }, { page: hidden }] = [far[1], direct[1]];
    await setVisible(hidden, false);
    await delay(1000);
    const [atShown, atHidden] = [far[1].asked.length, direct[1].asked.length];
    await delay(seconds * 1000);
    const idle = far[1].asked.slice(atShown).filter(({ page }) => page === shown);
    const behind = [
      ...far[1].asked.slice(atShown).filter(({ page }) => page !== shown),
      ...direct[1].asked.slice(atHidden),
    ].map(({ path }) => path);
    assert.deepEqual(behind, [], "A page that nobody sees asks for something");
    assert(!idle.some(({ path }) => path.endsWith("/blocks")), "An idle page read the list");
    report["idle"] = {
      ...{ seconds, hidden_requests: behind.length, visible_requests: idle.length },
      visible_bytes: idle.reduce((sum, { bytes }) => sum + bytes, 0),
    };

    // Someone changes twenty blocks while they are away.
    const away = blocks.slice(20, 40);
    for (const page of [shown, hidden]) await show(page, away.at(-1)!);
    async function meanwhile() {
      let last = "";
      for (const block of away) {
        const now = (await readAll(alex)).blocks.find((b) => b.block_id === block.block_id)!;
        last = `Name ${String(++made)}`;
        await added(await edit(alex, now as Block, { name: last }));
      }
      return last;
    }
    const clock = (page: Page) => page.evaluate(() => performance.timeOrigin + performance.now());
    const caught: Record<string, number> = {};
    async function back(what: string, page: Page, last: string, come: () => Promise<unknown>) {
      const since = await clock(page);
      await come();
      caught[what] = Math.round((await paintedAt(page, last)) - since);
      assert(caught[what]! < soon, `It took ${String(caught[what])} ms to catch up: ${what}`);
    }
    await back("shown_again", hidden, await meanwhile(), () => setVisible(hidden, true));
    await far[1].context.setOffline(true);
    await delay(3000);
    const last = await meanwhile();
    await back("online_again", shown, last, () => far[1].context.setOffline(false));
    report["caught_up"] = caught;
    // The page has no word of a server that is back, so it asks now and then: at the latest
    // `AWAY` after it found nobody. From there on it is as quick as with any other change.
    await Promise.all([...servers].map(stop));
    await delay(3000);
    const again = await launch(database, running.port, undefined, undefined, hosting);
    const since = await clock(shown);
    const renamed = await meanwhile();
    const written = await clock(shown);
    const seen = await paintedAt(shown, renamed);
    caught["server_back"] = Math.round(seen - since);
    caught["server_back_writing"] = Math.round(written - since);
    const late = Math.round(seen - Math.max(since + AWAY, written));
    assert(late < soon, `It took ${String(caught["server_back"])} ms to notice the server`);
    await again.stop();
    console.log(JSON.stringify(report));
    for (const { context } of [...direct, ...far]) await context.close();
  } finally {
    await proxy.close();
  }
}

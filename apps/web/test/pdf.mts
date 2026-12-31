// A PDF is drawn on our own page, in three browsers, under the policy that the server sends and the
// one of the desktop app. No screen shows one of its own yet, so a page of the test does.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { firefox, webkit, type Browser, type Page } from "playwright";
import { build } from "vite";

import { broken, busy, locked, long, made, pdf } from "./pdf/files.mts";
import { launch } from "./support.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

const { app: desktop } = JSON.parse(readFileSync("apps/desktop/tauri.conf.json", "utf8")) as {
  app: { security: { csp: string } };
};
const web = path.resolve("apps/web");

/** The client as it is built for everybody, with the page of the test beside it. */
async function built() {
  const outDir = mkdtempSync(path.join(tmpdir(), "snowblocks-pdf-"));
  await build({
    root: web,
    configFile: path.join(web, "vite.config.ts"),
    logLevel: "warn",
    build: {
      outDir,
      emptyOutDir: true,
      rolldownOptions: { input: ["index.html", "test/pdf/index.html"].map((at) => `${web}/${at}`) },
    },
  });
  return outDir;
}

/** For someone who looks at how it came out. */
async function show(page: Page, name: string) {
  const folder = process.env.SNOWBLOCKS_PICTURES;
  if (folder) await page.screenshot({ path: path.join(folder, `${name}.png`) });
}

const none = "There is no preview for this kind of file.";
const sheet = (page: Page, number: number) =>
  page.getByRole("region").locator(`[data-page="${String(number - 1)}"]`);
const drawnPages = (page: Page) => page.locator("[data-page] canvas");

async function choose(page: Page, name: string, buffer: Buffer) {
  await page.getByLabel("File").setInputFiles({ name, mimeType: "application/pdf", buffer });
}
async function open(page: Page, name: string, buffer: Buffer) {
  await choose(page, name, buffer);
  await page.getByRole("region", { name }).waitFor();
  await sheet(page, 1).locator("canvas").waitFor();
}

/** How much of the ink of two parts of a page lies on the same place, from 0 to 1. */
const alike = (page: Page, y: number, height: number) =>
  sheet(page, 1)
    .locator("canvas")
    .evaluate(
      (canvas: HTMLCanvasElement, { from, high }) => {
        const scale = canvas.width / 440;
        const half = Math.round(220 * scale);
        const context = canvas.getContext("2d")!;
        const read = (x: number) =>
          context.getImageData(x, Math.round(from * scale), half, Math.round(high * scale)).data;
        const [text, outline] = [read(0), read(half)];
        const isInk = (data: Uint8ClampedArray, at: number) => data[at]! < 128;
        let both = 0;
        let either = 0;
        for (let at = 0; at < text.length; at += 4) {
          const [a, b] = [isInk(text, at), isInk(outline, at)];
          if (a && b) both++;
          if (a || b) either++;
        }
        return either ? both / either : 0;
      },
      { from: y, high: height },
    );
/** Where the letters of the Czech text stand in a font that is not in the file, from left. */
const places = [12, 24, 30, 35, 39, 43, 57, 66, 70, 80, 86.8, 96.8, 106.8, 115.8, 124.8, 138.8];
places.push(147.8, 157.8);
/** How many of those have ink. Which font a machine has for them, nobody knows. */
const lettersAt = (page: Page, y: number, height: number) =>
  sheet(page, 1)
    .locator("canvas")
    .evaluate(
      (canvas: HTMLCanvasElement, { places, from, high }) => {
        const scale = canvas.width / 440;
        const context = canvas.getContext("2d")!;
        return places.filter((x) => {
          // Letters are at least 4 wide, and the narrow ones have their line in the middle.
          const [left, width] = [Math.round(x * scale), Math.round(4 * scale)];
          const { data } = context.getImageData(left, from * scale, width, high * scale);
          return data.some((value, at) => at % 4 === 0 && value < 128);
        }).length;
      },
      { places, from: y, high: height },
    );
/** The colour at a place of the first page, in parts of its width and height. */
const colour = (page: Page, x: number, y: number) =>
  sheet(page, 1)
    .locator("canvas")
    .evaluate(
      (canvas: HTMLCanvasElement, [across, down]) =>
        [
          ...canvas
            .getContext("2d")!
            .getImageData(canvas.width * across!, canvas.height * down!, 1, 1).data,
        ].slice(0, 3),
      [x, y],
    );

async function checkEngine(engine: string, browser: Browser, url: string, policy?: string) {
  const where = `${engine}, ${policy ? "desktop" : "server"}`;
  const context = await browser.newContext({ deviceScaleFactor: 2 });
  const elsewhere: string[] = [];
  await context.route("**/*", async (route) => {
    const address = route.request().url();
    if (new URL(address).origin !== new URL(url).origin) {
      elsewhere.push(address);
      return route.abort();
    }
    if (!policy) return route.continue();
    const response = await route.fetch();
    const headers = { ...response.headers(), "content-security-policy": policy };
    return route.fulfill({ response, headers });
  });
  const page = await context.newPage();
  const said: string[] = [];
  page.on("console", (message) => {
    // Firefox says this about its own order of things when a link opens another tab.
    if (!message.text().includes("execution of microtasks")) said.push(message.text());
  });
  page.on("pageerror", (error) => said.push(String(error)));
  page.on("dialog", (dialog) => {
    said.push(`dialog ${dialog.message()}`);
    void dialog.dismiss();
  });
  await page.goto(`${url}/test/pdf/index.html`);

  await open(page, "letters.pdf", made("letters.pdf"));
  await show(page, `letters-${where}`);
  const parts = { embedded: 30, japanese: 110 };
  for (const [part, top] of Object.entries(parts)) {
    const same = await alike(page, top, 32);
    assert(same > 0.7, `${where}: ${part} is drawn as it should be: ${String(same)}`);
  }
  for (const [part, top] of Object.entries({ helvetica: 70, times: 190 }))
    assert.equal(await lettersAt(page, top, 30), places.length, `${where}: letters in ${part}`);
  for (const [index, wanted] of [
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
  ].entries())
    assert.deepEqual(await colour(page, (50 + 80 * index) / 440, 260 / 300), wanted, where);
  // Sharp: as many dots as the screen has.
  const [dots, shown] = await sheet(page, 1)
    .locator("canvas")
    .evaluate((canvas: HTMLCanvasElement) => [canvas.width, canvas.clientWidth]);
  assert(Math.abs(dots! - 2 * shown!) <= 2, `${where}: ${String(dots)} for ${String(shown)}`);
  // The words are there to copy and to read out, also those that only a table makes readable.
  const words = await sheet(page, 1).innerText();
  assert(words.includes("Příliš žluťoučký kůň"), words);
  assert.equal(words.split("見積書は東京で確認").length, 3, words);

  await open(page, "scans.pdf", made("scans.pdf"));
  assert.deepEqual(await colour(page, 0.25, 0.25), [255, 0, 0], where);
  assert.deepEqual(await colour(page, 0.75, 0.25), [0, 0, 255], where);
  assert.deepEqual(await colour(page, 0.25, 0.75), [0, 0, 0], where);
  assert.deepEqual(await colour(page, 0.75, 0.75), [255, 255, 255], where);

  await open(page, "busy.pdf", busy);
  const out = sheet(page, 1).getByRole("link");
  await out.waitFor();
  assert.equal(await out.count(), 1);
  assert.equal(await out.getAttribute("href"), "https://elsewhere.example/offer");
  assert.equal(await out.getAttribute("rel"), "noopener noreferrer");
  assert.equal(await page.locator("[data-page] :is(input, textarea, select, form)").count(), 0);
  assert.deepEqual(elsewhere, [], where);
  const [opened] = await Promise.all([context.waitForEvent("page"), out.click()]);
  await opened.close();
  assert.deepEqual(elsewhere.splice(0), ["https://elsewhere.example/offer"], where);
  await page.getByRole("button", { name: "Go to page" }).click();
  await page.waitForFunction(() => {
    const third = document.querySelector('[data-page="2"]')!.getBoundingClientRect();
    return third.top < innerHeight / 2;
  });
  assert.equal(await page.evaluate(() => "ran" in globalThis), false, where);

  await open(page, "long.pdf", long);
  const region = page.getByRole("region");
  assert.equal(await page.locator("[data-page]").count(), 500);
  await region.evaluate((element) => element.scrollTo(0, element.scrollHeight));
  await sheet(page, 500).locator("canvas").waitFor();
  assert((await sheet(page, 500).innerText()).includes("Page 500"));
  await sheet(page, 1).locator("canvas").waitFor({ state: "detached" });
  // In all of it, scrolled through in steps, never more than those around.
  for (let step = 0; step <= 20; step++) {
    await region.evaluate((element, part) => {
      element.scrollTo(0, (element.scrollHeight - element.clientHeight) * part);
    }, step / 20);
    await page.waitForFunction(() => {
      const box = document.querySelector("[role=region]")!.getBoundingClientRect();
      return [...document.querySelectorAll("[data-page]")]
        .filter((sheet) => {
          const { top, bottom } = sheet.getBoundingClientRect();
          return bottom > box.top + 1 && top < box.bottom - 1;
        })
        .every((sheet) => sheet.querySelector("canvas"));
    });
    const count = await drawnPages(page).count();
    assert(count <= 8, `${where}: ${String(count)} pages are drawn at once`);
  }

  for (const [name, bytes] of Object.entries({ broken, locked })) {
    await choose(page, `${name}.pdf`, bytes);
    await page.getByText(none).waitFor();
    assert.equal(await page.getByRole("region").count(), 0);
  }
  // And the next one is drawn again.
  await open(page, "plain.pdf", pdf([{ text: "Plain" }]));
  assert.deepEqual(said, [], where);
  assert.deepEqual(elsewhere, [], where);

  // Without the library, or without its worker, nobody waits for a picture that never comes.
  for (const missing of [/\/pdf-pages-[^/]*\.js$/, /\/pdf\.worker[^/]*\.mjs$/]) {
    const other = await context.newPage();
    await other.route(missing, (route) => route.abort());
    await other.goto(`${url}/test/pdf/index.html`);
    await choose(other, "plain.pdf", pdf([{ text: "Plain" }]));
    await other.getByText(none).waitFor();
  }
  // Something the page still asks for does not matter any more.
  await context.unrouteAll({ behavior: "ignoreErrors" });
  await context.close();
}

export async function browserPdf(database: Postgres, chromium: Browser) {
  const dir = await built();
  const others = await Promise.all([firefox.launch(), webkit.launch()]);
  try {
    const server = await launch(database, 0, undefined, undefined, {
      SNOWBLOCKS_WEB_DIR: dir,
    });
    const engines = { chromium, firefox: others[0], webkit: others[1] };
    await Promise.all(
      Object.entries(engines).map(async ([name, browser]) => {
        await checkEngine(name, browser, server.url);
        await checkEngine(name, browser, server.url, desktop.security.csp);
      }),
    );
    await server.stop();
  } finally {
    await Promise.all(others.map((browser) => browser.close()));
    rmSync(dir, { recursive: true });
  }
}

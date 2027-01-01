// Files of a stranger are looked at in three browsers, under the policy of the server and the one of
// the desktop app. Nothing in them runs, and nothing of them asks another server for anything.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { firefox, webkit, type Browser } from "playwright";

import { visit } from "./blocks.mts";
import { saveContacts } from "./contacts.mts";
import { busy } from "./pdf/files.mts";
import { webOrigin } from "./support.mts";
import { expect, seedTeam, signIn } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

const { app: desktop } = JSON.parse(readFileSync("apps/desktop/tauri.conf.json", "utf8")) as {
  app: { security: { csp: string } };
};
const out = "https://elsewhere.example";
/** Says so in any window that it can reach, and tries to tell another server. */
const script = `for (const one of [window, parent, top]) try { one.ran = 1 } catch {} fetch("${out}/fetch")`;
const html = `<!doctype html><body onload='${script}'><script>${script}</script><img src="${out}/a.png" onerror='${script}'>`;
const svg = `<?xml-stylesheet href="${out}/a.css"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="40" height="30" onload='${script}'>
<script>${script.replaceAll("<", "&lt;")}</script>
<style>@import "${out}/b.css"; rect { fill: url(${out}/c.svg#a) }</style>
<rect width="40" height="30"/><image href="${out}/b.png" width="9" height="9"/><use xlink:href="${out}/d.svg#a"/>
<foreignObject width="40" height="30"><body xmlns="http://www.w3.org/1999/xhtml"><iframe src="${out}/frame"/><img src="${out}/e.png" onerror='${script}'/></body></foreignObject>
<a href="javascript:${encodeURIComponent(script)}"><animate attributeName="x" onbegin='${script}' dur="1s"/></a></svg>`;
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
type Shown = "letters" | "picture" | "pages" | "nothing";
const files: { name: string; content: string | Buffer; shown: Shown }[] = [
  { name: "page.html", content: html, shown: "nothing" },
  { name: "page.png", content: html, shown: "nothing" },
  { name: "picture.html", content: png, shown: "picture" },
  { name: "drawing.svg", content: svg, shown: "picture" },
  { name: "busy.pdf", content: busy, shown: "pages" },
  { name: "sums.csv", content: `=cmd|' /C calc'!A0;"${html}"`, shown: "letters" },
  { name: "words.txt", content: html, shown: "letters" },
  { name: "data.json", content: JSON.stringify({ html }), shown: "letters" },
  { name: "notes.md", content: `[a](javascript:${script})\n${html}`, shown: "letters" },
  { name: `<img src=x onerror=window.ran=1>.txt`, content: "a", shown: "letters" },
  { name: `"'><script>window.ran=1<\\script>.txt`, content: "b", shown: "letters" },
];

async function look(engine: string, browser: Browser, address: string, policy?: string) {
  const where = `${engine}, ${policy ? "desktop" : "server"}`;
  const { page, context } = await visit(browser, address.split("?")[0]!, "North", "cam", {
    ...{ width: 1280, height: 800 },
  });
  const elsewhere: string[] = [];
  const { origin } = new URL(address);
  context.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin !== origin && !["data:", "blob:"].includes(url.protocol))
      elsewhere.push(url.href);
  });
  const said: string[] = [];
  page.on("dialog", (dialog) => {
    said.push(dialog.message());
    void dialog.dismiss();
  });
  if (policy)
    await page.route(`${origin}/instances/**`, async (route) => {
      if (route.request().resourceType() !== "document") return route.continue();
      const response = await route.fetch();
      const headers = { ...response.headers(), "content-security-policy": policy };
      return route.fulfill({ response, headers });
    });
  await page.goto(address);
  await page.getByRole("tab", { name: /^Files/ }).click();
  await page.getByText(`${String(files.length)} files`, { exact: true }).waitFor();
  const before = page.url();
  for (const { name, shown } of files) {
    await page.locator(`button[title="${quoted(name)}"]`).click();
    const window = page.getByRole("dialog", { name, exact: true });
    const drawn = {
      letters: window.getByRole("region").locator("pre"),
      picture: window.getByRole("img", { name, exact: true }),
      pages: window.locator("canvas").first(),
      nothing: window.getByText("There is no preview for this kind of file."),
    }[shown];
    await drawn.waitFor();
    if (shown === "picture")
      await page.waitForFunction(
        () => (document.querySelector("[role=dialog] img") as HTMLImageElement).naturalWidth > 0,
      );
    assert.equal(await window.locator("iframe, object, embed, script").count(), 0, where);
    // What runs late would have run by then.
    await page.waitForTimeout(150);
    assert.equal(await page.evaluate(() => "ran" in globalThis), false, `${where}: ${name} ran`);
    await page.keyboard.press("Escape");
    await window.waitFor({ state: "detached" });
  }
  assert.equal(page.url(), before, where);
  assert.deepEqual([said, elsewhere], [[], []], where);
  await context.close();
}
/** For a value between two quotes in a selector. */
const quoted = (text: string) => text.replace(/["\\]/g, "\\$&");

export async function browserSafeFiles(database: Postgres, chromium: Browser) {
  const store = path.join(database.socket, "attachments");
  mkdirSync(store);
  const { running, instance_id } = await seedTeam(database, "files-safe", undefined, {
    SNOWBLOCKS_FILES: store,
  });
  const north = await (await signIn(running.url, instance_id, "alex")).enter("North");
  const id = crypto.randomUUID();
  await expect(await saveContacts(north, [{ id, add: { last_name: "Berg" } }]), 200);
  const origin = await webOrigin("127.0.0.1", running.url);
  const at = `${origin}/instances/${instance_id}/workspaces/${north.context.workspace_id}`;
  const open = `${at}?page=record-contact-${id}`;
  const alex = await visit(chromium, at, "North", "alex", { width: 1280, height: 800 });
  await alex.page.goto(open);
  await alex.page.getByRole("tab", { name: /^Files/ }).click();
  await alex.page.getByText("No files yet").waitFor();
  await alex.page.getByLabel("Files to add").setInputFiles(
    files.map(({ name, content }) => ({
      ...{ name, mimeType: "text/html", buffer: Buffer.from(content as string) },
    })),
  );
  await alex.page.getByText(`${String(files.length)} files`, { exact: true }).waitFor();
  assert.equal(await alex.page.evaluate(() => "ran" in globalThis), false);
  await alex.context.close();

  // The app asks through its native side. In a browser the page has to ask by itself.
  const ofDesktop = desktop.security.csp;
  const others = await Promise.all([firefox.launch(), webkit.launch()]);
  const engines = { chromium, firefox: others[0], webkit: others[1] };
  try {
    await Promise.all(
      Object.entries(engines).map(async ([name, browser]) => {
        await look(name, browser, open);
        await look(name, browser, open, ofDesktop);
      }),
    );
  } finally {
    await Promise.all(others.map((browser) => browser.close()));
  }
  await running.stop();
}

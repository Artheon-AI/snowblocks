// PROTOTYPE ONLY. Screenshot the shell prototype from the command line.
//
//   bun apps/web/prototype-shot.ts "at=b/crm/companies&panel=glass" /tmp/out.png
//   bun apps/web/prototype-shot.ts "at=home&device=phone" out.png --click "text=Inbox"
//
// Options (repeatable, run in order after the page has loaded):
//   --size 1440x900       window size (default 1440x900)
//   --click <selector>    click inside the app (Playwright selector, e.g. "text=Inbox")
//   --hover <selector>    hover inside the app
//   --press <key>         press a key inside the app, e.g. "Meta+k"
//   --type <text>         type text
//   --wait <ms>           wait
//   --app                 capture the app alone, without the prototype bar and panel
//   --scale <n>           device pixel ratio (default 1); 2 for a sharp close look
//   --port <n>            dev server port (default $SNOWBLOCKS_WEB_PORT or 5173)
//
// The app is drawn in an iframe; actions go to that frame.
import { chromium } from "playwright";

const [query = "", out = "prototype.png", ...rest] = process.argv.slice(2);
let width = 1440;
let height = 900;
let port = process.env.SNOWBLOCKS_WEB_PORT ?? "5173";
let appOnly = false;
let scale = 1;
const steps: [string, string][] = [];
for (let index = 0; index < rest.length; index += 1) {
  const flag = rest[index];
  if (flag === "--app") {
    appOnly = true;
    continue;
  }
  const value = rest[index + 1] ?? "";
  index += 1;
  if (flag === "--size") [width = 1440, height = 900] = value.split("x").map(Number);
  else if (flag === "--port") port = value;
  else if (flag === "--scale") scale = Number(value) || 1;
  else if (flag) steps.push([flag, value]);
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => {
  if (message.type() === "error") errors.push(message.text());
});
const suffix = appOnly ? `${query ? "&" : ""}bare=1` : "";
await page.goto(`http://127.0.0.1:${port}/prototype?${query}${suffix}`, {
  waitUntil: "networkidle",
});
const frame = appOnly
  ? page.mainFrame()
  : (page.frames().find((entry) => entry !== page.mainFrame()) ?? page.mainFrame());
await frame.waitForLoadState("networkidle");
await page.waitForTimeout(500);
for (const [flag, value] of steps) {
  if (flag === "--click") await frame.locator(value).first().click({ timeout: 5000 });
  else if (flag === "--rclick")
    await frame.locator(value).first().click({ button: "right", timeout: 5000 });
  else if (flag === "--hover") await frame.locator(value).first().hover({ timeout: 5000 });
  else if (flag === "--press") {
    await frame.locator("body").focus();
    await page.keyboard.press(value);
  } else if (flag === "--type") await page.keyboard.type(value);
  else if (flag === "--wait") await page.waitForTimeout(Number(value));
  await page.waitForTimeout(250);
}
await page.waitForTimeout(300);
await page.screenshot({ path: out });
await browser.close();
if (errors.length > 0)
  console.log(`Console errors:\n${[...new Set(errors)].slice(0, 12).join("\n")}`);
console.log(`Saved ${out}`);

import assert from "node:assert/strict";
import type { Page } from "playwright";

export async function capture(page: Page, name: string) {
  const directory = process.env.SNOWBLOCKS_SCREENSHOTS;
  if (directory) {
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.screenshot({ path: directory + "/" + name + ".png", animations: "disabled" });
  }
}
/** At every size that we check, in both themes. Ends as wide as the tests are, and light. */
export async function captureAll(page: Page, name: string) {
  for (const colorScheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme });
    for (const width of [320, 430, 1200]) {
      await page.setViewportSize({ width, height: 768 });
      // An open menu or dialog follows a new width a frame or two later.
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve))),
          ),
      );
      const wide = await page.evaluate(() => document.documentElement.scrollWidth);
      if (wide > width) throw new Error(`${name} is ${String(wide)} wide at ${String(width)}`);
      await capture(page, `${name}-${colorScheme}-${String(width)}`);
    }
  }
}
export async function desktopStation(page: Page, north: string, south: string) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const active = page.getByRole("tab", { selected: true });
  const divider = page.getByRole("separator", { name: "Resize the page list" });
  await active.waitFor();
  await page.keyboard.press("Control+k");
  const quick = page.getByRole("combobox");
  await quick.fill("help");
  await page.getByRole("option", { name: "Getting around" }).waitFor();
  await quick.fill("keyboard");
  await quick.press("Control+Enter");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.getByRole("heading", { name: "Keyboard shortcuts" }).waitFor();
  assert.equal(await page.getByRole("tab").count(), 2);
  await button("Close Keyboard shortcuts").click();
  assert.equal(await active.innerText(), "Home");
  await capture(page, "home");
  await button("Settings").press("Enter");
  await page.getByText("This device", { exact: true }).waitFor();
  await page.getByRole("radio", { name: "Dark" }).press("Space");
  await capture(page, "settings-dark");
  await button("Workspace").press("Enter");
  await page.getByText("owner", { exact: true }).waitFor();
  await button("Snowblocks instance").press("Enter");
  await button("New workspace").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert(await button("Settings").evaluate((el) => document.activeElement === el));
  await capture(page, "home-dark");
  await page.keyboard.press("Control+k");
  const search = page.getByRole("combobox");
  await search.fill("South");
  await page.getByRole("option", { name: "South" }).waitFor();
  assert.equal(await page.getByRole("option").count(), 1);
  await capture(page, "search-dark");
  // Someone quick is already on another control when the closed window hands back the keyboard.
  const kept = await page.evaluate(async () => {
    const help = document.querySelector<HTMLElement>('[aria-label="Help"]')!;
    const search = document.querySelector('[role="dialog"]')!;
    const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    document.activeElement!.dispatchEvent(escape);
    help.focus();
    while (search.isConnected) await new Promise(requestAnimationFrame);
    for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
    return document.activeElement === help;
  });
  assert(kept, "Closing search took the keyboard away from the next control");
  await button("Search North").press("Enter");
  await search.fill("settings");
  await search.press("ArrowDown");
  await search.press("Enter");
  await page.getByRole("dialog", { name: "Settings" }).waitFor();
  await page.keyboard.press("Escape");
  await button("alex, account menu").press("Enter");
  await page.getByRole("menuitem", { name: "Light theme" }).press("Enter");
  await page.route("**/api/sessions", (route) => route.abort(), { times: 1 });
  await button("Settings").press("Enter");
  await page.getByText(/Could not check sessions/).waitFor();
  await button("Retry").click();
  await page.getByText("This device", { exact: true }).waitFor();
  // Retry held the keyboard and is gone, so the window takes it back one frame later.
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await page.keyboard.press("Escape");
  await button("Help").press("Enter");
  await page.getByRole("menuitem", { name: "Getting around" }).press("Enter");
  const box = await divider.boundingBox();
  assert(box);
  await page.mouse.move(box.x + 4, box.y + 30);
  await page.mouse.down();
  await page.mouse.move(box.x + 54, box.y + 30);
  await page.mouse.up();
  assert.equal(await divider.getAttribute("aria-valuenow"), "290");
  await divider.dblclick();
  await divider.press("ArrowRight");
  assert.equal(await divider.getAttribute("aria-valuenow"), "250");
  await button("Keyboard shortcuts").press("Enter");
  await button("Back").press("Enter");
  await page.getByRole("heading", { name: "Getting around" }).waitFor();
  await button("Forward").press("Enter");
  await page.getByRole("heading", { name: "Keyboard shortcuts" }).waitFor();
  await button("New tab").press("Enter");
  await page.getByRole("tab", { name: "Home", selected: true }).waitFor();
  assert(await active.evaluate((el) => el.matches(":focus-visible")));
  await active.press("ArrowLeft");
  await page.getByRole("tab", { name: "Keyboard shortcuts", selected: true }).waitFor();
  await capture(page, "help");
  await page.reload();
  await divider.waitFor();
  assert.equal(await divider.getAttribute("aria-valuenow"), "250");
  assert.equal(await page.getByRole("tab").count(), 2);
  await button("Back").click();
  await page.getByRole("heading", { name: "Getting around" }).waitFor();
  async function switchTo(name: string) {
    await page.getByRole("button", { name: /Switch workspace/ }).click();
    await page.getByRole("menuitem", { name: new RegExp(name) }).click();
    await page.getByRole("heading", { name, exact: true }).waitFor();
  }
  await switchTo("South");
  assert.equal(page.url(), south);
  assert.equal(await page.getByRole("tab").count(), 1);
  await switchTo("North");
  await page.getByRole("heading", { name: "Getting around" }).waitFor();
  await page.goto(north);
  await page.getByRole("heading", { name: "Welcome back, alex" }).waitFor();
  for (let index = 0; index < 16; index++) await button("New tab").click();
  await active.press("Home");
  assert(await active.evaluate((el) => el.getBoundingClientRect().left >= 0));
  await active.press("Delete");
  assert(await active.evaluate((el) => el === document.activeElement));
  await capture(page, "tabs");
  await page.goto(north + "?page=removed");
  await page.getByText("Page unavailable").waitFor();
  await button("Go Home").click();
  await page.getByRole("heading", { name: "Welcome back, alex" }).waitFor();
  await page.context().setOffline(true);
  await page.getByRole("button", { name: /Switch workspace/ }).click();
  await page.getByRole("menu").waitFor();
  await page.waitForTimeout(100);
  await page.keyboard.press("Escape");
  await page.getByRole("menu").waitFor({ state: "hidden" });
  const stale = page.getByText(/What you see may be out of date/);
  await stale.waitFor();
  await page.getByRole("heading", { name: "Welcome back, alex" }).waitFor();
  await capture(page, "connection-lost");
  await page.context().setOffline(false);
  await stale.waitFor({ state: "detached" });
}

export async function phoneStation(page: Page, width: number) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const open = button("Open navigation");
  await capture(page, "phone-" + String(width));
  await open.tap();
  await capture(page, "drawer-" + String(width));
  await button("Settings").tap();
  await page.getByText("This device", { exact: true }).waitFor();
  await page.getByText("Dark", { exact: true }).tap();
  await capture(page, "settings-" + String(width));
  await button("Workspace").tap();
  await page.getByText("owner", { exact: true }).waitFor();
  await button("Snowblocks instance").tap();
  await button("New workspace").waitFor();
  await page.getByText(/Only this computer can open this address/).waitFor();
  await capture(page, "instance-" + String(width));
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert(await open.evaluate((el) => el === document.activeElement));
  await button("Search").tap();
  const input = page.getByRole("combobox");
  await input.fill("missing");
  await page.getByText("No matches").waitFor();
  await input.fill("keyboard");
  await capture(page, "search-" + String(width));
  await page.getByRole("option", { name: /Keyboard shortcuts/ }).tap();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.getByRole("heading", { name: "Keyboard shortcuts" }).waitFor();
  await open.tap();
  await button("New tab").tap();
  await page.getByRole("heading", { name: "Welcome back, alex" }).waitFor();
  await page.reload();
  await page.getByRole("heading", { name: "Welcome back, alex" }).waitFor();
  if (width === 320)
    assert.equal(
      await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme),
      "dark",
    );
}

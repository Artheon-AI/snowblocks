import assert from "node:assert/strict";
import type { Page } from "playwright";

/** Finding a page again: by search, by tab, in each workspace, after a reload and without a network. */
export async function desktopStation(page: Page, north: string, south: string) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const heading = (name: string) => page.getByRole("heading", { name, exact: true }).waitFor();
  await page.getByRole("tab", { selected: true }).waitFor();
  await page.keyboard.press("Control+k");
  const search = page.getByRole("combobox");
  await search.fill("South");
  await page.getByRole("option", { name: "South" }).waitFor();
  assert.equal(await page.getByRole("option").count(), 1);
  await search.fill("keyboard");
  await search.press("Control+Enter");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await heading("Keyboard shortcuts");
  assert.equal(await page.getByRole("tab").count(), 2);
  await button("Settings").press("Enter");
  await page.getByText("This device", { exact: true }).waitFor();
  await button("Snowblocks instance").press("Enter");
  await button("New workspace").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await button("Getting around").press("Enter");
  await heading("Getting around");
  await button("Back").press("Enter");
  await heading("Keyboard shortcuts");
  await page.reload();
  await heading("Keyboard shortcuts");
  assert.equal(await page.getByRole("tab").count(), 2);
  await button("Forward").click();
  await heading("Getting around");
  async function switchTo(name: string) {
    await button("alex, account menu").click();
    await page.getByRole("menuitem", { name: "Switch workspace" }).click();
    await page.getByRole("menuitem", { name: new RegExp(name) }).click();
  }
  await switchTo("South");
  await heading("South");
  assert.equal(page.url(), south);
  assert.equal(await page.getByRole("tab").count(), 1);
  await switchTo("North");
  await heading("Getting around");
  await page.goto(north + "?page=removed");
  await page.getByText("Page unavailable").waitFor();
  await button("Go Home").click();
  await heading("Welcome back, alex");
  await page.context().setOffline(true);
  // The browser alone says nothing about it. The next question to the instance does.
  await page.getByRole("button", { name: /Switch workspace/ }).click();
  await page.getByRole("menu").waitFor();
  await page.waitForTimeout(100);
  await page.keyboard.press("Escape");
  await page.getByRole("menu").waitFor({ state: "hidden" });
  const stale = page.getByText(/What you see may be out of date/);
  await stale.waitFor();
  await heading("Welcome back, alex");
  await page.context().setOffline(false);
  await stale.waitFor({ state: "detached" });
}

/** The same with a finger on a small screen, where one menu holds everything. */
export async function phoneStation(page: Page) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const heading = (name: string) => page.getByRole("heading", { name, exact: true }).waitFor();
  const open = button("Open navigation");
  await open.tap();
  await button("Settings").tap();
  await page.getByText("This device", { exact: true }).waitFor();
  await button("Snowblocks instance").tap();
  await button("New workspace").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await button("Search").tap();
  await page.getByRole("combobox").fill("keyboard");
  await page.getByRole("option", { name: /Keyboard shortcuts/ }).tap();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await heading("Keyboard shortcuts");
  await open.tap();
  await button("Home").tap();
  await heading("Welcome back, alex");
  await page.reload();
  await heading("Welcome back, alex");
}

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import type { Browser } from "playwright";

import type { Workspace } from "./memberships.mts";
import { signIn } from "./sessions.mts";
import { desktopStation, phoneStation } from "./station.mts";
import {
  claim,
  identity,
  issueCode,
  launch,
  sessionCookie,
  webOrigin,
  workspacePassword,
} from "./support.mts";
import { fits } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

/** Naming a first and a second workspace on a small phone, and who may open them. */
export async function browserWorkspaces(database: Postgres, browser: Browser) {
  const running = await launch(database);
  const instance_id = await identity(running.url);
  sessionCookie(
    await claim(running.url, {
      instance_id,
      username: "alex",
      password: workspacePassword,
      code: issueCode(database, "mobile"),
    }),
  );
  const origin = await webOrigin("127.0.0.1", running.url);
  async function signedIn(username: string) {
    const page = await browser.newPage({
      isMobile: true,
      hasTouch: true,
      viewport: { width: 320, height: 420 },
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(7000);
    await page.goto(origin);
    await signIn(page, username, workspacePassword, false, username === "bea");
    return page;
  }
  const page = await signedIn("alex");
  await page.getByLabel("Workspace name").waitFor();
  await page.route(
    "**/api/workspaces",
    async (route) => {
      await page.getByText("Checking your access…").waitFor();
      await route.abort();
    },
    { times: 1 },
  );
  await page.reload();
  await page.getByText("Connection lost").waitFor();
  await page.getByRole("button", { name: "Retry" }).tap();
  const field = page.getByLabel("Workspace name");
  await field.waitFor();
  await fits(page);
  await field.tap();
  await field.fill("   ");
  await page.keyboard.press("Enter");
  await page.getByText(/Use 1 to 100/).waitFor();
  assert(await field.evaluate((el) => document.activeElement === el));
  await field.fill("North");
  await page.route(
    "**/api/workspaces/create",
    async (route) => {
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      await route.abort();
    },
    { times: 1 },
  );
  await page.keyboard.press("Enter");
  await page.getByText(/Could not confirm the new workspace/).waitFor();
  await fits(page);
  const submit = page.getByRole("button", { name: "Create workspace" });
  await submit.tap();
  const current = (name: string) => page.getByRole("heading", { name, exact: true });
  // Whoever created it can get started, or go on Home.
  await current("Get started").waitFor();
  const north = page.url().replace("?page=start", "");
  await page.goto(north);
  await page.getByRole("heading", { name: "Welcome back, alex" }).waitFor();
  await current("North").waitFor();
  await phoneStation(page);
  assert(north.startsWith(origin + "/instances/" + instance_id + "/workspaces/"));
  await page
    .getByRole("region", { name: "Recently visited" })
    .getByRole("button", { name: "Keyboard shortcuts" })
    .waitFor();
  await page.goto(north);
  await current("North").waitFor();
  const switcher = page.getByRole("button", { name: "Switch workspace" });
  await switcher.press("Enter");
  const focusedItem = page.locator('[role="menuitem"]:focus');
  await focusedItem.waitFor();
  await page.keyboard.press("End");
  await focusedItem.filter({ hasText: "New workspace" }).waitFor();
  await page.keyboard.press("Enter");
  await field.waitFor();
  await field.fill("South");
  let committed = "";
  await page.route(
    "**/api/workspaces/create",
    async (route) => {
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      committed = ((await response.json()) as Workspace).workspace_id;
      await route.abort();
    },
    { times: 1 },
  );
  await submit.tap();
  await page.getByText(/Could not confirm the new workspace/).waitFor();
  await page.reload();
  async function newWorkspace() {
    await switcher.tap();
    await page.getByRole("menuitem", { name: "New workspace" }).tap();
    await field.waitFor();
  }
  await newWorkspace();
  await page.getByText(/Your last try may have worked/).waitFor();
  await field.fill("South");
  await submit.tap();
  await current("Get started").waitFor();
  const south = page.url().replace("?page=start", "");
  assert.equal(south, origin + "/instances/" + instance_id + "/workspaces/" + committed);
  assert.equal(page.url(), south + "?page=start");
  assert.notEqual(south, north);
  database.sql(readFileSync("apps/server/tests/fixtures/team.sql", "utf8"));
  const desktop = await browser.newPage({
    viewport: { width: 1200, height: 768 },
    hasTouch: true,
  });
  desktop.setDefaultTimeout(5000);
  await desktop.goto(north);
  await signIn(desktop, "alex", workspacePassword, false, true);
  await desktopStation(desktop, north, south);
  await desktop.getByRole("button", { name: "Settings", exact: true }).click();
  await desktop.getByRole("button", { name: "Log out this device" }).click();
  await desktop.getByRole("button", { name: "Sign in" }).waitFor();
  await desktop.goto(north + "?page=shortcuts");
  await signIn(desktop, "cam", workspacePassword, false, true);
  await desktop.getByRole("heading", { name: "Keyboard shortcuts" }).waitFor();
  assert.equal(await desktop.getByRole("tab").count(), 1);
  assert.equal(
    await desktop
      .getByRole("separator", { name: "Resize the page list" })
      .getAttribute("aria-valuenow"),
    "240",
  );
  await desktop.keyboard.press("Control+k");
  const search = desktop.getByRole("combobox");
  for (const term of ["South", "New workspace"]) {
    await search.fill(term);
    await desktop.getByText("No matches").waitFor();
  }
  await search.press("Escape");
  await desktop.getByRole("dialog").waitFor({ state: "hidden" });
  await desktop.keyboard.press("Control+,");
  // The look decides how wide the page list is until someone drags it.
  await desktop.getByText("Compact", { exact: true }).click();
  await desktop.locator('[aria-label="Resize the page list"][aria-valuenow="216"]').waitFor();
  await desktop.getByRole("button", { name: "Workspace", exact: true }).click();
  await desktop.getByText("editor", { exact: true }).waitFor();
  await desktop.getByRole("button", { name: "Snowblocks instance" }).click();
  assert.equal(await desktop.getByRole("button", { name: "New workspace" }).count(), 0);
  await desktop.close();
  assert.equal(page.url(), south + "?page=start");
  await page.goto(south);
  await switcher.tap();
  await page.getByRole("menuitem", { name: /North/ }).waitFor();
  assert.equal(await page.getByRole("menuitem").count(), 4);
  await fits(page);
  await page.getByRole("menuitem", { name: /North/ }).tap();
  await current("North").waitFor();
  await page.getByRole("heading", { name: "Welcome back, alex" }).waitFor();
  assert.equal(page.url(), north);
  await page.goBack();
  await current("South").waitFor();
  await page.reload();
  await current("South").waitFor();
  await newWorkspace();
  assert.equal(await page.getByText(/Your last try may have worked/).count(), 0);
  await field.fill("South");
  let unconfirmed = "";
  await page.route(
    "**/api/workspaces/create",
    async (route) => {
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      unconfirmed = ((await response.json()) as Workspace).workspace_id;
      await route.abort();
    },
    { times: 1 },
  );
  await submit.tap();
  await page.getByRole("button", { name: "Start over" }).tap();
  await submit.tap();
  await current("Get started").waitFor();
  assert.notEqual(page.url(), south + "?page=start");
  assert(!page.url().includes(unconfirmed));
  await page.goto(north.replace(instance_id, crypto.randomUUID()));
  await page.getByText("Workspace unavailable").waitFor();
  assert(!(await page.innerText("main")).includes("North"));
  await page.close();
  for (const username of ["bea", "operator", "guest"]) {
    const member = await signedIn(username);
    if (username === "bea") {
      await member.getByRole("heading", { name: "Welcome back, bea" }).waitFor();
      await member.getByRole("button", { name: "Switch workspace" }).tap();
      await member.getByRole("menuitem", { name: /South.*Viewer/i }).waitFor();
      assert.equal(await member.getByRole("menuitem").count(), 2);
      await member.getByRole("menuitem", { name: /South/ }).tap();
      await member.getByRole("heading", { name: "South" }).waitFor();
      assert.equal(member.url(), south);
      database.sql(
        "DELETE FROM memberships WHERE account_id=(SELECT id FROM accounts WHERE username='bea')",
      );
      await member.getByText("Your access to this workspace ended").waitFor();
      assert(!(await member.innerText("body")).includes("South"));
    } else {
      await member.getByText("No workspaces yet").waitFor();
      assert.equal(
        await member.getByRole("button", { name: "New workspace" }).count(),
        username === "operator" ? 1 : 0,
      );
      await member.getByRole("button", { name: "Join a workspace" }).waitFor();
    }
    await member.goto(north);
    await member.getByText("Workspace unavailable").waitFor();
    assert(!(await member.innerText("main")).includes("North"));
    if (username === "guest") {
      // Model a later invitation grant outside the production API.
      database.sql(`INSERT INTO memberships(workspace_id, account_id, role)
        SELECT w.id, a.id, 'editor' FROM accounts a, workspaces w
        WHERE a.username='guest' AND w.name='North'`);
      await member.reload();
      await member.getByRole("heading", { name: "North" }).waitFor();
    }
    await member.close();
  }
  await running.stop();
}

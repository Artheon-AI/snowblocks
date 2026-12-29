import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import type { Browser, Page } from "playwright";

import { claim, identity, issueCode, launch, post, webOrigin, type Session } from "./support.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

export async function signIn(
  page: Page,
  username: string,
  password: string,
  checkKeyboard = false,
  inWorkspace = false,
) {
  const button = page.getByRole("button", { name: "Sign in", exact: true });
  const user = page.getByLabel("Username");
  await user.fill(username);
  await page.keyboard.press("Tab");
  const pass = page.getByLabel("Password", { exact: true });
  assert(await pass.evaluate((el) => el.matches(":focus-visible")));
  if (checkKeyboard) {
    await pass.fill("incorrect");
    await page.keyboard.press("Enter");
    await page.getByText("Check your username or email and your password.").waitFor();
    assert(await pass.evaluate((el) => document.activeElement === el));
  }
  await pass.fill(password);
  await button.tap();
  if (inWorkspace) {
    await page.locator("#sheet").waitFor();
    return;
  }
  await page.getByText("Signed in as " + username).waitFor();
}

/** Someone without a workspace finds their sessions here. */
async function openAccount(page: Page) {
  await page.getByRole("button", { name: "Account", exact: true }).tap();
  await page.getByRole("dialog").getByText("This device").waitFor();
}

/** Another window says that the account changed, so this one asks who is here. */
export const askAgain = (page: Page) =>
  page.evaluate(() => new BroadcastChannel("snowblocks:account").postMessage("refresh"));

export async function checkSessions(
  url: string,
  actor: { instance_id: string; account_id: string },
  first: string,
  second: string,
) {
  const list = (cookie: string) => post(url, "sessions", actor, cookie);
  const response = await list(first);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const sessions = (await response.json()) as Session[];
  assert.equal(sessions.length, 2);
  const current = sessions.find((s) => s.current)!;
  const remote = sessions.find((s) => !s.current)!;
  assert(current.created_at && remote.device);
  assert.deepEqual(
    ((await (await list(second)).json()) as Session[]).find((s) => s.current)?.id,
    remote.id,
  );
  for (const field of ["instance_id", "account_id"]) {
    assert.equal(
      (await post(url, "sessions", { ...actor, [field]: crypto.randomUUID() }, first)).status,
      401,
    );
  }
  const revoke = { actor, session_id: remote.id };
  assert.equal(
    (await post(url, "sessions/revoke", revoke, first, "https://wrong.example")).status,
    400,
  );
  assert.equal((await list(second)).status, 200);
  const revoked = await post(url, "sessions/revoke", revoke, first);
  assert.equal(revoked.status, 204);
  assert(!revoked.headers.has("set-cookie"));
  assert.equal((await list(second)).status, 401);
  const repeated = await post(url, "sessions/revoke", revoke, first);
  assert.equal(repeated.status, 204);
  assert(!repeated.headers.has("set-cookie"));
  assert.equal((await post(url, "sessions/revoke", revoke, second)).status, 401);
  assert.deepEqual(await (await list(first)).json(), [current]);
  const logout = await post(url, "sessions/revoke", { actor, session_id: current.id }, first);
  assert.equal(logout.status, 204);
  assert(logout.headers.get("set-cookie")?.includes("Max-Age=0"));
  assert.equal((await list(first)).status, 401);
}

export async function browserSessions(database: Postgres, browser: Browser) {
  const running = await launch(database);
  const instance_id = await identity(running.url);
  const credentials = { instance_id, username: "alpine", password: "synthetic alpine passphrase" };
  assert.equal(
    (await claim(running.url, { ...credentials, code: issueCode(database, "profiles") })).status,
    204,
  );
  // Start without any live sessions. The second account has no administrator rights.
  database.sql(
    "DELETE FROM sessions; INSERT INTO accounts(username,name,email,password_hash) SELECT 'lake','lake','lake@example.test',password_hash FROM accounts WHERE instance_admin",
  );
  // Someone else has a workspace, so nobody here is asked to name the first one.
  database.sql(`WITH pond AS (INSERT INTO accounts(username,name,email,password_hash)
      SELECT 'pond','pond','pond@example.test',password_hash FROM accounts WHERE instance_admin
      RETURNING id),
    east AS (INSERT INTO workspaces (name, created_by, creation_id, first_setup)
      SELECT 'East', id, gen_random_uuid(), false FROM pond RETURNING id)
    INSERT INTO memberships (workspace_id, account_id, role)
    SELECT east.id, pond.id, 'owner' FROM east, pond`);
  const origin = await webOrigin("127.0.0.1", running.url);
  const profiles = await Promise.all(
    [320, 430].map(async (width) => {
      const context = await browser.newContext({
        hasTouch: true,
        isMobile: true,
        viewport: { width, height: width === 320 ? 360 : 800 },
        userAgent:
          width === 320
            ? "Mozilla/5.0 (Android) Chrome/120 Mobile"
            : "Mozilla/5.0 (iPhone) Version/17 Mobile Safari/605",
        reducedMotion: "reduce",
      });
      const page = await context.newPage();
      page.setDefaultTimeout(7000);
      await page.goto(origin);
      await signIn(page, "alpine", credentials.password, width === 320);
      return { context, page };
    }),
  );
  const [a, b] = [profiles[0]!, profiles[1]!];
  const oldCookie = (await b.context.cookies(origin))[0]!;
  assert(oldCookie.httpOnly && oldCookie.sameSite === "Strict");
  const oldActor = (await (await b.context.request.get(origin + "/api/readiness")).json()) as {
    account_id: string;
  };
  const retry = a.page.getByRole("button", { name: "Retry" });
  await running.stop();
  await a.context.setOffline(true);
  await askAgain(a.page);
  await a.page.getByText("Local instance unavailable").waitFor();
  assert(!(await a.page.innerText("main")).includes("alpine"));
  await a.context.setOffline(false);
  const restarted = await launch(database, running.port);
  await retry.tap();
  await openAccount(a.page);
  await openAccount(b.page);
  const remote = a.page.getByRole("button", { name: /Log out Safari on iPhone, / });
  await remote.tap();
  await remote.waitFor({ state: "detached" });
  await a.page.getByText("This device").waitFor();
  assert.equal(
    (
      await post(
        restarted.url,
        "sessions",
        { instance_id, account_id: oldActor.account_id },
        oldCookie.name + "=" + oldCookie.value,
      )
    ).status,
    401,
  );
  await b.page.reload();
  await b.page.getByText("Your session ended. Sign in again.").waitFor();
  assert(!(await b.page.innerText("main")).includes("alpine"));

  const sibling = await a.context.newPage();
  sibling.setDefaultTimeout(7000);
  let held!: () => void;
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    held = resolve;
  });
  const resumed = new Promise<void>((resolve) => {
    release = resolve;
  });
  let delivered!: () => void;
  const lateResponse = new Promise<void>((resolve) => {
    delivered = resolve;
  });
  await sibling.route(
    "**/api/readiness",
    async (route) => {
      const response = await route.fetch();
      held();
      await resumed;
      await route.fulfill({ response });
      delivered();
    },
    { times: 1 },
  );
  await sibling.goto(origin);
  await waiting;
  await a.page.getByRole("button", { name: "Log out this device" }).tap();
  await sibling.getByRole("heading", { name: "Sign in", exact: true }).waitFor();
  await signIn(a.page, "lake", credentials.password);
  await sibling.getByText("Signed in as lake").waitFor();
  release();
  await lateResponse;
  await delay(300);
  await sibling.getByText("Signed in as lake").waitFor();
  for (const page of [a.page, sibling]) {
    assert(!(await page.innerText("main")).includes("alpine"));
    assert(!(await page.innerText("main")).includes("Name your workspace"));
    assert(
      await page.evaluate(
        (id) =>
          !document.cookie &&
          !sessionStorage.length &&
          localStorage.length === 1 &&
          localStorage.getItem("snowblocks:instance") === id,
        instance_id,
      ),
    );
  }
  database.sql("UPDATE sessions SET expires_at=now()");
  await askAgain(a.page);
  await a.page.getByText("Your session ended. Sign in again.").waitFor();
  assert(!(await a.page.innerText("main")).includes("lake"));
  await Promise.all(profiles.map((profile) => profile.context.close()));
  await restarted.stop();
}

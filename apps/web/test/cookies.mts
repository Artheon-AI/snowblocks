import assert from "node:assert/strict";

import type { Browser } from "playwright";

import {
  claim,
  identity,
  issueCode,
  launch,
  post,
  webOrigin,
  workspacePassword,
} from "./support.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

/** At an address without a certificate, as on someone's own machine. */
export async function checkBrowserCookies(database: Postgres, browser: Browser) {
  const running = await launch(database);
  const instance_id = await identity(running.url);
  const code = issueCode(database, "cookie-" + browser.browserType().name());
  const credentials = { instance_id, username: "spruce", password: workspacePassword };
  const origin = await webOrigin("127.0.0.1", running.url);
  const page = await browser.newPage({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 320, height: 540 },
  });
  page.setDefaultTimeout(5000);
  await page.addInitScript(() =>
    Object.defineProperty(document, "cookie", {
      get: () => "",
      set: () => {},
      configurable: true,
    }),
  );
  await page.goto(origin);
  async function submitClaim() {
    await page.getByLabel("Setup code").fill(code);
    await page.getByLabel("Username").fill(credentials.username);
    await page.getByLabel("Email address").fill("spruce@example.test");
    await page.getByLabel("Password").fill(credentials.password);
    await page.getByRole("button", { name: "Create account" }).tap();
  }
  await submitClaim();
  const guidance = page.getByText(/Allow cookies/);
  await guidance.waitFor();
  assert.equal(await identity(running.url), instance_id);
  await page.evaluate(() => Reflect.deleteProperty(document, "cookie"));
  // The browser may accept a probe but drop Set-Cookie on the actual response.
  await page.route("**/api/claim", async (route) => {
    const response = await claim(running.url, route.request().postDataJSON());
    assert.equal(response.status, 204);
    await route.fulfill({ status: 204 });
  });
  await submitClaim();
  await page.getByText(/Your account is ready/).waitFor();
  await guidance.waitFor();
  await page.close();
  for (const hostname of ["localhost", "127.0.0.1"]) {
    const login = await browser.newPage();
    login.setDefaultTimeout(6000);
    await login.goto(await webOrigin(hostname, running.url));
    async function signIn() {
      const button = login.getByRole("button", { name: "Sign in" });
      await login.getByLabel("Username").fill(credentials.username);
      await login.getByLabel("Password").fill(credentials.password);
      await button.click();
    }
    await login.route(
      "**/api/sign-in",
      async (route) => route.fulfill({ status: 409, json: { error: "access_changed" } }),
      { times: 1 },
    );
    await signIn();
    await login.getByText(/Something changed meanwhile/).waitFor();
    await login.route("**/api/sign-in", async (route) => {
      const response = await post(running.url, "sign-in", route.request().postDataJSON());
      assert.equal(response.status, 204);
      await route.fulfill({ status: 204 });
    });
    await signIn();
    await login.getByText(/Allow cookies/).waitFor();
    assert(!(await login.innerText("main")).includes(credentials.username));
    assert.equal(await login.getByText("This device").count(), 0);
    await login.unroute("**/api/sign-in");
    await signIn();
    // The browser kept the cookie, also for a page that comes later.
    for (const again of [false, true]) {
      if (again) await login.reload();
      await login.getByText("Signed in as").waitFor();
      assert.equal(await login.getByLabel("Password").count(), 0);
    }
    await login.close();
  }
  await running.stop();
}

// An administrator opens an instance at its public IP address and gives it a domain. Names lead
// where the test says, and the browser gets everything through HTTPS, as from a server.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import path from "node:path";

import type { Browser, Page } from "playwright";

import { connected } from "./agent-program.mts";
import { addOwn } from "./blocks.mts";
import { stand, startNames, workspacePassword } from "./support.mts";
import { seedTeam, signIn as enter } from "./team.mts";
import { startHttpsProxy } from "../../../scripts/https-proxy.ts";
import type { Postgres } from "../../../scripts/postgres.ts";

const [ip, domain] = ["203.0.113.24", "crm.example.com"];

export async function browserDomain(database: Postgres, browser: Browser) {
  const { running, instance_id } = await seedTeam(database, "domain", undefined, {
    SNOWBLOCKS_PUBLIC_ORIGIN: "https://" + ip,
    SNOWBLOCKS_WEB_DIR: path.resolve("apps/web/dist"),
  });
  const before = await stand((_, response) => {
    response.writeHead(404, { "access-control-allow-origin": "*" }).end("Parked.");
  });
  // Someone else has the domain at first.
  const leads: Record<string, string> = { [ip]: running.url, [domain]: before.url };
  const proxy = await startHttpsProxy(leads);
  const names = await startNames(() => proxy.port);
  async function open(width = 1200) {
    const context = await browser.newContext({
      ...{ proxy: { server: names.server }, ignoreHTTPSErrors: true },
      ...{ viewport: { width, height: 860 }, isMobile: width < 640, hasTouch: true },
      ...{ reducedMotion: "reduce", permissions: ["clipboard-read", "clipboard-write"] },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(9000);
    return page;
  }
  const button = (page: Page, name: string | RegExp) =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });
  async function signIn(page: Page, username: string) {
    await page.getByLabel("Username").fill(username);
    await page.getByLabel("Password", { exact: true }).fill(workspacePassword);
    await button(page, "Sign in").tap();
  }
  /** For someone who looks at how it came out. */
  async function show(page: Page, name: string) {
    const folder = process.env.SNOWBLOCKS_PICTURES;
    if (!folder) return;
    mkdirSync(folder, { recursive: true });
    await page.screenshot({ path: path.join(folder, name + ".png"), animations: "disabled" });
  }
  const copied = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

  // It is there at the IP address, which everyone can copy beside Help.
  const alex = await open();
  await alex.goto(`https://${ip}/`);
  await signIn(alex, "alex");
  await heading(alex, "Welcome back, alex").waitFor();
  const north = alex.url();
  await button(alex, "Address: " + ip).tap();
  await alex.getByRole("menuitem", { name: "Copy " + ip }).tap();
  await alex.getByText("Copied", { exact: true }).waitFor();
  assert.equal(await copied(alex), "https://" + ip);
  await show(alex, "globe-ip");
  await alex.keyboard.press("Escape");

  // Get started suggests a domain and leads to the one place for it.
  await alex.goto(north + "?page=start");
  await alex.getByText("A few steps, and North is ready for your team.").waitFor();
  await heading(alex, "Use your own domain, to do").waitFor();
  await show(alex, "start-ip");
  // Claude in the cloud trusts no certificate of an IP address.
  await button(alex, "Connect").tap();
  await alex.getByText("Other", { exact: true }).click();
  await alex.getByText(/in the cloud.* need your own domain\.$/).waitFor();
  await button(alex, "Open settings").tap();
  await heading(alex, "Address").waitFor();
  const field = alex.getByRole("textbox", { name: "Use your own domain" });
  await field.fill(ip);
  await button(alex, "Continue").tap();
  await alex.getByText("Enter a domain, like snowblocks.yourcompany.com.").waitFor();
  await show(alex, "settings-ip");
  await field.fill(`https://${domain}/`);
  await button(alex, "Continue").tap();
  await heading(alex, `Point ${domain} to your server`).waitFor();
  await button(alex, "Copy value").tap();
  assert.equal(await copied(alex), ip);
  await show(alex, "record");

  // Nothing counts while the name leads elsewhere, and it goes on by itself once it leads here.
  const looked = alex.waitForRequest(`https://${domain}/api/address/proof`);
  await button(alex, "Use this domain").tap();
  await alex.getByText("Looking for the record").waitFor();
  await looked;
  // It asks again only after it has seen the first answer.
  await alex.waitForRequest(`https://${domain}/api/address/proof`);
  await show(alex, "looking");
  assert.equal(database.sql("SELECT count(domain) FROM installation"), "0");
  leads[domain] = running.url;
  const onward = alex.getByRole("link", { name: "Continue at " + domain });
  await onward.waitFor();
  // Behind the window the globe has it at once.
  await alex.locator(`[aria-label="Address: ${domain}"]`).waitFor();
  await show(alex, "settings-domain");

  // The same page in the same tab, with a session of its own. The IP address still works.
  const still = await alex.context().newPage();
  still.setDefaultTimeout(9000);
  await still.goto(north);
  await heading(still, "Welcome back, alex").waitFor();
  await onward.tap();
  await heading(alex, "Sign in").waitFor();
  assert.equal(new URL(alex.url()).host, domain);
  await signIn(alex, "alex");
  await heading(alex, "Use your own domain, done").waitFor();
  assert.equal(alex.url(), north.replace(ip, domain) + "?page=start");
  await show(alex, "start-domain");
  await button(alex, "Connect").tap();
  await alex.getByText("Other", { exact: true }).click();
  await alex.getByText(/or as a connector in Claude or ChatGPT\.$/).waitFor();
  assert.equal(
    await alex.getByLabel("Address", { exact: true }).textContent(),
    `https://${domain}/mcp`,
  );
  const helper = await connected(
    running.url,
    await enter(running.url, instance_id, "alex"),
    "Claude Code",
  );

  // A change at one address shows at the other.
  await button(still, "Add a block").first().tap();
  await addOwn(still, "Wiki", "wiki.example");
  await button(alex, /^Wiki, opens/).waitFor();

  // What is sent to others from now on leads to the domain, also from the IP address.
  await still.goto(north + "?page=start");
  await button(still, "Invite someone else").tap();
  await button(still, "Create link").tap();
  const link = still.getByRole("textbox", { name: /^Link for/ });
  assert((await link.inputValue()).startsWith(`https://${domain}/join#`));

  // Whoever does not administer the instance copies it, also on a phone, and changes nothing.
  const bea = await open(390);
  await bea.goto(`https://${domain}/`);
  await signIn(bea, "bea");
  await heading(bea, "Welcome back, bea").waitFor();
  await button(bea, "Open navigation").tap();
  await button(bea, "bea, account menu").tap();
  await show(bea, "phone-menu");
  await bea.getByRole("menuitem", { name: "Copy address" }).tap();
  await bea.getByText("Copied", { exact: true }).waitFor();
  assert.equal(await copied(bea), "https://" + domain);
  await bea.keyboard.press("Escape");
  await button(bea, "Settings").tap();
  await button(bea, "Snowblocks instance").tap();
  await button(bea, "Copy " + domain).waitFor();
  await show(bea, "phone-settings");
  assert.equal(await button(bea, "More for " + domain).count(), 0);
  assert.equal(await bea.getByRole("textbox").count(), 0);

  // Whoever removes the domain while they are there goes on at the IP address.
  await button(alex, "Open settings").tap();
  await button(alex, "More for " + domain).tap();
  await show(alex, "more");
  await alex.getByRole("menuitem", { name: "Remove" }).tap();
  await heading(alex, "Use your own domain, to do").waitFor();
  assert.equal(new URL(alex.url()).host, ip);
  // Staying there is fine too.
  await alex.getByText("That’s it. North is ready to use.").waitFor();
  await button(alex, "Finish setup").waitFor();
  const gone = await alex.context().request.get(`https://${domain}/`);
  assert.equal(gone.status(), 421);

  await helper.close();
  names.close();
  await Promise.all([alex, bea].map((page) => page.context().close()));
  await Promise.all([proxy.close(), before.close(), running.stop()]);
}

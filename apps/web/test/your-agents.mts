// People see the agents that work as them, connect one from what the app shows and end it again.
// What the app says about agents in the cloud depends on where the instance can be reached.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import path from "node:path";

import type { Browser, Page } from "playwright";

import { connected } from "./agent-program.mts";
import { launch, startNames, workspacePassword } from "./support.mts";
import { fits, seedTeam, signIn } from "./team.mts";
import { startHttpsProxy } from "../../../scripts/https-proxy.ts";
import type { Postgres } from "../../../scripts/postgres.ts";

/** As Tailscale names a computer, for those in the same network. */
const tailscale = "snowblocks.tail1a2b3c.ts.net";

const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });
const step = (page: Page, state: "done" | "to do") =>
  page.getByRole("heading", { name: `Connect your agent, ${state}`, exact: true }).waitFor();
const agents = (page: Page) =>
  page.getByRole("list", { name: "Connected agents" }).getByRole("listitem");
const code = (page: Page, name = "Run in your terminal") => page.getByLabel(name, { exact: true });
const other = (page: Page) => page.getByText("Other", { exact: true }).click();

/** For someone who looks at how it came out. */
async function show(page: Page, name: string) {
  const folder = process.env.SNOWBLOCKS_PICTURES;
  if (!folder) return;
  mkdirSync(folder, { recursive: true });
  await page.screenshot({ path: path.join(folder, name + ".png"), animations: "disabled" });
}

export async function browserYourAgents(database: Postgres, browser: Browser) {
  const web = { SNOWBLOCKS_WEB_DIR: path.resolve("apps/web/dist") };
  const { running, instance_id } = await seedTeam(database, "your-agents", undefined, web);
  const { url } = running;
  const alex = await signIn(url, instance_id, "alex");
  const bea = await signIn(url, instance_id, "bea");

  async function open(username: string, width: number, at = url, proxy?: string) {
    const context = await browser.newContext({
      ...{ viewport: { width, height: 860 }, isMobile: width < 640, hasTouch: true },
      ...{ reducedMotion: "reduce", permissions: ["clipboard-read", "clipboard-write"] },
      ...(proxy && { proxy: { server: proxy }, ignoreHTTPSErrors: true }),
    });
    const page = await context.newPage();
    page.setDefaultTimeout(9000);
    await page.goto(at);
    await page.getByLabel("Username").fill(username);
    await page.getByLabel("Password", { exact: true }).fill(workspacePassword);
    await button(page, "Sign in").tap();
    await page.getByRole("heading", { name: `Welcome back, ${username}` }).waitFor();
    return page;
  }
  async function settings(page: Page, phone = false) {
    if (phone) {
      await button(page, "Open navigation").tap();
      await button(page, "Settings").tap();
    } else await button(page, "Settings").first().tap();
    await button(page, "You").tap();
    await button(page, "Agents").tap();
    await page.getByRole("heading", { name: "Connect an agent" }).waitFor();
    await page.getByText("It works here as you, but can’t hand over or delete").waitFor();
  }

  // The founder has Get started open, and Settings on a phone.
  const start = await open("alex", 1200);
  await start.goto(start.url() + "?page=start");
  await step(start, "to do");
  await button(start, "Connect").tap();
  const claude =
    `claude mcp add --scope user --transport http snowblocks ${url}/mcp\n` +
    "claude mcp login snowblocks";
  assert.equal(await code(start).textContent(), claude);
  await button(start, "Copy command").tap();
  assert.equal(await start.evaluate(() => navigator.clipboard.readText()), claude);
  await show(start, "start-agent");
  const phone = await open("alex", 320);
  await settings(phone, true);
  await phone.getByText("No agent is connected.").waitFor();
  await phone.getByText("Codex", { exact: true }).click();
  assert.equal(await code(phone).textContent(), `codex mcp add snowblocks --url ${url}/mcp`);
  await fits(phone);
  // A colleague has one already, which is nobody else's business.
  const theirs = await connected(url, bea, "Codex of Bea");
  const colleague = await open("bea", 1200);
  await settings(colleague);
  await agents(colleague).getByText("Codex of Bea").waitFor();

  // A new one shows on both without a reload.
  const mine = await connected(url, alex, "Claude Code");
  await agents(phone).getByText("Claude Code").waitFor();
  await step(start, "done");
  await agents(phone)
    .getByText(/^Connected .+, last used just now$/)
    .waitFor();
  assert.equal(await agents(phone).count(), 1);
  assert.equal(await agents(colleague).count(), 1);
  await fits(phone);
  await show(phone, "settings-phone");
  await show(colleague, "settings-agents");

  // It holds an access for almost an hour, and ends at its next request.
  const client = await mine.connect();
  const ask = { name: "block_list", arguments: { workspace: "North" } };
  assert(!(await client.callTool(ask)).isError);
  await button(phone, "Disconnect Claude Code").tap();
  const question = phone.getByRole("alertdialog", { name: /^Disconnect Claude Code/ });
  await question.getByRole("button", { name: "Cancel" }).tap();
  assert(!(await client.callTool(ask)).isError);
  await button(phone, "Disconnect Claude Code").tap();
  await show(phone, "disconnect");
  await question.getByRole("button", { name: "Disconnect", exact: true }).tap();
  await phone.getByText("No agent is connected.").waitFor();
  await assert.rejects(client.callTool(ask));
  await step(start, "to do");
  // Nobody else’s is touched, and one that ends itself is gone from the list as well.
  const still = await theirs.connect();
  assert.equal(await agents(colleague).count(), 1);
  await still.callTool({ name: "agent_disconnect", arguments: { agent: "Codex of Bea" } });
  await colleague.getByText("No agent is connected.").waitFor();

  // Nothing in the cloud gets here, which only matters to whoever has such an agent.
  const cloud = colleague.getByText(/in the cloud/);
  assert.equal(await cloud.count(), 0);
  await other(colleague);
  assert.equal(await code(colleague, "Address").textContent(), `${url}/mcp`);
  await cloud.getByText(/can’t reach this machine\.$/).waitFor();
  await Promise.all([start, phone, colleague].map((page) => page.context().close()));
  for (const agent of [mine, theirs]) await agent.close();
  await running.stop();

  // The same through Tailscale, which only those in that network reach.
  const inside = await launch(database, 0, undefined, undefined, {
    ...web,
    SNOWBLOCKS_PUBLIC_ORIGIN: `https://${tailscale}`,
  });
  const proxy = await startHttpsProxy({ [tailscale]: inside.url });
  const names = await startNames(() => proxy.port);
  const away = await open("bea", 1200, `https://${tailscale}/`, names.server);
  await settings(away);
  assert.match((await code(away).textContent())!, new RegExp(` https://${tailscale}/mcp\n`));
  await other(away);
  await away.getByText(/in the cloud.* can’t reach your network\.$/).waitFor();
  await show(away, "settings-tailscale");
  await away.context().close();
  names.close();
  await proxy.close();
  await inside.stop();
}

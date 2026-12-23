// Follows a phone browser through an HTTPS proxy to instances on loopback.
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { request as secureRequest } from "node:https";
import { connect } from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import {
  chromium,
  webkit,
  type BrowserContext,
  type Locator,
  type Page,
  type Request,
} from "playwright";

import {
  claim,
  currentActor,
  freePort,
  issueCode,
  launch,
  post,
  servers,
  sessionCookie,
  setVisible,
  stop,
  workspacePassword,
} from "./support.mts";
import { signIn as signInAs } from "./team.mts";
import { startHttpsProxy } from "../../../scripts/https-proxy.ts";
import { Postgres } from "../../../scripts/postgres.ts";

const webDir = path.resolve("apps/web/dist");
const engine = process.argv.includes("--webkit") ? webkit : chromium;

type Proxy = Awaited<ReturnType<typeof startHttpsProxy>>;
type Running = Awaited<ReturnType<typeof launch>>;

/** One instance behind its own host name, as an operator would configure it. */
class Hosted {
  readonly database: Postgres;
  readonly origin: string;
  #running?: Running;
  #port = 0;
  logs = "";
  constructor(database: Postgres, origin: string) {
    this.database = database;
    this.origin = origin;
  }
  async start(port = this.#port) {
    this.#port = port;
    this.#running = await launch(this.database, port, undefined, undefined, {
      SNOWBLOCKS_PUBLIC_ORIGIN: this.origin,
      SNOWBLOCKS_WEB_DIR: webDir,
    });
  }
  get running() {
    assert(this.#running);
    return this.#running;
  }
  async halt() {
    await this.running.stop();
    this.logs += this.running.logs();
  }
}

/** One stand-in passes on a long answer part by part. The other holds it back to the end. */
async function checkStreaming() {
  let ended = false;
  const upstream = createServer((request, response) => {
    response.writeHead(200, { "content-type": "text/event-stream" }).flushHeaders();
    request.on("close", () => (ended = true));
    void delay(300).then(() => response.write("data: first\n\n"));
    void delay(1500).then(() => {
      if (request.url === "/broken") return response.destroy();
      response.write("data: second\n\n");
      if (request.url === "/ends") response.end();
    });
  }).listen(0, "127.0.0.1");
  await once(upstream, "listening");
  const address = upstream.address();
  assert(address && typeof address !== "string");
  const route = { localhost: `http://127.0.0.1:${String(address.port)}` };
  const streaming = await startHttpsProxy(route);
  const buffering = await startHttpsProxy(route, { buffers: true });
  async function open(pathname: string) {
    const started = Date.now();
    const client = secureRequest({
      ...{ host: "127.0.0.1", port: streaming.port, path: pathname },
      ...{ headers: { host: "localhost" }, rejectUnauthorized: false },
    }).end();
    const [response] = (await once(client, "response")) as [IncomingMessage];
    // The headers arrive before the first event, and each event on its own.
    assert(Date.now() - started < 290, "The proxy held back an open response");
    response.setEncoding("utf8");
    assert.deepEqual(await once(response, "data"), ["data: first\n\n"]);
    assert(Date.now() - started < 1400, "The proxy held back an event");
    return { client, response };
  }
  try {
    const live = await open("/");
    assert.deepEqual(await once(live.response, "data"), ["data: second\n\n"]);
    assert(!ended);
    live.response.on("error", () => {});
    live.client.on("error", () => {}).destroy();
    for (let i = 0; i < 40 && !ended; i++) await delay(25);
    assert(ended, "The server never learned that the client left");
    // An interrupted answer must not look complete.
    const broken = await open("/broken");
    const [error] = (await once(broken.response, "error")) as [NodeJS.ErrnoException];
    assert.equal(error.code, "ECONNRESET");
    const started = Date.now();
    const client = secureRequest({
      ...{ host: "127.0.0.1", port: buffering.port, path: "/ends" },
      ...{ headers: { host: "localhost" }, rejectUnauthorized: false },
    }).end();
    const [whole] = (await once(client, "response")) as [IncomingMessage];
    assert(Date.now() - started > 1400, "This proxy was meant to hold back an answer");
    assert.equal((await whole.toArray()).join(""), "data: first\n\ndata: second\n\n");
  } finally {
    await Promise.all([streaming.close(), buffering.close()]);
    upstream.closeAllConnections();
    upstream.close();
  }
}

/** Resolves synthetic host names for the browser, as private DNS would. */
async function startNames(port: () => number) {
  const server = createServer();
  server.on("connect", (_request, socket) => {
    const target = connect(port(), "127.0.0.1", () => {
      socket.write("HTTP/1.1 200 OK\r\n\r\n");
      target.pipe(socket).pipe(target);
    });
    target.on("error", () => socket.destroy());
    socket.on("error", () => target.destroy());
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  return { server: `http://127.0.0.1:${String(address.port)}`, close: () => server.close() };
}

/** Other machines on the network must find nothing at the instance's port. */
async function checkOnlyLoopback(port: number) {
  const addresses = Object.values(networkInterfaces())
    .flatMap((list) => list ?? [])
    .filter((entry) => entry.family === "IPv4" && !entry.internal);
  for (const { address } of addresses) {
    const socket = connect({ host: address, port, timeout: 1000 });
    const reached = await new Promise<boolean>((resolve) => {
      socket.on("connect", () => resolve(true));
      socket.on("error", () => resolve(false)).on("timeout", () => resolve(false));
    });
    socket.destroy();
    assert(!reached, "The instance listens outside loopback");
  }
}

async function setTheme(page: Page, colorScheme: "dark" | "light") {
  await page.emulateMedia({ colorScheme });
  await page.waitForFunction(
    (dark) => document.documentElement.classList.contains("system-dark") === dark,
    colorScheme === "dark",
  );
}

async function checkPhone(page: Page) {
  for (const colorScheme of ["dark", "light"] as const) {
    await setTheme(page, colorScheme);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  }
}

async function capture(page: Page, name: string) {
  const directory = process.env.SNOWBLOCKS_SCREENSHOTS;
  if (!directory) return;
  for (const colorScheme of ["dark", "light"] as const) {
    await setTheme(page, colorScheme);
    await page.screenshot({
      path: `${directory}/${engine.name()}-${name}-${colorScheme}.png`,
      animations: "disabled",
    });
  }
}

async function claimOnPhone(page: Page, host: Hosted, workspace: string) {
  await page.goto(host.origin);
  await page.getByText("Ready for first setup").waitFor();
  await page.getByText(host.origin, { exact: true }).waitFor();
  const code = page.getByLabel("Setup code");
  await code.tap();
  await code.fill(issueCode(host.database, "phone"));
  await page.keyboard.press("Tab");
  await page.keyboard.type("alex");
  await page.keyboard.press("Tab");
  await page.keyboard.type("alex@example.test");
  await page.keyboard.press("Tab");
  await page.keyboard.type(workspacePassword);
  await checkPhone(page);
  const submit = page.getByRole("button", { name: "Create administrator" });
  await submit.scrollIntoViewIfNeeded();
  await capture(page, "claim-" + workspace);
  await submit.tap();
  await page.getByLabel("Workspace name").fill(workspace);
  await checkPhone(page);
  await page.getByRole("button", { name: "Create workspace" }).tap();
  await heading(page, workspace).waitFor();
  // Nothing on this page may call an address local that others can open.
  await heading(page, "Get started").waitFor();
  assert.equal(await page.getByText(/works only on this computer/).count(), 0);
  await checkPhone(page);
  await capture(page, "start-" + workspace);
  await page.getByRole("button", { name: "Skip setup" }).tap();
  await page.getByRole("alertdialog").getByRole("button", { name: "Skip setup" }).tap();
  await heading(page, "Welcome to " + workspace + ", alex").waitFor();
  return page.url();
}

const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });

async function openSettings(page: Page, scope?: string) {
  await page.getByRole("button", { name: "Open navigation" }).tap();
  await page.getByRole("button", { name: "Settings", exact: true }).tap();
  if (scope) await page.getByRole("button", { name: scope, exact: true }).tap();
}

/** Secure sign-in needs HTTPS in WebKit, so its Team journey runs here. */
async function manageTeam(page: Page, host: Hosted) {
  host.database.sql(readFileSync("apps/server/tests/fixtures/team.sql", "utf8"));
  await openSettings(page, "Workspace");
  await page.getByRole("combobox", { name: "Role of cam" }).tap();
  await page.getByRole("option", { name: "Viewer" }).tap();
  await page.getByText("cam is now a Viewer.").waitFor();
  await checkPhone(page);
  await capture(page, "team-430");
  await page.getByRole("button", { name: "Remove dev", exact: true }).tap();
  const question = page.getByRole("alertdialog", { name: "Remove dev from North?" });
  await question.waitFor();
  await checkPhone(page);
  await capture(page, "team-remove-430");
  await question.getByRole("button", { name: "Remove", exact: true }).tap();
  await page.getByText("dev no longer has access to North.").waitFor();
  assert.equal(
    host.database.sql(`SELECT string_agg(a.username || ' ' || m.role, ', ' ORDER BY a.username)
      FROM memberships m JOIN accounts a ON a.id=m.account_id`),
    "alex owner, cam viewer",
  );
  await page.getByRole("button", { name: "Close settings" }).tap();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
}

/**
 * The link has the address that others can reach, and someone who has no account joins
 * with it from a phone of their own. Returns the secret.
 */
async function inviteNewcomer(page: Page, host: Hosted) {
  await openSettings(page, "Workspace");
  await page.getByText("Whoever has a link can use it, once and within 7 days.").waitFor();
  assert.equal(await page.getByText(/Only this computer can open links/).count(), 0);
  await page.getByRole("button", { name: "Create link" }).tap();
  const link = await page.getByRole("textbox", { name: /^New link for/ }).inputValue();
  assert(link.startsWith(host.origin + "/join#"));
  const secret = link.split(".").at(-1)!;
  // A manager on the host itself gives out the same address.
  const { url } = host.running;
  const { instance_id } = (await (await fetch(url + "/api/readiness")).json()) as {
    instance_id: string;
  };
  const north = await (await signInAs(url, instance_id, "alex")).enter("North");
  const list = (await (await north.send("invitations", north.context)).json()) as {
    join_address: string;
  };
  assert.equal(list.join_address, host.origin + "/join");

  const phone = await openPhone(320, "newcomer");
  try {
    const newcomer = await phone.newPage();
    const asked: string[] = [];
    newcomer.on("request", (r) => asked.push(r.url(), r.headers().referer ?? ""));
    await newcomer.goto(link);
    await heading(newcomer, "Join North").waitFor();
    assert.equal(newcomer.url(), host.origin + "/join");
    await checkPhone(newcomer);
    await capture(newcomer, "join-320");
    await newcomer.getByLabel("Username").fill("erin");
    await newcomer.getByLabel("Email address").fill("erin@example.test");
    await newcomer.getByLabel("Password", { exact: true }).fill(workspacePassword);
    await newcomer.getByRole("button", { name: "Create account and join" }).tap();
    await heading(newcomer, "Welcome to North, erin").waitFor();
    await newcomer.reload();
    await heading(newcomer, "Welcome back, erin").waitFor();
    assert(!asked.join().includes(secret), "The secret was sent in an address");
  } finally {
    await phone.close();
  }
  // The Owner hears of it through the proxy, without a reload.
  await page.getByText("Your new link: Accepted by erin").waitFor();
  await page.getByRole("combobox", { name: "Role of erin" }).waitFor();
  await page.getByRole("button", { name: "Close settings" }).tap();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  return secret;
}

/** Save a block, then find it again from Home, search and a reload. Returns its address. */
async function findBlock(page: Page, home: string) {
  const navigation = page.getByRole("button", { name: "Open navigation" });
  await navigation.tap();
  await page.getByRole("button", { name: "Add a block" }).tap();
  await page.getByLabel("Name", { exact: true }).fill("CRM");
  await page.getByLabel("Web address").fill("crm.example");
  await page.getByRole("button", { name: "Add block", exact: true }).tap();
  await heading(page, "CRM").waitFor();
  const link = page.url();
  await navigation.tap();
  await page
    .getByRole("dialog", { name: "Navigation" })
    .getByRole("button", { name: "Home", exact: true })
    .tap();
  const card = page
    .getByRole("region", { name: "Recently visited" })
    .getByRole("button", { name: "CRM crm.example" });
  await card.waitFor();
  await page.reload();
  await card.waitFor();
  await checkPhone(page);
  await capture(page, "recent-430");
  await page.locator("header").getByRole("button", { name: "Search" }).tap();
  await page.getByRole("combobox").fill("crm");
  await checkPhone(page);
  await capture(page, "search-430");
  await page.getByRole("option", { name: "CRM" }).tap();
  await heading(page, "CRM").waitFor();
  assert.equal(page.url(), link);
  await page.goto(home);
  await heading(page, "Welcome back, alex").waitFor();
  return link;
}

/**
 * A rename from another client reaches the open page without a reload, and so
 * does the quiet answer when nothing happens. Returns the delays in milliseconds.
 * With `kept`, this device opens the page with what it has and reads no list.
 */
async function followLive(page: Page, host: Hosted, link: string, kept: boolean) {
  let lists = 0;
  const count = (request: Request) => {
    if (request.url().endsWith("/blocks")) lists++;
  };
  page.on("request", count);
  const asking = page.waitForRequest((request) => request.url().endsWith("/blocks/changes"));
  await page.goto(link);
  const { workspace } = (await asking).postDataJSON() as { workspace: { workspace_id: string } };
  const listed = await page
    .context()
    .request.post(`${host.origin}/api/workspaces/${workspace.workspace_id}/blocks`, {
      headers: { origin: host.origin },
      data: { workspace, seen: [] },
    });
  type Block = { block_id: string; version: number; name: string };
  type Point = { position: number; mark: string };
  const first = (await listed.json()) as Point & { blocks: Block[] };
  let block = first.blocks[0]!;
  let at: Point = first;
  await heading(page, block.name).waitFor();
  if (kept) assert.equal(lists, 0, "The page read the list again");
  page.off("request", count);
  let loads = 0;
  page.on("load", () => loads++);
  const delays: number[] = [];
  for (const name of ["Deals", "Leads", "Sales", "Clients", "CRM"]) {
    const reply = await page
      .context()
      .request.post(`${host.origin}/api/workspaces/${workspace.workspace_id}/blocks/edit`, {
        headers: { origin: host.origin },
        data: {
          ...{ workspace, operation_id: crypto.randomUUID(), block_id: block.block_id },
          ...{ version: block.version, set: { name } },
          seen: [{ position: at.position, mark: at.mark }],
        },
      });
    assert.equal(reply.status(), 200);
    const change = (await reply.json()) as Point & { block: Block };
    ({ block } = change);
    at = change;
    const saved = performance.now();
    await heading(page, name).waitFor({ timeout: 2000 });
    delays.push(Math.round(performance.now() - saved));
  }
  // Nothing happens for a while. The proxy lets the request wait, and it ends well.
  const quiet = await page.waitForResponse((r) => r.url().endsWith("/blocks/changes"), {
    timeout: 12000,
  });
  assert.equal(quiet.status(), 200);
  assert.deepEqual(((await quiet.json()) as { changes: unknown[] }).changes, []);
  assert.equal(await page.getByText(/may be out of date/).count(), 0);
  assert.equal(loads, 0, "The page was loaded again");
  return delays;
}

/** Whatever goes away, the keyboard stays with what opened it or the page's heading. */
async function keepKeyboard(context: BrowserContext, home: string) {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1200, height: 768 });
  await page.goto(home);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const focused = (what: Locator) => what.and(page.locator(":focus")).waitFor();
  const settings = page.getByRole("dialog", { name: "Settings" });
  // Safari leaves a clicked button without focus.
  await button("Settings").click();
  await settings.waitFor();
  await page.keyboard.press("Escape");
  await focused(button("Settings"));
  await button("alex, account menu").click();
  await page.getByRole("menuitem", { name: "Manage sessions" }).click();
  await settings.waitFor();
  await page.keyboard.press("Escape");
  await settings.waitFor({ state: "hidden" });
  await focused(button("alex, account menu"));

  const search = async (text: string) => {
    await delay(100);
    await page.keyboard.press("Control+k");
    await page.getByRole("combobox").fill(text);
    await page.getByRole("option", { name: text, selected: true }).waitFor();
    await page.keyboard.press("Enter");
  };
  const name = page.getByLabel("Workspace name");
  await search("New workspace");
  await name.waitFor();
  await button("Cancel").click();
  await focused(heading(page, "North"));
  await search("New workspace");
  await name.fill("East");
  await page.keyboard.press("Enter");
  await focused(heading(page, "East"));
  await search("North");
  await focused(heading(page, "North"));
  await page.close();
}

async function checkCookie(context: BrowserContext, host: Hosted, other: Hosted) {
  const cookies = await context.cookies(host.origin);
  assert.equal(cookies.length, 1);
  const cookie = cookies[0]!;
  // A leading dot would share the session with sibling host names.
  assert.equal(cookie.domain, new URL(host.origin).hostname);
  assert.match(cookie.name, /^__Host-snowblocks-/);
  assert.equal(cookie.path, "/");
  assert.equal(cookie.sameSite, "Strict");
  assert(cookie.secure && cookie.httpOnly);
  assert((await context.cookies(other.origin)).every(({ value }) => value !== cookie.value));
  return cookie;
}

/** A page on one instance cannot read or change another one. */
async function checkSeparate(page: Page, other: Hosted) {
  const outcomes = await page.evaluate(async (origin) => {
    const attempt = (path: string, init: RequestInit) =>
      fetch(origin + path, { credentials: "include", ...init }).then(
        (response) => `${response.type} ${String(response.status)}`,
        () => "blocked",
      );
    return Promise.all([
      attempt("/api/readiness", {}),
      attempt("/api/sessions", { method: "POST", body: "{}" }),
      attempt("/api/sessions", {
        method: "POST",
        body: "{}",
        headers: { "content-type": "application/json" },
      }),
    ]);
  }, other.origin);
  assert.deepEqual(outcomes, ["blocked", "blocked", "blocked"]);
}

const databases = [Postgres.disposable(), Postgres.disposable()] as const;
const profiles = mkdtempSync(path.join(tmpdir(), "snowblocks-phone-"));
let proxy: Proxy | undefined;
let context: BrowserContext | undefined;
let names: Awaited<ReturnType<typeof startNames>> | undefined;

let cleaning: Promise<void> | undefined;
/** Runs once, however often it is asked for. */
function cleanup() {
  return (cleaning ??= clean());
}
async function clean() {
  await context?.close().catch(() => {});
  names?.close();
  await proxy?.close();
  await Promise.all([...servers].map(stop));
  for (const database of databases) database.close();
  rmSync(profiles, { recursive: true, force: true });
}
// Keep listening, or a second Ctrl-C would end the cleanup halfway.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
  process.on(signal, () => void cleanup().finally(() => process.exit(1)));

async function openPhone(width: number, profile = "phone") {
  const opened = await engine.launchPersistentContext(path.join(profiles, profile), {
    hasTouch: true,
    isMobile: true,
    // Accepts the throwaway certificate here without trusting it anywhere else.
    ignoreHTTPSErrors: true,
    proxy: { server: names!.server, bypass: "127.0.0.1" },
    viewport: { width, height: width === 320 ? 568 : 860 },
    reducedMotion: "reduce",
  });
  opened.setDefaultTimeout(7000);
  return opened;
}

/** Claims an instance and names two workspaces with one-off credentials. */
async function seed(host: Hosted, workspaces: string[], password: string) {
  const { url } = host.running;
  const { instance_id } = (await (await fetch(url + "/api/readiness")).json()) as {
    instance_id: string;
  };
  const code = issueCode(host.database, "trial");
  const cookie = sessionCookie(await claim(url, { instance_id, username: "alex", password, code }));
  const actor = await currentActor(url, cookie);
  for (const [index, name] of workspaces.entries()) {
    const creation = { creation_id: crypto.randomUUID(), first_setup: !index };
    const created = await post(url, "workspaces/create", { actor, name, ...creation }, cookie);
    assert.equal(created.status, 200);
  }
}

/** Keeps fresh synthetic instances open for a person until Ctrl-C. */
async function trial(origin?: string) {
  const password = crypto.randomUUID();
  const ports = [await freePort(), await freePort()] as const;
  const upstream = (index: 0 | 1) => `http://127.0.0.1:${String(ports[index])}`;
  let hosts: Hosted[];
  if (origin) hosts = [new Hosted(databases[0], origin)];
  else {
    // These names already mean this computer, without any DNS or hosts entry.
    proxy = await startHttpsProxy({
      "north.localhost": upstream(0),
      "south.localhost": upstream(1),
    });
    const { port } = proxy;
    hosts = databases.map(
      (database, index) =>
        new Hosted(database, `https://${index ? "south" : "north"}.localhost:${String(port)}`),
    );
  }
  for (const [index, host] of hosts.entries()) {
    host.database.start();
    await host.start(ports[index]);
    await seed(host, index ? ["South"] : ["North", "East"], password);
  }
  console.log(`
Snowblocks remote trial on synthetic data
  Address  : ${hosts.map((host) => host.origin).join("  and  ")}
  Username : alex
  Password : ${password}`);
  console.log(
    origin
      ? `  Next     : forward ${origin} to ${upstream(0)} and keep the Host header`
      : "  Note     : only this computer can open these, and browsers warn about the throwaway certificate",
  );
  console.log("  Stop     : Ctrl-C deletes both the data and the sessions\n");
  await new Promise(() => setInterval(() => {}, 60_000));
}

try {
  if (process.argv.includes("--trial")) {
    const index = process.argv.indexOf("--origin");
    await trial(index < 0 ? undefined : (process.argv[index + 1] ?? ""));
  }
  await checkStreaming();
  for (const database of databases) database.start();
  const [northPort, southPort] = [await freePort(), await freePort()];
  const routes = {
    "north.snowblocks.test": `http://127.0.0.1:${String(northPort)}`,
    "south.snowblocks.test": `http://127.0.0.1:${String(southPort)}`,
    // Resolves to the same machine, but no instance is configured for it.
    "wrong.snowblocks.test": `http://127.0.0.1:${String(northPort)}`,
  };
  proxy = await startHttpsProxy(routes);
  const { port } = proxy;
  names = await startNames(() => port);
  const origin = (name: string) => `https://${name}.snowblocks.test:${String(port)}`;
  const north = new Hosted(databases[0], origin("north"));
  const south = new Hosted(databases[1], origin("south"));
  await Promise.all([north.start(northPort), south.start(southPort)]);
  for (const checked of [northPort, southPort, port]) await checkOnlyLoopback(checked);

  context = await openPhone(320);
  let page = await context.newPage();
  const home = await claimOnPhone(page, north, "North");
  await capture(page, "home-320");
  const cookie = await checkCookie(context, north, south);
  await openSettings(page, "Snowblocks instance");
  await page.getByText(new URL(north.origin).host, { exact: true }).waitFor();
  assert.equal(await page.getByText(/Only this computer/).count(), 0);

  // The desktop app is sent to the origin it connected to, never another one.
  const target = "/api/client-authorization";
  const remote = await (await context.request.get(north.origin + target)).json();
  assert.equal(remote.authorize_url, north.origin + "/authorize");
  const local = (await (await fetch(north.running.url + target)).json()) as typeof remote;
  assert.equal(local.authorize_url, north.running.url + "/authorize");

  // Closing the browser keeps the session. Reopen the saved address.
  await context.close();
  context = await openPhone(430);
  page = await context.newPage();
  await page.goto(home);
  await heading(page, "Welcome back, alex").waitFor();
  assert.equal(page.url(), home);
  await capture(page, "home-430");

  await manageTeam(page, north);
  const secret = await inviteNewcomer(page, north);
  const link = await findBlock(page, home);

  // The proxy in between may pass answers on at once, or hold them back until they end.
  const shown = {
    streaming: await followLive(page, north, link, false),
    buffering: [] as number[],
  };
  await proxy.close();
  proxy = await startHttpsProxy(routes, { port, buffers: true });
  shown.buffering = await followLive(page, north, link, true);
  await proxy.close();
  proxy = await startHttpsProxy(routes, { port });
  console.log(JSON.stringify({ check: "live-remote", engine: engine.name(), shown_ms: shown }));
  await page.goto(home);
  await heading(page, "Welcome back, alex").waitFor();
  await keepKeyboard(context, home);

  // The same browser signs in to a second instance on its own.
  const second = await context.newPage();
  await claimOnPhone(second, south, "South");
  await checkCookie(context, south, north);
  await checkSeparate(second, north);
  assert.equal((await context.cookies(north.origin))[0]?.value, cookie.value);
  await openSettings(second);
  await second.getByRole("button", { name: "Sign out this device" }).tap();
  await second.getByRole("button", { name: "Sign in", exact: true }).waitFor();
  await page.reload();
  await heading(page, "Welcome back, alex").waitFor();
  assert.equal((await context.cookies(south.origin)).length, 0);

  // Another name for the same machine gets no app, data or hint of the right one.
  const wrong = await second.goto(origin("wrong"));
  assert.equal(wrong?.status(), 421);
  await second.getByText(/isn't set up for this address/).waitFor();
  assert(!(await second.content()).includes("north"));
  await second.close();

  // Leave for another app while the host goes away, then come back.
  await setVisible(page, false);
  await north.halt();
  await setVisible(page, true);
  await page.getByText(/What you see may be out of date/).waitFor();
  await heading(page, "Welcome back, alex").waitFor();
  await checkPhone(page);
  await capture(page, "lost-430");
  const retry = page.getByRole("button", { name: "Retry" });
  await retry.tap();
  await heading(page, "Welcome back, alex").waitFor();
  // Another window says that the account changed. Nothing is shown until that is checked.
  await page.evaluate(() => new BroadcastChannel("snowblocks:account").postMessage("refresh"));
  await page.getByText("Instance unavailable").waitFor();
  await page.getByText(/HTTP 502/).waitFor();
  assert(!(await page.innerText("body")).includes("North"));
  await checkPhone(page);
  await capture(page, "stopped-430");
  await proxy.close();
  await retry.tap();
  await page.getByText(/Could not reach this address/).waitFor();
  await page.setViewportSize({ width: 320, height: 568 });
  await checkPhone(page);
  await capture(page, "unreachable-320");
  proxy = await startHttpsProxy(routes, { port });
  await north.start();
  await retry.focus();
  await page.keyboard.press("Enter");
  await heading(page, "Welcome back, alex").waitFor();
  assert.equal(page.url(), home);

  // Resuming rechecks access before showing the workspace again. The person
  // returns to the block they were sent, whatever their tabs held.
  await page.goto(link);
  await heading(page, "CRM").waitFor();
  await setVisible(page, false);
  north.database.sql("UPDATE sessions SET expires_at = now()");
  await setVisible(page, true);
  await page.getByText("Your session ended. Sign in again.").waitFor();
  assert(!(await page.innerText("body")).includes("North"));
  const signIn = page.getByRole("button", { name: "Sign in", exact: true });
  await signIn.tap();
  await page.getByLabel("Username").fill("alex");
  await page.keyboard.press("Tab");
  await page.keyboard.type(workspacePassword);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await capture(page, "sign-in-320");
  await signIn.tap();
  await heading(page, "CRM").waitFor();
  assert.equal(page.url(), link);
  await page.goto(home);
  await heading(page, "Welcome back, alex").waitFor();
  // Back from another site restores the page the browser kept.
  await page.goto("about:blank");
  await page.goBack();
  await heading(page, "Welcome back, alex").waitFor();

  // The host itself still reaches the instance, and says how far that goes.
  const host = await context.newPage();
  await host.goto(north.running.url);
  await host.getByText("Use your account on this instance.").waitFor();
  assert.equal((await context.cookies(north.running.url)).length, 0);

  const token = cookie.value;
  await Promise.all([north.halt(), south.halt()]);
  const logs = north.logs + south.logs;
  for (const value of [
    token,
    secret,
    workspacePassword,
    "snowblocks.test",
    "crm.example",
    home.split("/").at(-1)!,
  ])
    assert(!logs.includes(value), "Private value in diagnostics");
} finally {
  await cleanup();
}
console.log(
  `Remote checks passed (${engine.name()}). Claim, reopen, resume, separate instances, wrong address, team roles and removal, joining with an invitation, finding a block again, live renames through a streaming and a buffering proxy, and disconnection through HTTPS verified.`,
);

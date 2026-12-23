// Drives the native host against a live instance. Everything here is synthetic
// and lives under one random profile, so cleanup cannot reach a person's data.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, request as forward } from "node:http";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";

import { chromium, type Browser, type BrowserContext } from "playwright";

import { edit, remove } from "./block-edits.mts";
import { add, added, crm, site } from "./blocks.mts";
import { checkConnections, type Tools } from "./connections.mts";
import { deviceOf, record } from "./device.mts";
import { checkElsewhere } from "./elsewhere.mts";
import { inviter } from "./invitations.mts";
import { readAll } from "./converge.mts";
import { rename, settle } from "./rename.mts";
import { rename as renameWorkspace } from "./workspace-name.mts";
import { compareOpening } from "./reopen.mts";
import { capture } from "./station.mts";
import {
  build,
  debugDir,
  freePort,
  launch,
  post,
  servers,
  stop,
  stopPreviews,
  webOrigin,
  workspacePassword,
  type Session,
} from "./support.mts";
import { seedTeam, signIn } from "./team.mts";
import { Postgres } from "../../../scripts/postgres.ts";

assert.equal(process.platform, "darwin", "This check uses the macOS keychain.");
const profile = "trial" + crypto.randomUUID().replaceAll("-", "").slice(0, 12);
const app = process.argv.includes("--app");
/** Names this run's Keychain entries, and the files the real app keeps. */
const identifier = `ai.artheon.snowblocks.${app ? "" : "test."}${profile}`;
const username = "alex";
/** Whether a person has the trial, so that Ctrl-C is how it ends. */
let ready = false;
// Keep listening, or a second Ctrl-C would end the cleanup halfway. Nothing is
// made before this, and nothing more is made once it runs, since it never waits.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
  process.on(signal, () => {
    cleanup();
    if (app) console.log("Desktop trial data removed.");
    process.exit(ready ? 0 : 1);
  });
const base = realpathSync(mkdtempSync(path.join(tmpdir(), "snowblocks-desktop-")));
const [a, b, c] = [Postgres.disposable(), Postgres.disposable(), Postgres.disposable()];
console.log(
  `Databases in ${[a, b, c].map((d) => d.socket).join(" ")}, files in ${base}, profile ${identifier}`,
);

// Stands in for the system browser. It writes down each page it is asked to open,
// and refuses while the file `no-browser` exists.
const links = path.join(base, "links");
const noBrowser = path.join(base, "no-browser");
const program = path.join(base, "browser");
writeFileSync(links, "");
writeFileSync(
  program,
  `#!/bin/sh\n[ -e '${noBrowser}' ] && exit 1\nprintf '%s\\n' "$1" >> '${links}'\n`,
);
chmodSync(program, 0o700);
const opened = () => readFileSync(links, "utf8").split("\n").filter(Boolean);

type Reply = {
  status: number;
  content_type: string | null;
  request_id: string | null;
  body: string;
};
type Started = { id: string; check: string };
type Connection = { id: string; address: string; instance: string | null };
type Chosen = { result: "connected" | "known"; connection: Connection };

/** One run of the native host. Starting another one is a relaunch. */
class Host {
  output = "";
  #next = 0;
  readonly #child;
  readonly #waiting = new Map<number, (line: { value: unknown; error?: string }) => void>();

  constructor(folder = "config") {
    this.#child = spawn(path.join(debugDir, "examples/host"), [path.join(base, folder)], {
      env: {
        ...process.env,
        SNOWBLOCKS_DESKTOP_PROFILE: profile,
        SNOWBLOCKS_DESKTOP_BROWSER: program,
      },
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.#child.stderr.on("data", (chunk: Buffer) => (this.output += chunk.toString()));
    createInterface({ input: this.#child.stdout }).on("line", (line) => {
      this.output += line;
      const message = JSON.parse(line) as { id: number; value: unknown; error?: string };
      this.#waiting.get(message.id)?.(message);
    });
  }
  async call<T>(op: string, args: Record<string, unknown> = {}) {
    const id = ++this.#next;
    const answer = new Promise<{ value: unknown; error?: string }>((resolve) =>
      this.#waiting.set(id, resolve),
    );
    this.#child.stdin.write(JSON.stringify({ ...args, id, op }) + "\n");
    const late = delay(20000, undefined, { ref: false }).then(() =>
      assert.fail(`The host did not answer ${op}`),
    );
    const { value, error } = await Promise.race([answer, late]);
    if (error) throw new Error(error);
    return value as T;
  }
  known() {
    return this.call<{ connections: Connection[]; current: string | null }>("connections");
  }
  /** Connect to an address. An instance it knows at another one is said to have moved. */
  async to(address: string) {
    const { result, connection } = await this.call<Chosen>("connect", { address });
    if (result === "connected") return connection.id;
    const moved = await this.call<Chosen>("connect", { address, moved: connection.id });
    return moved.connection.id;
  }
  async request(connection: string, pathname: string, body?: unknown) {
    const reply = await this.call<Reply>("request", {
      connection,
      method: body ? "POST" : "GET",
      path: pathname,
      body: body ? JSON.stringify(body) : null,
    });
    return { status: reply.status, data: reply.body ? JSON.parse(reply.body) : null };
  }
  async status(connection: string) {
    return (await this.request(connection, "/api/readiness")).data.status as string;
  }
  quit() {
    this.#child.kill();
  }
}

function keychain(command: string, account?: string) {
  // A process group of its own, so that Ctrl-C cannot cut the cleanup short.
  const options = { stdio: "ignore", detached: true } as const;
  return (
    spawnSync("security", [command, "-s", identifier, ...(account ? ["-a", account] : [])], options)
      .status === 0
  );
}
const savedCredentials = () => keychain("find-generic-password");

/** A claimed instance with the shared synthetic team, and its web client for approvals. */
async function instance(database: Postgres) {
  const webPort = await freePort();
  const { running, instance_id } = await seedTeam(database, "desktop-" + String(webPort), webPort);
  const origin = await webOrigin("127.0.0.1", running.url, webPort);
  return {
    running,
    origin,
    instance_id,
    webPort,
    ...(await signIn(running.url, instance_id, username)),
  };
}

/**
 * Reaches the instance through a proxy that merges repeated slashes, as some do.
 * The first answer to a sign-in code is held back until `release`, or never comes.
 */
async function proxied(target: string, first: "held" | "lost") {
  let arrived = () => {};
  let release = () => {};
  const issued = new Promise<void>((resolve) => (arrived = resolve));
  const held = new Promise<void>((resolve) => (release = resolve));
  const asked: string[] = [];
  const server = createServer((incoming, outgoing) => {
    const { method, headers } = incoming;
    const url = incoming.url!.replaceAll(/\/{2,}/g, "/");
    asked.push(url);
    const upstream = forward(target + url, { method, headers }, (reply) => {
      const send = () => {
        outgoing.writeHead(reply.statusCode!, reply.headers);
        reply.pipe(outgoing);
      };
      if (!url.endsWith("/exchange") || asked.filter((other) => other === url).length > 1)
        return send();
      arrived();
      if (first === "lost") outgoing.destroy();
      else void held.then(send);
    });
    upstream.on("error", () => outgoing.destroy());
    incoming.pipe(upstream);
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  return {
    address: `http://127.0.0.1:${address.port}`,
    asked,
    issued,
    release,
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}

async function approve(context: BrowserContext, started: Started) {
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(opened().at(-1)!);
  const allow = page.getByRole("button", { name: "Allow" });
  const signIn = page.getByRole("button", { name: "Sign in", exact: true });
  await allow.or(signIn).waitFor();
  if (await signIn.isVisible()) {
    await page.getByLabel("Username").fill(username);
    await page.getByLabel("Password", { exact: true }).fill(workspacePassword);
    await signIn.click();
  }
  await page.getByText(started.check, { exact: true }).waitFor();
  return { page, allow };
}

/** Sign the host in at `address` with a browser that approves. */
async function connect(host: Host, browser: Browser, address: string) {
  const connection = await host.to(address);
  const started = await host.call<Started>("begin", { connection });
  const context = await browser.newContext();
  const { page, allow } = await approve(context, started);
  await allow.click();
  await page.getByText("You’re signed in").waitFor();
  assert.equal(await host.call("finish", { attempt: started.id }), "connected");
  await context.close();
  return connection;
}

/**
 * The app's own interface, talking to the real host as its webview does. Only
 * the window is missing.
 */
async function openApp(
  context: BrowserContext,
  address: string,
  host: () => Pick<Host, "call">,
  seen: (args: Record<string, unknown>, reply: Reply) => void = () => {},
) {
  const commands: Record<string, string> = {
    begin_sign_in: "begin",
    cancel_sign_in: "cancel",
    finish_sign_in: "finish",
    select_connection: "select",
    trust_instance: "trust",
    forget_connection: "forget",
  };
  await context.exposeFunction(
    "askHost",
    async (command: string, { id, ...args }: Record<string, unknown> = {}) => {
      try {
        const op = commands[command] ?? command;
        const value = await host().call(op, { ...args, attempt: id });
        if (op === "request") seen(args, value as Reply);
        return { value };
      } catch (error) {
        return { error: (error as Error).message };
      }
    },
  );
  await context.addInitScript(() => {
    type Answer = { value?: unknown; error?: string };
    type Ask = (command: string, args: unknown) => Promise<Answer>;
    const invoke = async (command: string, args: unknown) => {
      const answer = await (globalThis as unknown as { askHost: Ask }).askHost(command, args);
      // Tauri rejects with the host's plain error code.
      // oxlint-disable-next-line typescript/only-throw-error
      if (answer.error) throw answer.error;
      return answer.value;
    };
    Object.assign(globalThis, {
      __SNOWBLOCKS_DESKTOP__: "macos",
      __TAURI_INTERNALS__: { invoke },
    });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(address);
  return page;
}

function response(reply: Reply) {
  const headers = new Headers({ "content-type": reply.content_type ?? "" });
  if (reply.request_id) headers.set("x-request-id", reply.request_id);
  return new Response(reply.body, { status: reply.status, headers });
}

const wide = { viewport: { width: 1200, height: 768 }, reducedMotion: "reduce" } as const;

/** Only choosing Open leaves the app, and the person hears about it when nothing opens. */
async function checkOpening(
  database: Postgres,
  first: Awaited<ReturnType<typeof instance>>,
  browser: Browser,
  host: () => Host,
  relaunch: () => void,
) {
  const outside = await site();
  const north = await first.enter("North");
  const { block } = await added(await add(north, { ...crm, destination: outside.url }));
  const context = await browser.newContext(wide);
  const page = await openApp(context, first.origin, host);
  const before = opened();
  const heading = (name: string) => page.getByRole("heading", { name, exact: true }).waitFor();
  await heading("Welcome back, " + username);
  await page.getByRole("button", { name: /^CRM, opens .+ outside Snowblocks$/ }).click();
  await heading("CRM");
  const link = page.getByRole("link", { name: "Open CRM" });
  const alert = page.getByRole("alert");

  writeFileSync(noBrowser, "");
  await link.press("Enter");
  await alert.getByText(/Could not open your browser/).waitFor();
  assert(await link.evaluate((el) => el === document.activeElement), "Trying again takes one key");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await capture(page, "desktop-open-failed-" + colorScheme);
  }
  assert.deepEqual(opened(), before);
  rmSync(noBrowser);
  await link.press("Enter");
  for (let i = 0; opened().length === before.length; i++) {
    assert(i < 100, "The browser was never asked");
    await delay(50);
  }
  await alert.waitFor({ state: "detached" });
  assert.deepEqual(opened(), [...before, outside.url]);

  // The app stays where it was, and a relaunch restores the place without opening it.
  await heading("CRM");
  assert.equal(context.pages().length, 1);
  relaunch();
  await page.reload();
  await heading("CRM");
  await page.getByRole("tab", { name: "CRM", selected: true }).waitFor();
  // The host checks the address itself, whatever the page asks for.
  for (const url of ["file:///etc/passwd", "javascript:alert(1)", "https://a:b@crm.example/"])
    await assert.rejects(host().call("open_page", { url }), /blocked/);
  assert.deepEqual(opened(), [...before, outside.url]);
  const saved = await (await north.send("blocks", { workspace: north.context })).json();
  assert.deepEqual((saved as { blocks: unknown[] }).blocks, [block]);

  // The instance answers but cannot say who it is, so it gets no session. That is
  // no sign-out, and a form keeps what someone typed.
  const field = page.getByLabel("Name", { exact: true });
  await page.getByRole("button", { name: "Edit", exact: true }).press("Enter");
  await field.fill("Customers");
  database.sql("ALTER TABLE installation RENAME TO unreadable");
  await field.press("Enter");
  await page.getByText(/Could not confirm that your changes were saved/).waitFor();
  await capture(page, "desktop-unavailable");
  // The app checks on its own too, and may not take that for a sign-out.
  await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
  await delay(300);
  assert.equal(await field.inputValue(), "Customers");
  database.sql("ALTER TABLE unreadable RENAME TO installation");
  await page.getByRole("button", { name: "Try again", exact: true }).press("Enter");
  await heading("Customers");

  // The workspace gets another name in the app, and then from a browser elsewhere.
  const press = (name: string) =>
    page.getByRole("button", { name, exact: true }).first().press("Enter");
  for (const name of ["Settings", "Workspace", "Rename"]) await press(name);
  await page.getByLabel("Workspace name").fill("Harbour");
  await page.getByLabel("Workspace name").press("Enter");
  await page.getByLabel("Workspace name").waitFor({ state: "hidden" });
  const { workspace } = await readAll(north);
  assert.equal(workspace.name, "Harbour");
  assert.equal((await renameWorkspace(north, "North", workspace.version)).status, 200);
  await page.getByRole("definition").getByText("North", { exact: true }).waitFor();
  await press("Close settings");
  await page.getByRole("button", { name: /^North.*Switch workspace$/ }).waitFor();
  const [connection] = (await host().known()).connections;
  assert.equal(await host().status(connection!.id), "signed_in");
  await context.close();
  outside.close();
}

/** Alex renames in a browser, and the app shows it through the host's own requests. */
async function checkLive(
  first: Awaited<ReturnType<typeof instance>>,
  browser: Browser,
  host: () => Host,
) {
  const north = await first.enter("North");
  let { block } = await added(await add(north, { ...crm, name: "Live" }));
  const context = await browser.newContext(wide);
  const asked: string[] = [];
  // What the page itself could reach. The app's own files come from the web server.
  context.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/")) asked.push(request.url());
  });
  const followed: number[] = [];
  const page = await openApp(context, first.origin, host, ({ path: pathname }, reply) => {
    if (String(pathname).endsWith("/blocks/changes")) followed.push(reply.status);
  });
  const tile = (name: string) =>
    page.getByRole("button", { name: `${name}, opens crm.example outside Snowblocks` });
  await tile("Live").waitFor();
  const delays: number[] = [];
  for (let i = 0; i < 10; i++) {
    const name = `Live ${String(i)}`;
    ({ block } = await added(await edit(north, block, { name })));
    const saved = performance.now();
    await tile(name).waitFor({ timeout: 2000 });
    delays.push(Math.round(performance.now() - saved));
  }
  // The host waits longer than a quiet request takes.
  const heard = followed.length;
  for (let i = 0; followed.length === heard; i++) {
    assert(i < 120, "The quiet request never ended");
    await delay(100);
  }
  assert(followed.length > delays.length);
  assert(followed.every((status) => status === 200));
  assert.equal(await page.getByText(/out of date/).count(), 0);
  assert.deepEqual(asked, [], "The page went around the host");
  await context.close();
  assert.equal((await remove(north, block)).status, 200);
  console.log(JSON.stringify({ check: "live-desktop", shown_ms: delays }));
}

/**
 * The app is closed and opened again through the real host. Returns what to check once
 * its session has ended while it was closed.
 */
async function checkReopening(
  first: Awaited<ReturnType<typeof instance>>,
  browser: Browser,
  host: () => Host,
) {
  const north = await first.enter("North");
  const context = await browser.newContext(wide);
  let requests: string[] = [];
  let bytes = 0;
  let lag = 0;
  const lagging = {
    call: async <T,>(op: string, args?: Record<string, unknown>) => {
      if (op === "request") await delay(lag);
      return host().call<T>(op, args);
    },
  };
  const page = await openApp(
    context,
    first.origin,
    () => lagging,
    ({ path: pathname }, reply) => {
      requests.push(String(pathname));
      bytes += reply.body.length;
    },
  );
  await page.getByRole("heading", { name: "Welcome back, " + username }).waitFor();
  const blocks: Awaited<ReturnType<typeof added>>["block"][] = [];
  const workspace = north.context.workspace_id;
  for (const size of [10, 500]) {
    while (blocks.length < size) {
      const name = `Block ${String(blocks.length)}`;
      blocks.push((await added(await add(north, { ...crm, name }))).block);
    }
    const { layout } = (await (
      await north.send("blocks", { workspace: north.context })
    ).json()) as { layout: { entries: unknown[] } };
    const link = `${first.origin}/instances/${first.instance_id}/workspaces/${workspace}?page=block-${blocks[0]!.block_id}`;
    assert.deepEqual(layout.entries, []);
    for (const round_trip of [0, 100]) {
      lag = round_trip;
      const { sequence, ...result } = await compareOpening(
        ...[context, link, first.origin, size],
        () => {
          const all = { requests, bytes };
          requests = [];
          bytes = 0;
          return all;
        },
        undefined,
        3,
      );
      if (process.env.SNOWBLOCKS_SEQUENCE) console.log(JSON.stringify(sequence));
      console.log(
        JSON.stringify({ check: "opening-desktop", blocks: size, round_trip, ...result }),
      );
      assert.deepEqual([result.cold.lists, result.warm.lists], [1, 0]);
    }
  }
  lag = 0;
  for (const block of blocks) assert.equal((await remove(north, block)).status, 200);
  await page.close();
  return async () => {
    const device = await deviceOf(context, first.origin);
    assert((await device.everything()).includes("Block 0"), "Nothing was kept");
    const back = await context.newPage();
    const frames = await record(back);
    await back.goto(first.origin);
    await back.getByRole("button", { name: /Sign in/ }).waitFor();
    assert(!(await frames()).join().includes("Block 0"), "The app showed what was kept");
    await delay(300);
    assert.deepEqual(await device.found(), []);
    await context.close();
  };
}

/** An invitation link with a secret that nobody may hear of. */
const linked = (at: string, instance: string, secret: string) => `${at}/join#${instance}.${secret}`;

/** The app went on at this address, and starts there next time. */
async function showing(host: Host, address: string) {
  const { connections, current } = await host.known();
  assert.equal(connections.find((c) => c.id === current)?.address, address);
}

/** The first start: three ways in, and an invitation that says itself where to connect. */
async function checkArriving(
  first: Awaited<ReturnType<typeof instance>>,
  browser: Browser,
  host: () => Host,
) {
  const context = await browser.newContext({ ...wide, colorScheme: "dark" });
  const page = await openApp(context, first.origin, host);
  const button = (name: string | RegExp) => page.getByRole("button", { name });
  const heading = (name: string) => page.getByRole("heading", { name, exact: true }).waitFor();
  await heading("Welcome to Snowblocks");
  await capture(page, "desktop-ways-dark");
  await button(/^Create a workspace/).click();
  await page.getByText(/computer that is always on/).waitFor();
  await capture(page, "desktop-create-dark");
  await page.emulateMedia({ colorScheme: "light" });
  await capture(page, "desktop-create-light");
  await button("Back").press("Enter");
  await button(/^Create a workspace/)
    .and(page.locator(":focus"))
    .waitFor();
  await capture(page, "desktop-ways-light");
  await button(/^Join a workspace/).click();
  const secret = randomBytes(16).toString("hex");
  const field = page.getByLabel("Invitation link");
  await field.fill(linked(first.origin, first.instance_id, secret));
  await capture(page, "desktop-join-first");
  await field.press("Enter");
  await heading("Sign in to see your invitation");
  await showing(host(), first.origin);
  assert(!(host().output + first.running.logs() + page.url()).includes(secret));
  await context.close();
}

/** From one instance to another with a link: the first hears nothing, the next only its address. */
async function checkMovingOn(
  first: Awaited<ReturnType<typeof instance>>,
  second: Awaited<ReturnType<typeof instance>>,
  browser: Browser,
  host: () => Host,
) {
  const context = await browser.newContext(wide);
  const sent: string[] = [];
  const page = await openApp(context, first.origin + "/join", host, (args) =>
    sent.push(JSON.stringify(args)),
  );
  const secret = randomBytes(16).toString("hex");
  const field = page.getByLabel("Invitation link");
  await field.fill(linked(second.origin, second.instance_id, secret));
  await field.press("Enter");
  await page
    .getByRole("button", { name: "Connect to " + new URL(second.origin).host })
    .press("Enter");
  await page.getByRole("heading", { name: "Sign in to see your invitation" }).waitFor();
  await showing(host(), second.origin);
  assert(!(sent.join() + first.running.logs() + second.running.logs()).includes(secret));
  await context.close();
}

/** A pasted link works in the app for its own instance, and one of another is explained. */
async function checkJoining(
  database: Postgres,
  first: Awaited<ReturnType<typeof instance>>,
  browser: Browser,
  host: () => Host,
) {
  database.sql(`WITH dev AS (SELECT id FROM accounts WHERE username = 'dev'),
    east AS (INSERT INTO workspaces (name, created_by, creation_id, first_setup)
      SELECT 'East', id, gen_random_uuid(), false FROM dev RETURNING id)
    INSERT INTO memberships (workspace_id, account_id, role)
    SELECT east.id, dev.id, 'owner' FROM east, dev`);
  const dev = await signIn(first.running.url, first.instance_id, "dev");
  const { secret } = await inviter(await dev.enter("East")).link("viewer");
  const link = (instance: string) => `${first.origin}/join#${instance}.${secret}`;
  const context = await browser.newContext(wide);
  const asked: string[] = [];
  const page = await openApp(context, first.origin, host, ({ path: pathname }) => {
    if (String(pathname).startsWith("/api/invitations/")) asked.push(String(pathname));
  });
  const button = (name: string | RegExp) => page.getByRole("button", { name });
  const heading = (name: string) => page.getByRole("heading", { name, exact: true }).waitFor();
  await button(/Switch workspace/).click();
  await page.getByRole("menuitem", { name: "Join a workspace" }).click();
  const paste = page.getByLabel("Invitation link");
  await paste.fill(link(crypto.randomUUID()));
  await paste.press("Enter");
  await heading("This invitation is for another Snowblocks");
  await button("Connect to " + new URL(first.origin).host).waitFor();
  await capture(page, "desktop-join-elsewhere");
  assert.deepEqual(asked, [], "The secret went to an instance it is not for");
  // The app has no Back button. The page itself leads to another link, and out.
  await button("Use another link").press("Enter");
  await paste.fill(link(first.instance_id));
  await paste.press("Enter");
  await heading("Join East");
  await page.getByText("Signed in as " + username).waitFor();
  await button("Use another account").waitFor();
  await page.getByRole("link", { name: "Back to Snowblocks" }).click();
  await button(/Switch workspace/).click();
  await page.getByRole("menuitem", { name: "Join a workspace" }).click();
  await paste.fill(link(first.instance_id));
  await paste.press("Enter");
  await heading("Join East");
  await capture(page, "desktop-join");
  await button("Join as " + username).press("Enter");
  await heading("East");
  assert.equal(asked.at(-1), "/api/invitations/accept");
  // Only a browser may get a session with an invitation.
  const [connection] = (await host().known()).connections;
  await assert.rejects(
    host().request(connection!.id, "/api/invitations/join", {
      ...{ instance_id: first.instance_id, secret, form: secret },
      ...{ username: "erin", email: "erin@example.test", password: workspacePassword },
    }),
    /block/,
  );
  assert(!(await page.content()).includes(secret));
  assert(!(host().output + first.running.logs()).includes(secret));
  await context.close();
}

/** Rename in the app on this host and follow it to a browser. */
async function checkRename(database: Postgres, browser: Browser) {
  const host = new Host();
  const context = await browser.newContext(wide);
  try {
    const webPort = await freePort();
    const report = await rename(database, browser, {
      webPort,
      programs: { host: "examples/host" },
      connect: async ({ url, record }) => {
        const connection = await connect(host, browser, url);
        const ask = (method: string, pathname: string, body: string) =>
          host.call<Reply>("request", { connection, method, path: pathname, body });
        return {
          send: async (request) =>
            response(
              await ask(request.method, new URL(request.url).pathname, await request.text()),
            ),
          rename: async (link, from, to) => {
            const page = await openApp(
              context,
              link,
              () => host,
              ({ method, path: pathname }, reply) =>
                record(String(method), url + String(pathname), response(reply)),
            );
            await page.getByRole("heading", { name: from, exact: true }).waitFor();
            await page.getByRole("button", { name: "Edit", exact: true }).press("Enter");
            const field = page.getByLabel("Name", { exact: true });
            await field.fill(to);
            await field.press("Enter");
            await page.getByRole("dialog").waitFor({ state: "hidden" });
            await page.getByRole("heading", { name: to, exact: true }).waitFor();
            await page.close();
          },
        };
      },
    });
    settle(report);
    assert.match(String((report.build as { host?: string }).host), /^[0-9a-f]{12}$/);
    assert.equal(report.clients.owner, "desktop");
  } finally {
    await context.close();
    host.quit();
  }
}

async function check(a: Postgres, b: Postgres) {
  const first = await instance(a);
  const address = first.running.url;
  const browser = await chromium.launch();
  let host = new Host();
  try {
    const context = await browser.newContext();
    assert.deepEqual(await host.known(), { connections: [], current: null });
    await checkArriving(first, browser, () => host);
    await assert.rejects(host.call("connect", { address: "http://example.test" }), /insecure/);
    let connection = await host.to(address);
    assert.equal(await host.status(connection), "claimed");

    // Declining and cancelling leave nothing behind, and a retry works.
    const declined = await host.call<Started>("begin", { connection });
    const refusal = await approve(context, declined);
    await refusal.page.getByRole("button", { name: "Cancel" }).click();
    await refusal.page.getByText("Sign-in cancelled").waitFor();
    assert.equal(await host.call("finish", { attempt: declined.id }), "denied");
    const cancelled = await host.call<Started>("begin", { connection });
    const ending = host.call("finish", { attempt: cancelled.id });
    await host.call("cancel", { attempt: cancelled.id });
    assert.equal(await ending, "cancelled");
    assert(!savedCredentials());

    // A cancelled sign-in whose session arrives last changes nothing.
    const desktops = async () => {
      const reply = await post(address, "sessions", first.actor, first.cookie);
      return ((await reply.json()) as Session[]).filter(
        (session) => session.device === "Snowblocks desktop on Mac",
      );
    };
    const slow = await proxied(address, "held");
    try {
      connection = await host.to(slow.address);
      const early = await host.call<Started>("begin", { connection });
      const abandoned = await approve(context, early);
      await abandoned.allow.click();
      await Promise.race([
        slow.issued,
        delay(8000, undefined, { ref: false }).then(() => assert.fail("No session was issued")),
      ]);
      const outcome = host.call("finish", { attempt: early.id });
      await host.call("cancel", { attempt: early.id });
      const retry = await host.call<Started>("begin", { connection });
      const approved = await approve(context, retry);
      await approved.allow.click();
      await approved.page.getByText("You’re signed in").waitFor();
      assert.equal(await host.call("finish", { attempt: retry.id }), "connected");
      assert.equal((await desktops()).length, 2);
      slow.release();
      await abandoned.page.getByText("Sign-in cancelled").waitFor();
      assert.equal(await outcome, "cancelled");
      assert.equal(await host.status(connection), "signed_in");
      host.quit();
      host = new Host();
      assert.equal(await host.status(connection), "signed_in");
      // Only the browser may approve an app or trade a code for a session,
      // however the proxy would read the address.
      const before = slow.asked.length;
      for (const operation of ["client-authorization/approve", "client-authorization/exchange"])
        for (const spelled of [`/api//${operation}`, `//api/${operation}`, `/api/./${operation}`])
          await assert.rejects(host.request(connection, spelled, { actor: first.actor }), /block/);
      assert.equal(slow.asked.length, before);
      const [current, ...others] = await desktops();
      assert(current);
      assert.deepEqual(others, [], "The cancelled session must end");
      const signOut = { actor: first.actor, session_id: current.id };
      const reply = await host.request(connection, "/api/sessions/revoke", signOut);
      assert.equal(reply.status, 204);
      assert.equal(await host.status(connection), "claimed");
      assert(!savedCredentials());
    } finally {
      slow.release();
      slow.close();
    }

    // When the session never arrives, the person hears so and none is left behind.
    const losing = await proxied(address, "lost");
    try {
      connection = await host.to(losing.address);
      const lost = await host.call<Started>("begin", { connection });
      const { page, allow } = await approve(context, lost);
      await allow.click();
      assert.equal(await host.call("finish", { attempt: lost.id }), "failed");
      await page.close();
      const exchanges = losing.asked.filter((url) => url.endsWith("/exchange"));
      assert.equal(exchanges.length, 2, "The host asks once more");
      assert.deepEqual(await desktops(), []);
      assert(!savedCredentials());
      connection = await host.to(address);
    } finally {
      losing.close();
    }

    const started = await host.call<Started>("begin", { connection });
    const { page, allow } = await approve(context, started);
    const callback = page.waitForRequest((request) => request.url().includes("/callback"));
    await allow.click();
    await page.getByText("You’re signed in").waitFor();
    assert.equal(await host.call("finish", { attempt: started.id }), "connected");
    assert.equal(await host.status(connection), "signed_in");
    assert(savedCredentials());
    await assert.rejects(fetch((await callback).url()), "A used link must be dead");

    // A relaunch keeps the instance and the session.
    host.quit();
    host = new Host();
    assert.deepEqual(
      (await host.known()).connections.map((c) => c.address),
      [address],
    );
    assert.equal(await host.status(connection), "signed_in");
    const { data } = await host.request(connection, "/api/workspaces", first.actor);
    assert.deepEqual((data.workspaces as { name: string }[]).map((w) => w.name).sort(), [
      "North",
      "South",
    ]);

    await checkLive(first, browser, () => host);
    const ended = await checkReopening(first, browser, () => host);
    await checkOpening(
      a,
      first,
      browser,
      () => host,
      () => {
        host.quit();
        host = new Host();
      },
    );

    await checkJoining(a, first, browser, () => host);

    // Another instance never receives this one's session, and gets one of its own.
    const second = await instance(b);
    await checkMovingOn(first, second, browser, () => host);
    const other = await host.to(second.running.url);
    assert.equal(await host.status(other), "claimed");
    assert.equal(await host.status(connection), "signed_in");
    await host.call("select", { connection });

    // Revoking from the browser ends it here and removes the credential.
    const desktop = await desktops();
    assert.equal(desktop.length, 1, "Only the approved sign-in may leave a session");
    const revoked = await post(
      address,
      "sessions/revoke",
      { actor: first.actor, session_id: desktop[0]!.id },
      first.cookie,
    );
    assert.equal(revoked.status, 204);
    assert.equal(await host.status(connection), "session_ended");
    assert.equal(await host.status(connection), "claimed");
    assert(!savedCredentials());
    await ended();
    host.quit();
    assert.equal((await fetch(address + "/api/health")).status, 200);

    // It names where the instances are, and nothing about who uses them.
    const stored = readFileSync(path.join(base, "config/connections.json"), "utf8");
    assert.deepEqual(JSON.parse(stored), {
      connections: [
        { id: connection, address, instance: first.instance_id },
        { id: other, address: second.running.url, instance: second.instance_id },
      ],
      current: connection,
    });
    const code = new URL((await callback).url()).searchParams.get("code")!;
    assert(!(host.output + first.running.logs()).includes(code));
    await first.running.stop();
    a.reset();
    await checkRename(a, browser);
  } finally {
    host.quit();
    await browser.close();
  }
}

async function several() {
  const browser = await chromium.launch();
  try {
    const tools: Tools<Host> = {
      ...{ browser, instance, openApp, connect },
      start: () => new Host("several"),
      async approve(page) {
        const code = await page.locator("code").innerText();
        const context = await browser.newContext();
        const { allow, page: approval } = await approve(context, { id: "", check: code });
        await allow.click();
        await approval.getByText("You’re signed in").waitFor();
        await context.close();
      },
      vault: (instance, address) => keychain("find-generic-password", `${instance}@${address}`),
    };
    await checkConnections([a, b, c], tools);
    a.reset();
    b.reset();
    await checkElsewhere([a, b], tools);
  } finally {
    await browser.close();
  }
}

/** Processes that name this run's folder: the host or the app, and its browser. */
function ours() {
  const options = { encoding: "utf8", detached: true } as const;
  return spawnSync("ps", ["-Awwo", "pid=,command="], options)
    .stdout.split("\n")
    .filter((line) => line.includes(base))
    .map((line) => Number.parseInt(line, 10));
}

/** Remove everything this run made and nothing else. Doing it twice is harmless. */
function cleanup() {
  const failures: unknown[] = [];
  const attempt = (remove: () => void) => {
    try {
      remove();
    } catch (error) {
      failures.push(error);
    }
  };
  for (const child of servers) child.kill();
  // Until they are gone they could still write what is removed below.
  attempt(() => {
    for (let tries = 0, pids = ours(); pids.length; pids = ours()) {
      assert(tries++ < 100, "A process of this run does not stop");
      for (const pid of pids) {
        try {
          process.kill(pid, "SIGKILL");
        } catch {
          // It has just ended.
        }
      }
    }
  });
  for (const database of [a, b, c])
    attempt(() => {
      database.close();
      assert(!existsSync(database.socket));
    });
  const alone = { stdio: "ignore", detached: true } as const;
  if (app) spawnSync(register, ["-u", bundled], alone);
  attempt(() => {
    while (keychain("delete-generic-password"));
    assert(!savedCredentials());
  });
  const library = path.join(homedir(), "Library");
  // WebKit files this profile's store under the program, by the UUID the app derives.
  const id = createHash("sha256").update(identifier).digest("hex").slice(0, 32);
  const uuid = id.replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
  for (const folder of [
    ...["Application Support", "Caches", "WebKit", "HTTPStorages", "Logs"].map((name) =>
      path.join(library, name, identifier),
    ),
    path.join(library, "WebKit/snowblocks-desktop/WebsiteDataStore", uuid),
    base,
  ])
    attempt(() => rmSync(folder, { recursive: true, force: true }));
  for (const failure of failures) console.error(failure);
  if (failures.length) process.exitCode = 1;
}

const register =
  "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister";

const bundled = path.join(base, "Snowblocks Trial.app");

/** Computer Use and accessibility tools find apps by bundle, not by bare program. */
function bundle() {
  const root = bundled;
  const program = path.join(root, "Contents/MacOS/snowblocks-desktop");
  mkdirSync(path.dirname(program), { recursive: true });
  copyFileSync(path.join(debugDir, "snowblocks-desktop"), program);
  const keys = {
    CFBundleIdentifier: identifier,
    CFBundleName: "Snowblocks Trial",
    CFBundleExecutable: "snowblocks-desktop",
    CFBundlePackageType: "APPL",
    CFBundleShortVersionString: "0.1.0",
  };
  const entries = Object.entries(keys).map(([k, v]) => `<key>${k}</key><string>${v}</string>`);
  // Shows this app in light, whatever the system uses.
  if (process.argv.includes("--light"))
    entries.push("<key>NSRequiresAquaSystemAppearance</key><true/>");
  writeFileSync(
    path.join(root, "Contents/Info.plist"),
    `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>${entries.join("")}<key>NSHighResolutionCapable</key><true/></dict></plist>`,
  );
  assert.equal(spawnSync(register, ["-f", root]).status, 0);
  return program;
}

/**
 * The real app on the same setup, for a person or a native UI driver. Everything
 * it prints before "Ready" is stable, one `label  value` per line.
 */
async function trial(database: Postgres) {
  const live = await instance(database);
  const several = process.argv.includes("--several");
  if (several) b.start();
  const next = several ? await instance(b) : undefined;
  const outside = await site();
  const native = bundle();
  const system = process.argv.includes("--system-browser");
  const context = system
    ? undefined
    : await chromium.launchPersistentContext(path.join(base, "chromium"), {
        headless: process.argv.includes("--headless"),
        // This script must outlive the browser to remove what it created.
        handleSIGINT: false,
        handleSIGTERM: false,
        handleSIGHUP: false,
        viewport: null,
      });
  const env: NodeJS.ProcessEnv = { ...process.env, SNOWBLOCKS_DESKTOP_PROFILE: profile };
  for (const key of ["SNOWBLOCKS_HOST", "SNOWBLOCKS_PORT", "SNOWBLOCKS_API_URL"]) delete env[key];
  if (!system) env.SNOWBLOCKS_DESKTOP_BROWSER = program;
  const { revision, modified, ...programs } = build({ app: "snowblocks-desktop" });
  console.log(
    [
      "",
      "Synthetic desktop trial",
      `  Revision          ${revision}${modified ? " with local changes" : ""}`,
      ...Object.entries(programs).map(([name, digest]) => `  ${name.padEnd(18)}${digest}`),
      `  Instance address  ${live.running.url}`,
      `  Instance ID       ${live.instance_id}`,
      `  Web client        ${live.origin}`,
      ...(next
        ? [
            `  Second instance   ${next.running.url}, also answers at ${next.origin}`,
            `  Second ID         ${next.instance_id}`,
          ]
        : []),
      `  Username          ${username}`,
      `  Password          ${workspacePassword}`,
      "  Teammates         cam edits North and South, bea views South, dev administers North",
      `  Sample app        ${outside.url}`,
      `  Profile           ${identifier}`,
      `  App               ${bundled}`,
      ...(system ? [] : [`  Break browser     touch '${noBrowser}', and delete it to repair`]),
      "Ready",
      "  Relaunch          close the window, then press Enter here (or send SIGUSR2)",
      "  Restart server    type r, then press Enter (or send SIGUSR1)",
      ...(next
        ? [
            "  Stop server       type x, then press Enter. Type r to start it again",
            "  Replace second    type n, then press Enter, for a fresh installation at its address",
          ]
        : []),
      "  Finish            Ctrl-C removes the profile, its credential and the test instance",
      "",
    ].join("\n"),
  );
  let child: ReturnType<typeof spawn> | undefined;
  const open = () => {
    if (child && child.exitCode === null && child.signalCode === null) return;
    child = spawn(native, [], { env, stdio: "inherit" });
    console.log(`Desktop app started, process ${String(child.pid)}`);
  };
  let restart = false;
  let halt = false;
  let renew = false;
  ready = true;
  open();
  process.on("SIGUSR2", open);
  process.on("SIGUSR1", () => (restart = true));
  if (process.stdin.isTTY)
    process.stdin.on("data", (typed) => {
      const command = typed.toString().trim();
      if (command === "r") restart = true;
      else if (next && command === "x") halt = true;
      else if (next && command === "n") renew = true;
      else open();
    });
  let { running } = live;
  let seen = 0;
  if (system)
    process.on("exit", () =>
      console.log("In your own browser, sign out of " + live.origin + " or clear its site data."),
    );
  while (true) {
    const links = opened();
    for (const link of links.slice(seen)) {
      console.log(`Browser page ${String(++seen)} opened`);
      const page = await context!.newPage();
      await page.goto(link).catch(() => console.log("The test browser could not open a link"));
    }
    if (halt) {
      halt = false;
      await running.stop();
      console.log("Server stopped");
    }
    if (renew) {
      renew = false;
      await next!.running.stop();
      b.reset();
      next!.running = await launch(b, next!.running.port, undefined, next!.webPort);
      console.log("The second address serves a fresh installation");
    }
    if (restart) {
      restart = false;
      await running.stop();
      running = await launch(database, running.port, undefined, live.webPort);
      console.log("Server restarted");
    }
    await delay(200);
  }
}

try {
  a.start();
  if (app) await trial(a);
  else {
    b.start();
    // The part about several instances also runs on its own.
    if (!process.argv.includes("--several")) {
      await check(a, b);
      await Promise.all([...servers].map(stop));
      a.reset();
      b.reset();
    }
    c.start();
    await several();
  }
} finally {
  await Promise.all([...servers].map(stop));
  await stopPreviews();
  cleanup();
}
if (process.argv.includes("--several"))
  console.log("Desktop checks passed: several instances at once, and cleanup.");
else
  console.log(
    "Desktop checks passed: the first start, decline, cancel, late and lost replies, approval, relaunch, opening a block, a failed launch, live renames, joining with a pasted link, moving to the instance of a link, an instance that is not ready, refused addresses, instance isolation, revocation, several instances at once, rename in the app seen in a browser and cleanup.",
  );

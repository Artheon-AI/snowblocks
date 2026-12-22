// Drives the native host against a live instance. Everything here is synthetic
// and lives under one random profile, so cleanup cannot reach a person's data.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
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

import { add, added, crm, site } from "./blocks.mts";
import { rename, settle } from "./rename.mts";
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
const base = realpathSync(mkdtempSync(path.join(tmpdir(), "snowblocks-desktop-")));
const username = "alex";
const app = process.argv.includes("--app");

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

/** One run of the native host. Starting another one is a relaunch. */
class Host {
  output = "";
  #next = 0;
  readonly #child = spawn(path.join(debugDir, "examples/host"), [path.join(base, "config")], {
    env: {
      ...process.env,
      SNOWBLOCKS_DESKTOP_PROFILE: profile,
      SNOWBLOCKS_DESKTOP_BROWSER: program,
    },
    stdio: ["pipe", "pipe", "pipe"],
  });
  readonly #waiting = new Map<number, (line: { value: unknown; error?: string }) => void>();

  constructor() {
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
  async request(address: string, pathname: string, body?: unknown) {
    const reply = await this.call<Reply>("request", {
      address,
      method: body ? "POST" : "GET",
      path: pathname,
      body: body ? JSON.stringify(body) : null,
    });
    return { status: reply.status, data: reply.body ? JSON.parse(reply.body) : null };
  }
  async status(address: string) {
    return (await this.request(address, "/api/readiness")).data.status as string;
  }
  quit() {
    this.#child.kill();
  }
}

function savedCredentials(service: string) {
  return (
    spawnSync("security", ["find-generic-password", "-s", service], { stdio: "ignore" }).status ===
    0
  );
}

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

/** Reaches the instance through a connection that holds back the first session it issues. */
async function slowFirstExchange(target: string) {
  let arrived = () => {};
  let release = () => {};
  const issued = new Promise<void>((resolve) => (arrived = resolve));
  const held = new Promise<void>((resolve) => (release = resolve));
  let first = true;
  const server = createServer((incoming, outgoing) => {
    const { method, headers, url } = incoming;
    const upstream = forward(target + url!, { method, headers }, (reply) => {
      const send = () => {
        outgoing.writeHead(reply.statusCode!, reply.headers);
        reply.pipe(outgoing);
      };
      if (!first || !url!.endsWith("/exchange")) return send();
      first = false;
      arrived();
      void held.then(send);
    });
    upstream.on("error", () => outgoing.destroy());
    incoming.pipe(upstream);
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  return {
    address: `http://127.0.0.1:${address.port}`,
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
    await signIn.click();
    await page.getByLabel("Username").fill(username);
    await page.getByLabel("Password", { exact: true }).fill(workspacePassword);
    await signIn.click();
  }
  await page.getByText(started.check, { exact: true }).waitFor();
  return { page, allow };
}

/** Sign the host in at `address` with a browser that approves. */
async function connect(host: Host, browser: Browser, address: string, instance: string) {
  await host.call("connect", { address });
  const started = await host.call<Started>("begin", { instance });
  const context = await browser.newContext();
  const { page, allow } = await approve(context, started);
  await allow.click();
  await page.getByText("You’re signed in").waitFor();
  assert.equal(await host.call("finish", { attempt: started.id }), "connected");
  await context.close();
}

/**
 * The app's own interface, talking to the real host as its webview does. Only
 * the window is missing.
 */
async function openApp(context: BrowserContext, origin: string, host: () => Host) {
  const commands: Record<string, string> = {
    begin_sign_in: "begin",
    cancel_sign_in: "cancel",
    finish_sign_in: "finish",
  };
  await context.exposeFunction(
    "askHost",
    async (command: string, { id, ...args }: Record<string, unknown> = {}) => {
      try {
        const op = commands[command] ?? command;
        return { value: await host().call(op, { ...args, attempt: id }) };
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
  await page.goto(origin);
  return page;
}

/** Only choosing Open leaves the app, and the person hears about it when nothing opens. */
async function checkOpening(
  first: Awaited<ReturnType<typeof instance>>,
  browser: Browser,
  host: () => Host,
  relaunch: () => void,
) {
  const outside = await site();
  const north = await first.enter("North");
  const { block } = await added(await add(north, { ...crm, destination: outside.url }));
  const context = await browser.newContext({
    viewport: { width: 1200, height: 768 },
    reducedMotion: "reduce",
  });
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
  const saved = await (await north.send("blocks", north.context)).json();
  assert.deepEqual((saved as { blocks: unknown[] }).blocks, [block]);
  await context.close();
  outside.close();
}

/** Rename from this host and follow it to a browser. */
async function checkRename(database: Postgres, browser: Browser) {
  const host = new Host();
  const connectDesktop = async ({ url, instance_id }: { url: string; instance_id: string }) => {
    await connect(host, browser, url, instance_id);
    return async (request: Request) => {
      const reply = await host.call<Reply>("request", {
        address: url,
        method: request.method,
        path: new URL(request.url).pathname,
        body: await request.text(),
      });
      const headers = new Headers({ "content-type": reply.content_type ?? "" });
      if (reply.request_id) headers.set("x-request-id", reply.request_id);
      return new Response(reply.body, { status: reply.status, headers });
    };
  };
  try {
    const webPort = await freePort();
    settle(await rename(database, browser, { connect: connectDesktop, webPort }));
  } finally {
    host.quit();
  }
}

async function check(a: Postgres, b: Postgres) {
  const first = await instance(a);
  const address = first.running.url;
  const service = "ai.artheon.snowblocks.test." + profile;
  const browser = await chromium.launch();
  let host = new Host();
  try {
    const context = await browser.newContext();
    assert.deepEqual(await host.call("connection"), { address: null });
    await assert.rejects(host.call("connect", { address: "http://example.test" }), /insecure/);
    assert.equal(await host.call("connect", { address }), address);
    assert.equal(await host.status(address), "claimed");

    // Declining and cancelling leave nothing behind, and a retry works.
    const declined = await host.call<Started>("begin", { instance: first.instance_id });
    const refusal = await approve(context, declined);
    await refusal.page.getByRole("button", { name: "Cancel" }).click();
    await refusal.page.getByText("Sign-in cancelled").waitFor();
    assert.equal(await host.call("finish", { attempt: declined.id }), "denied");
    const cancelled = await host.call<Started>("begin", { instance: first.instance_id });
    const ending = host.call("finish", { attempt: cancelled.id });
    await host.call("cancel", { attempt: cancelled.id });
    assert.equal(await ending, "cancelled");
    assert(!savedCredentials(service));

    // A cancelled sign-in whose session arrives last changes nothing.
    const desktops = async () => {
      const reply = await post(address, "sessions", first.actor, first.cookie);
      return ((await reply.json()) as Session[]).filter(
        (session) => session.device === "Snowblocks desktop on Mac",
      );
    };
    const slow = await slowFirstExchange(address);
    try {
      await host.call("connect", { address: slow.address });
      const early = await host.call<Started>("begin", { instance: first.instance_id });
      const abandoned = await approve(context, early);
      await abandoned.allow.click();
      await Promise.race([
        slow.issued,
        delay(8000, undefined, { ref: false }).then(() => assert.fail("No session was issued")),
      ]);
      const outcome = host.call("finish", { attempt: early.id });
      await host.call("cancel", { attempt: early.id });
      const retry = await host.call<Started>("begin", { instance: first.instance_id });
      const approved = await approve(context, retry);
      await approved.allow.click();
      await approved.page.getByText("You’re signed in").waitFor();
      assert.equal(await host.call("finish", { attempt: retry.id }), "connected");
      assert.equal((await desktops()).length, 2);
      slow.release();
      await abandoned.page.getByText("Sign-in cancelled").waitFor();
      assert.equal(await outcome, "cancelled");
      assert.equal(await host.status(slow.address), "signed_in");
      host.quit();
      host = new Host();
      assert.equal(await host.status(slow.address), "signed_in");
      const [current, ...others] = await desktops();
      assert(current);
      assert.deepEqual(others, [], "The cancelled session must end");
      const signOut = { actor: first.actor, session_id: current.id };
      const reply = await host.request(slow.address, "/api/sessions/revoke", signOut);
      assert.equal(reply.status, 204);
      assert.equal(await host.status(slow.address), "claimed");
      assert(!savedCredentials(service));
      await host.call("connect", { address });
    } finally {
      slow.release();
      slow.close();
    }

    const started = await host.call<Started>("begin", { instance: first.instance_id });
    const { page, allow } = await approve(context, started);
    const callback = page.waitForRequest((request) => request.url().includes("/callback"));
    await allow.click();
    await page.getByText("You’re signed in").waitFor();
    assert.equal(await host.call("finish", { attempt: started.id }), "connected");
    assert.equal(await host.status(address), "signed_in");
    assert(savedCredentials(service));
    await assert.rejects(fetch((await callback).url()), "A used link must be dead");

    // A relaunch keeps the instance and the session.
    host.quit();
    host = new Host();
    assert.deepEqual(await host.call("connection"), { address });
    assert.equal(await host.status(address), "signed_in");
    const { data } = await host.request(address, "/api/workspaces", first.actor);
    assert.deepEqual((data.workspaces as { name: string }[]).map((w) => w.name).sort(), [
      "North",
      "South",
    ]);

    await checkOpening(
      first,
      browser,
      () => host,
      () => {
        host.quit();
        host = new Host();
      },
    );

    // Another instance never receives this one's session.
    const second = await instance(b);
    await assert.rejects(host.request(second.running.url, "/api/readiness"), /moved/);
    await assert.rejects(host.call("begin", { instance: second.instance_id }), /replaced/);
    await host.call("connect", { address: second.running.url });
    assert.equal(await host.status(second.running.url), "claimed");
    await host.call("connect", { address });
    assert.equal(await host.status(address), "signed_in");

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
    assert.equal(await host.status(address), "session_ended");
    assert.equal(await host.status(address), "claimed");
    assert(!savedCredentials(service));
    host.quit();
    assert.equal((await fetch(address + "/api/health")).status, 200);

    const stored = readFileSync(path.join(base, "config/connection.json"), "utf8");
    assert.deepEqual(JSON.parse(stored), { address });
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

/** Remove only what this profile created. */
function cleanProfile(identifier: string) {
  while (
    spawnSync("security", ["delete-generic-password", "-s", identifier], { stdio: "ignore" })
      .status === 0
  );
  assert(!savedCredentials(identifier));
  const library = path.join(homedir(), "Library");
  for (const folder of ["Application Support", "Caches", "WebKit", "HTTPStorages", "Logs"])
    rmSync(path.join(library, folder, identifier), { recursive: true, force: true });
  // WebKit files this profile's store under the program, by the UUID the app derives.
  const id = createHash("sha256").update(identifier).digest("hex").slice(0, 32);
  const uuid = id.replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
  rmSync(path.join(library, "WebKit/snowblocks-desktop/WebsiteDataStore", uuid), {
    recursive: true,
    force: true,
  });
}

const register =
  "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister";

/** Computer Use and accessibility tools find apps by bundle, not by bare program. */
function bundle(identifier: string) {
  const root = path.join(base, "Snowblocks Trial.app");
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
  return { root, program };
}

/**
 * The real app on the same setup, for a person or a native UI driver. Everything
 * it prints before "Ready" is stable, one `label  value` per line.
 */
async function trial(database: Postgres) {
  const identifier = "ai.artheon.snowblocks." + profile;
  const live = await instance(database);
  const outside = await site();
  const native = bundle(identifier);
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
  let done = false;
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.once(signal, () => (done = true));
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
      `  Username          ${username}`,
      `  Password          ${workspacePassword}`,
      "  Teammates         cam edits North and South, bea views South, dev administers North",
      `  Sample app        ${outside.url}`,
      `  Profile           ${identifier}`,
      `  App               ${native.root}`,
      ...(system ? [] : [`  Break browser     touch '${noBrowser}', and delete it to repair`]),
      "Ready",
      "  Relaunch          close the window, then press Enter here (or send SIGUSR2)",
      "  Restart server    type r, then press Enter (or send SIGUSR1)",
      "  Finish            Ctrl-C removes the profile, its credential and the test instance",
      "",
    ].join("\n"),
  );
  let child: ReturnType<typeof spawn> | undefined;
  const open = () => {
    if (child && child.exitCode === null && child.signalCode === null) return;
    child = spawn(native.program, [], { env, stdio: "inherit" });
    console.log(`Desktop app started, process ${String(child.pid)}`);
  };
  let restart = false;
  open();
  process.on("SIGUSR2", open);
  process.on("SIGUSR1", () => (restart = true));
  if (process.stdin.isTTY)
    process.stdin.on("data", (typed) => {
      if (typed.toString().trim() === "r") restart = true;
      else open();
    });
  let { running } = live;
  let seen = 0;
  try {
    while (!done) {
      const links = opened();
      for (const link of links.slice(seen)) {
        console.log(`Browser page ${String(++seen)} opened`);
        const page = await context!.newPage();
        await page.goto(link).catch(() => console.log("The test browser could not open a link"));
      }
      if (restart) {
        restart = false;
        await running.stop();
        running = await launch(database, running.port, undefined, live.webPort);
        console.log("Server restarted");
      }
      await delay(200);
    }
  } finally {
    if (child) await stop(child);
    await context?.close().catch(() => {});
    outside.close();
    process.stdin.pause();
    spawnSync(register, ["-u", native.root]);
    cleanProfile(identifier);
    if (system)
      console.log("In your own browser, sign out of " + live.origin + " or clear its site data.");
  }
}

const a = Postgres.disposable();
const b = Postgres.disposable();
try {
  a.start();
  if (app) await trial(a);
  else {
    b.start();
    await check(a, b);
  }
} finally {
  await Promise.all([...servers].map(stop));
  await stopPreviews();
  for (const database of [a, b]) {
    database.close();
    assert(!existsSync(database.socket));
  }
  cleanProfile("ai.artheon.snowblocks.test." + profile);
  rmSync(base, { recursive: true, force: true });
}
console.log(
  app
    ? "Desktop trial data removed."
    : "Desktop checks passed: decline, cancel, late reply, approval, relaunch, opening a block, a failed launch, instance isolation, revocation, rename seen in a browser and cleanup.",
);

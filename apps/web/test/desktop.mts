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

import { chromium, type BrowserContext } from "playwright";

import {
  claim,
  currentActor,
  debugDir,
  freePort,
  issueCode,
  launch,
  post,
  previews,
  servers,
  sessionCookie,
  stop,
  webOrigin,
  workspacePassword,
  type Session,
} from "./support.mts";
import { Postgres } from "../../../scripts/postgres.ts";

assert.equal(process.platform, "darwin", "This check uses the macOS keychain.");
const profile = "trial" + crypto.randomUUID().replaceAll("-", "").slice(0, 12);
const base = realpathSync(mkdtempSync(path.join(tmpdir(), "snowblocks-desktop-")));
const username = "alex";
const app = process.argv.includes("--app");

type Reply = { status: number; body: string };
type Started = { id: string; check: string };

/** One run of the native host. Starting another one is a relaunch. */
class Host {
  readonly opened: string[] = [];
  output = "";
  #next = 0;
  readonly #child = spawn(path.join(debugDir, "examples/host"), [path.join(base, "config")], {
    env: { ...process.env, SNOWBLOCKS_DESKTOP_PROFILE: profile },
    stdio: ["pipe", "pipe", "pipe"],
  });
  readonly #waiting = new Map<number, (line: { value: unknown; error?: string }) => void>();

  constructor() {
    this.#child.stderr.on("data", (chunk: Buffer) => (this.output += chunk.toString()));
    createInterface({ input: this.#child.stdout }).on("line", (line) => {
      const message = JSON.parse(line) as {
        opened?: string;
        id: number;
        value: unknown;
        error?: string;
      };
      if (message.opened) this.opened.push(message.opened);
      else {
        this.output += line;
        this.#waiting.get(message.id)?.(message);
      }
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

async function instance(database: Postgres) {
  const webPort = await freePort();
  const running = await launch(database, 0, undefined, webPort);
  const origin = await webOrigin("127.0.0.1", running.url, webPort);
  const { instance_id } = (await (await fetch(running.url + "/api/readiness")).json()) as {
    instance_id: string;
  };
  const cookie = sessionCookie(
    await claim(running.url, {
      instance_id,
      username,
      password: workspacePassword,
      code: issueCode(database, "desktop-" + String(webPort)),
    }),
  );
  const actor = await currentActor(running.url, cookie);
  for (const [index, name] of ["North", "South"].entries()) {
    const created = await post(
      running.url,
      "workspaces/create",
      { actor, name, creation_id: crypto.randomUUID(), first_setup: !index },
      cookie,
    );
    assert.equal(created.status, 200);
  }
  return { running, origin, instance_id, cookie, actor };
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

async function approve(context: BrowserContext, host: Host, started: Started) {
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(host.opened.at(-1)!);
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
    const refusal = await approve(context, host, declined);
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
      const abandoned = await approve(context, host, early);
      await abandoned.allow.click();
      await Promise.race([
        slow.issued,
        delay(8000, undefined, { ref: false }).then(() => assert.fail("No session was issued")),
      ]);
      const outcome = host.call("finish", { attempt: early.id });
      await host.call("cancel", { attempt: early.id });
      const retry = await host.call<Started>("begin", { instance: first.instance_id });
      const approved = await approve(context, host, retry);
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
    const { page, allow } = await approve(context, host, started);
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
  writeFileSync(
    path.join(root, "Contents/Info.plist"),
    `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>${entries.join("")}<key>NSHighResolutionCapable</key><true/></dict></plist>`,
  );
  assert.equal(spawnSync(register, ["-f", root]).status, 0);
  return { root, program };
}

async function trial(database: Postgres) {
  const identifier = "ai.artheon.snowblocks." + profile;
  const live = await instance(database);
  const native = bundle(identifier);
  const system = process.argv.includes("--system-browser");
  const links = path.join(base, "links");
  const program = path.join(base, "browser");
  writeFileSync(links, "");
  writeFileSync(program, `#!/bin/sh\nprintf '%s\\n' "$1" >> '${links}'\n`);
  chmodSync(program, 0o700);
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
  console.log(
    [
      "",
      "Synthetic desktop trial",
      `  Instance address  ${live.running.url}`,
      `  Instance ID       ${live.instance_id}`,
      `  Web client        ${live.origin}`,
      `  Username          ${username}`,
      `  Password          ${workspacePassword}`,
      `  Profile           ${identifier}`,
      `  App               ${native.root}`,
      `  Server process    ${String([...servers][0]?.pid)}`,
      "  Relaunch          close the window, then press Enter here (or send SIGUSR2)",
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
  open();
  process.on("SIGUSR2", open);
  if (process.stdin.isTTY) process.stdin.on("data", open);
  let seen = 0;
  try {
    while (!done) {
      const opened = readFileSync(links, "utf8").split("\n").filter(Boolean);
      for (const link of opened.slice(seen)) {
        const page = await context!.newPage();
        await page.goto(link).catch(() => console.log("The test browser could not open a link"));
      }
      seen = opened.length;
      await delay(200);
    }
  } finally {
    if (child) await stop(child);
    await context?.close().catch(() => {});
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
  await Promise.all(previews.map((server) => server.close()));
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
    : "Desktop sign-in passed: decline, cancel, late reply, approval, relaunch, instance isolation, revocation and cleanup.",
);

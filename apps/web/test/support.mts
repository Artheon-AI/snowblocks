import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash, randomInt } from "node:crypto";
import { once } from "node:events";
import { readFileSync, statSync } from "node:fs";
import { createServer as createHttpServer, type RequestListener } from "node:http";
import { connect, createServer } from "node:net";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { LEVEL } from "@snowblocks/api-client";
import { chromium, type Browser, type Page, type Route } from "playwright";
import { preview, type PreviewServer } from "vite";

import type { Postgres } from "../../../scripts/postgres.ts";

function builtHere() {
  const metadata = JSON.parse(
    execFileSync("cargo", ["metadata", "--no-deps", "--format-version", "1"], { encoding: "utf8" }),
  ) as { target_directory: string };
  return path.join(metadata.target_directory, "debug");
}
/** scripts/test-all.ts gives a copy, because Cargo takes a program away for a moment when it builds. */
export const debugDir = process.env.SNOWBLOCKS_PROGRAMS ?? builtHere();
export const binary = path.join(debugDir, "snowblocks-server");

/** What is under test: the source revision and the files these checks run. */
export function build(programs: Record<string, string> = {}) {
  const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
  const digest = (file: string) =>
    createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 12);
  return {
    revision: git("rev-parse", "HEAD"),
    modified: git("status", "--porcelain") !== "",
    server: digest(binary),
    // Names every other file of the web client by its content.
    web: digest("apps/web/dist/index.html"),
    ...Object.fromEntries(
      Object.entries(programs).map(([label, name]) => [label, digest(path.join(debugDir, name))]),
    ),
  };
}

/** Stands where an instance is expected and does with each request what the check needs. */
export async function stand(answer: (...request: Parameters<RequestListener>) => unknown) {
  const server = createHttpServer((request, response) => void answer(request, response)).listen(
    0,
    "127.0.0.1",
  );
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  return {
    url: `http://127.0.0.1:${address.port}`,
    /** Every answer that is on its way breaks off, as when an instance stops. */
    cut: () => server.closeAllConnections(),
    async close() {
      server.close();
      server.closeAllConnections();
      await once(server, "close");
    },
  };
}

/**
 * A port that nobody has, for a server that starts in a moment. It is below the ports that systems
 * hand out by themselves. Any connection could take one of those meanwhile.
 */
export async function freePort() {
  for (let tries = 0; tries < 100; tries++) {
    const port = randomInt(12_000, 32_000);
    const probe = createServer().listen(port, "127.0.0.1");
    const isFree = await once(probe, "listening").then(
      () => true,
      () => false,
    );
    if (!isFree) continue;
    probe.close();
    await once(probe, "close");
    return port;
  }
  throw new Error("No port is free.");
}

export function issueCode(database: Postgres, name: string) {
  const file = path.join(database.socket, name);
  const result = spawnSync(binary, ["--issue-setup-code", file], {
    env: { ...process.env, SNOWBLOCKS_DATABASE_SOCKET: database.socket },
    encoding: "utf8",
  });
  assert.equal(result.status, 0, "Operator could not issue a setup code\n" + result.stderr);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  const code = readFileSync(file, "utf8").trim();
  assert(code.length >= 32);
  assert(!result.stdout.includes(code) && !result.stderr.includes(code));
  return code;
}

export async function identity(url: string) {
  const response = await fetch(url + "/api/readiness");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const data = (await response.json()) as { instance_id: string };
  assert.match(
    data.instance_id,
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
  assert.deepEqual(data, {
    status: "setup_required",
    files: "missing",
    instance_id: data.instance_id,
  });
  return data.instance_id;
}

/** The whole link that opens the first setup, as an installer shows it. */
export const issueLink = (database: Postgres, env: Record<string, string> = {}) =>
  spawnSync(binary, ["--setup-link"], {
    env: {
      ...process.env,
      ...Object.fromEntries(hostingKeys.map((key) => [key, undefined])),
      SNOWBLOCKS_DATABASE_SOCKET: database.socket,
      ...env,
    },
    encoding: "utf8",
  });

export function recover(socket: string, username: string, password: string) {
  const result = spawnSync(binary, ["--recover-admin", username], {
    env: { ...process.env, SNOWBLOCKS_DATABASE_SOCKET: socket },
    input: password + "\n",
    encoding: "utf8",
  });
  assert(!result.stdout.includes(password) && !result.stderr.includes(password));
  return result.status;
}

/** How an instance is set up. What a check leaves out is off, whatever this checkout has. */
export type Hosting = Partial<Record<(typeof hostingKeys)[number], string>>;
const hostingKeys = [
  "SNOWBLOCKS_FILES",
  "SNOWBLOCKS_PUBLIC_ORIGIN",
  "SNOWBLOCKS_WEB_DIR",
  "SNOWBLOCKS_RUNS_IN",
  "SNOWBLOCKS_UPDATE",
  "SNOWBLOCKS_ASK_FOR_UPDATE",
  "SNOWBLOCKS_RELEASES",
  "SNOWBLOCKS_RATES",
] as const;

export const servers = new Set<ReturnType<typeof spawn>>();
export async function launch(
  database: { socket: string | undefined },
  port = 0,
  afterSpawn?: (url: string) => Promise<void>,
  webPort = 5173,
  hosting: Hosting = {},
) {
  const apiPort = port || (await freePort());
  const url = `http://127.0.0.1:${apiPort}`;
  const child = spawn(binary, [], {
    env: {
      ...process.env,
      // Ignore how this checkout is hosted.
      ...Object.fromEntries(hostingKeys.map((key) => [key, undefined])),
      // No check asks the real bank, unless it brings one of its own.
      SNOWBLOCKS_RATES: "off",
      ...hosting,
      SNOWBLOCKS_HOST: "127.0.0.1",
      SNOWBLOCKS_PORT: String(apiPort),
      SNOWBLOCKS_WEB_PORT: String(webPort),
      SNOWBLOCKS_DATABASE_SOCKET: database.socket,
    },
    stdio: "pipe",
  });
  let logs = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8").on("data", (chunk: string) => {
      logs += chunk;
    });
  }
  servers.add(child);
  await afterSpawn?.(url);
  for (let i = 0; i < 400; i++) {
    assert.equal(child.exitCode, null, "Server exited during startup\n" + logs);
    if (
      await fetch(url + "/api/health")
        .then((r) => r.ok)
        .catch(() => false)
    ) {
      const readiness = await fetch(url + "/api/readiness");
      // While an update keeps people out, it says beside that how it is behind the door.
      const { status, database } = (await readiness.json()) as Record<string, string>;
      if (status !== "starting" && database !== "starting")
        return {
          ...{ url, port: apiPort, logs: () => logs, stop: () => stop(child) },
          /** Without letting it finish anything. */
          kill: () => child.kill("SIGKILL"),
        };
    }
    await delay(50);
  }
  throw new Error("Server failed to start");
}

export async function stop(child: ReturnType<typeof spawn>) {
  if (child.exitCode === null && child.signalCode === null) {
    const exit = once(child, "exit");
    child.kill();
    await exit;
  }
  servers.delete(child);
}

/** With an address made from the username, unless the body has one. */
export function claim(
  url: string,
  body: { username?: string; [field: string]: unknown },
  origin = url,
) {
  return fetch(url + "/api/claim", {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ email: addressOf(body.username ?? "nobody"), ...body }),
  });
}

/** As a page of this version sends it. `from` says otherwise. */
export function post(
  url: string,
  operation: string,
  body: unknown,
  cookie = "",
  origin = url,
  from: Record<string, string> = LEVEL,
) {
  return fetch(url + "/api/" + operation, {
    method: "POST",
    headers: { "content-type": "application/json", origin, cookie, ...from },
    body: JSON.stringify(body),
  });
}

export function sessionCookie(response: Response) {
  assert.equal(response.status, 204);
  const cookie = response.headers.get("set-cookie");
  assert(cookie);
  // WebKit keeps neither the prefix nor `Secure` at an address without a certificate.
  assert.match(
    cookie,
    /^snowblocks-[0-9a-f-]{36}=[^;]+; Path=\/; HttpOnly; SameSite=Strict; Max-Age=\d+$/,
  );
  return cookie.split(";")[0]!;
}

export type Session = { id: string; current: boolean; device: string; created_at: string };

export function native(url: string, operation: string, body: unknown, token = "", extra = {}) {
  return fetch(url + "/api/" + operation, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token && { authorization: "Bearer " + token }),
      ...extra,
    },
    body: JSON.stringify(body),
  });
}

/** Somebody who never chose a name, as the instance names them. */
export const unnamed = (username: string) => ({ username, name: username });
export const workspacePassword = "synthetic workspace passphrase";

/** The address of everyone in the fixtures, and of whoever a test signs up. */
export const addressOf = (username: string) => `${username}@example.test`;

export async function currentActor(url: string, cookie: string) {
  const { instance_id, account_id } = (await (
    await fetch(url + "/api/readiness", { headers: { cookie } })
  ).json()) as { instance_id: string; account_id: string };
  return { instance_id, account_id };
}

/** Resolves synthetic host names as DNS would, for a browser or a program that uses this proxy. */
export async function startNames(port: () => number) {
  const server = createHttpServer();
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

const previews: PreviewServer[] = [];

export async function stopPreviews() {
  await Promise.all(previews.splice(0).map((server) => server.close()));
}

export async function webOrigin(hostname: string, api: string, port = 0) {
  port ||= await freePort();
  const server = await preview({
    root: path.resolve("apps/web"),
    configFile: false,
    preview: {
      host: "127.0.0.1",
      port,
      strictPort: true,
      proxy: {
        "/api": {
          target: api,
          changeOrigin: false,
        },
      },
    },
  });
  previews.push(server);
  return `http://${hostname}:${port}`;
}

/**
 * Chromium that always asks Playwright about its requests. Playwright otherwise switches
 * that on with the first route of a page and off after the last. Under load, a request sent
 * a moment after `page.route` sometimes got past it, and a test broke nothing.
 */
export async function launchChromium(): Promise<Browser> {
  const browser = await chromium.launch();
  const open = browser.newContext.bind(browser);
  browser.newContext = async (options) => {
    const context = await open(options);
    await context.route("**/never-requested", (route) => route.abort());
    return context;
  };
  return browser;
}

/**
 * What can become of the next request a page sends to `address`, for tests of lost and late
 * answers. Each case also proves itself: a check that runs before the page could have acted
 * on a late answer passes without the protection it is there for.
 */
export function nextRequest(page: Page, address: string | RegExp) {
  const once = (handle: (route: Route) => Promise<void>) =>
    page.route(address, handle, { times: 1 });
  return {
    /** The request never reaches the instance. */
    neverArrives: () => once((route) => route.abort()),
    /** The instance acts on the request, and its answer is lost. */
    losesReply: () =>
      once(async (route) => {
        const reply = await route.fetch();
        assert(reply.ok(), `The instance refused it with ${String(reply.status())}`);
        await route.abort();
      }),
    /** The instance acts on the request, and its answer waits for `release`. */
    async holdsReply() {
      const acted = Promise.withResolvers<void>();
      const released = Promise.withResolvers<void>();
      const handled = Promise.withResolvers<void>();
      await once(async (route) => {
        const reply = await route.fetch();
        acted.resolve();
        await released.promise;
        // A page that gave up on the request meanwhile has nothing to handle.
        await route.fulfill({ response: reply }).catch(() => {});
        await (await route.request().response())?.finished();
        handled.resolve();
      });
      return {
        /** The instance has acted on it. One that never comes is an error, not a wait without end. */
        get done() {
          const late = Promise.withResolvers<never>();
          const why = `The page never sent ${String(address)}, or nobody answered`;
          const limit = setTimeout(() => late.reject(new Error(why)), 30_000);
          return Promise.race([acted.promise, late.promise]).finally(() => clearTimeout(limit));
        },
        /** Let the answer through, and wait until the page has handled it and drawn the result. */
        async release() {
          released.resolve();
          await handled.promise;
          await page.evaluate(async () => {
            for (let i = 0; i < 2; i++)
              await new Promise((drawn) => requestAnimationFrame(() => setTimeout(drawn)));
          });
        },
      };
    },
  };
}

/** Playwright pages never lose focus, so report the change browsers would. */
export async function setVisible(page: Page, visible: boolean) {
  await page.evaluate(
    (state) => {
      Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
      Object.defineProperty(document, "hidden", { value: state === "hidden", configurable: true });
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
    },
    visible ? "visible" : "hidden",
  );
}

/** Close a visitor's browser. A page always has a request waiting, also one that a test answers. */
export async function leave({
  page,
  context,
}: {
  page: Page;
  context: { close(): Promise<void> };
}) {
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await context.close();
}

/** Run independent cases side by side. `SNOWBLOCKS_CASE` picks some by name. */
export async function inLanes<Case>(
  cases: Record<string, Case>,
  run: (one: Case) => Promise<void>,
  lanes = 4,
) {
  const waiting = Object.entries(cases).filter(([name]) =>
    name.includes(process.env.SNOWBLOCKS_CASE ?? ""),
  );
  const lane = async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const [name, one] = next;
      try {
        await run(one);
      } catch (cause) {
        throw new Error(`Case "${name}" failed`, { cause });
      }
    }
  };
  const outcomes = await Promise.allSettled(Array.from({ length: lanes }, lane));
  const failures = outcomes.flatMap((o) => (o.status === "rejected" ? [o.reason as Error] : []));
  if (failures.length) throw new AggregateError(failures);
}

// A founder with only the desktop app sets up Snowblocks on this machine, looks after it, updates it
// and removes it. The server is the real one, with services of the person who runs this, in a folder and with a
// name of its own.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { connect, createServer, type AddressInfo } from "node:net";
import { networkInterfaces } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import type { Browser, BrowserContext, Page } from "playwright";

import type { Host } from "./connections.mts";
import { debugDir, webOrigin } from "./support.mts";
import { claim } from "../../../scripts/postgres.ts";
import { endLeftOvers, endServices, logIn, ownName } from "../../../scripts/release/launchd.ts";
import { serve } from "../../../scripts/release/serve.ts";

const password = "maple keeps the harbour light";
/** Setting up and stopping take longer than anything else that the app does. */
const patience = { timeout: 30_000 };

type Machine = { condition: string; address: string | null; starts_at_login: boolean };
type Tools = {
  browser: Browser;
  openApp: (context: BrowserContext, address: string, host: () => Host) => Promise<Page>;
  /** One run of the app with these settings in its environment. The next one is a relaunch. */
  start: (env: Record<string, string>) => Host;
  /** Whether the vault has a session for an instance at this address. */
  vault: () => boolean;
};

/** Everything that has to be gone at the end, however this ends. */
const made: (() => void)[] = [];
export function removeMachines() {
  for (const undo of made.splice(0).toReversed()) undo();
}

/** Where the releases are, which can be away or break off in the middle of a file. */
async function releases(work: string) {
  const files = await serve(work, "127.0.0.1");
  let how: "away" | "cut" | "slow" | "good" = "away";
  let newest = "good";
  const server = createHttpServer((request, response) => {
    if (how === "away") return request.socket.destroy();
    void (async () => {
      const answer = await fetch(
        `http://127.0.0.1:${String(files.port)}${request.url!.replace("/good/", `/${newest}/`)}`,
      );
      const content = Buffer.from(await answer.arrayBuffer());
      response.writeHead(answer.status, { "content-length": content.length });
      const large = content.length > 10_000_000;
      if (!large || how === "good") return response.end(content);
      response.write(content.subarray(0, content.length >> 1), () => {
        if (how === "cut") response.destroy();
      });
    })();
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  made.push(() => {
    server.closeAllConnections();
    server.close();
    files.close();
  });
  return {
    url: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/good`,
    are: (next: typeof how) => void (how = next),
    /** From now on a newer version is there, which may be one that does not start. */
    have: (next: "update" | "update-broken") => void (newest = next),
  };
}

/** A home of its own, with something of somebody else where the services go. */
function home() {
  endLeftOvers();
  const top = mkdtempSync("/tmp/snowblocks-");
  claim(top);
  const name = ownName();
  const own = path.join(top, "me");
  const agents = path.join(own, "Library/LaunchAgents");
  mkdirSync(agents, { recursive: true });
  mkdirSync(path.join(own, "Library/Application Support"));
  writeFileSync(path.join(agents, "notes.txt"), "mine");
  const folder = path.join(own, "Library/Application Support", name);
  made.push(() => {
    endServices(name);
    rmSync(top, { recursive: true, force: true });
  });
  /** The program that is installed there, as this person uses it in a terminal. */
  const server = (...args: string[]) => {
    const env = { PATH: "/usr/bin:/bin:/usr/sbin:/sbin", HOME: own, SNOWBLOCKS_OWN_SERVER: name };
    const program = path.join(folder, "programs/current/bin/snowblocks");
    const { stdout } = spawnSync(program, ["server", ...args, "--json"], { env, encoding: "utf8" });
    return JSON.parse(stdout) as { error?: string; starts_with_machine?: boolean };
  };
  return {
    ...{ top, own, agents, folder, server },
    env: { SNOWBLOCKS_OWN_SERVER: name, SNOWBLOCKS_DESKTOP_HOME: own },
    files: () => readdirSync(own, { recursive: true, encoding: "utf8" }).toSorted(),
    /** The version that is installed there. */
    version: () =>
      (
        JSON.parse(readFileSync(path.join(folder, "programs/current/release.json"), "utf8")) as {
          version: string;
        }
      ).version,
    services: () =>
      execFileSync("launchctl", ["list"], { encoding: "utf8" })
        .split("\n")
        .filter((line) => line.includes(name)),
    /** As if an update could not go back, because something else was wrong with the machine. */
    isStuck(version: string) {
      const file = path.join(folder, "settings/update.json");
      const last = JSON.parse(readFileSync(file, "utf8")) as object;
      const message = "Going back did not work.";
      const problem = { error: "not_returned", message, next: "Run snowblocks server update." };
      const stuck = { stage: "stuck", closed: true, from: version, to: "99.0.0", copy: null };
      writeFileSync(`${file}.new`, JSON.stringify({ ...last, ...stuck, problem }));
      renameSync(`${file}.new`, file);
    },
    /** As when they log out and in again. */
    async logInAgain() {
      endServices(name);
      await logIn(agents);
    },
  };
}

/** Fill the disk of the person's folder, which is a small one of its own, and say how to empty it. */
function fullDisk(top: string, folder: string) {
  const image = path.join(top, "disk");
  const hdiutil = (...args: string[]) => execFileSync("hdiutil", args, { stdio: "pipe" });
  hdiutil("create", "-size", "2g", "-type", "SPARSE", "-fs", "HFS+", image);
  mkdirSync(folder, { recursive: true });
  const file = `${image}.sparseimage`;
  hdiutil("attach", "-nobrowse", "-noverify", "-mountpoint", folder, file);
  made.push(() => void hdiutil("detach", "-force", realpathSync(folder)));
  const filler = path.join(folder, "filler");
  execFileSync("mkfile", ["-n", "1900m", filler]);
  return () => rmSync(filler);
}

/** Whether something answers there. */
async function answers(host: string, port: number) {
  const socket = connect({ host, port, timeout: 2000 });
  const open = await Promise.race([
    once(socket, "connect").then(
      () => true,
      () => false,
    ),
    once(socket, "timeout").then(() => false),
  ]);
  socket.destroy();
  return open;
}

export async function checkThisMachine({ browser, openApp, start, vault }: Tools) {
  const place = home();
  const work = path.join(place.top, "work");
  mkdirSync(work);
  const from = await releases(work);
  const env = { ...place.env, SNOWBLOCKS_RELEASES: from.url };
  const before = place.files();
  const full = path.join(place.top, "full");
  const makeRoom = fullDisk(place.top, full);
  let host = start({ ...env, SNOWBLOCKS_DESKTOP_HOME: full });
  const context = await browser.newContext({
    viewport: { width: 1200, height: 768 },
    reducedMotion: "reduce",
  });
  const page = await openApp(
    context,
    // The page asks the app for everything, so nothing has to be behind this.
    await webOrigin("127.0.0.1", "http://127.0.0.1:9"),
    () => host,
  );
  const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
  const titled = (name: string) =>
    page.getByRole("heading", { name, exact: true }).waitFor(patience);
  const says = (text: RegExp) => page.getByRole("alert").getByText(text).waitFor(patience);
  const look = () => host.call<Machine>("look_at_machine");
  const until = async (condition: string) => {
    for (const end = performance.now() + 60_000; (await look()).condition !== condition;)
      if (performance.now() > end) assert.fail(`It is ${JSON.stringify(await look())}`);
      else await delay(200);
  };
  /** Close the app and open it again. */
  async function relaunch() {
    host.quit();
    host = start(env);
    await page.reload();
  }
  async function openSettings() {
    await page.keyboard.press("Control+,");
    await button("Snowblocks instance").click();
  }
  try {
    // On a full disk it says how much it needs, and goes on once there is room.
    from.are("good");
    await titled("Where should Snowblocks run?");
    await button(/^On this machine/).click();
    await says(/^Snowblocks needs [\d.]+ GB of space, and .+\/full has \d+ MB left\. Make room/);
    assert(!existsSync(path.join(full, "Library")), "It left something");
    makeRoom();
    from.are("cut");
    await button("Try again").click();
    await says(/^Snowblocks could not be downloaded\./);

    // Without a network it says so, and the same again when the download breaks off.
    from.are("away");
    await relaunch();
    await titled("Where should Snowblocks run?");
    await button(/^On this machine/).click();
    await titled("Setting up this machine didn’t work");
    await says(/^Snowblocks could not be downloaded\. Check your internet connection/);
    assert.deepEqual(place.files(), before, "It left something");
    from.are("cut");
    await button("Try again").click();
    await titled("Setting up this machine didn’t work");
    await says(/Check your internet connection/);

    // The app is closed in the middle of it. The next time it goes on, without asking anything.
    from.are("slow");
    await button("Try again").click();
    await titled("Setting up this machine");
    await page.locator("[aria-current=step]", { hasText: "Download the server" }).waitFor();
    await relaunch();
    await titled("Setup isn’t finished");
    from.are("good");
    await button("Continue").click();
    await titled("Create your account");
    await page.getByText("On this machine. You will be its administrator.").waitFor();
    assert(!(await page.locator("body").innerText()).includes("127.0.0.1"), "It shows a number");
    // The link was only in the memory of that page, and nobody has to look for another one.
    await relaunch();
    await titled("Create your account");
    assert.equal(await page.getByLabel(/code/i).count(), 0);
    await page.getByLabel("Username", { exact: true }).fill("maple");
    await page.getByLabel("Email address").fill("maple@example.test");
    await page.getByLabel("Password", { exact: true }).fill(password);
    await button("Create account").click();
    await titled("Name your workspace");
    await page.getByLabel("Workspace name").fill("Harbour");
    await button("Create workspace").click();
    await titled("Get started");
    const { address, condition, starts_at_login } = await look();
    assert.deepEqual([condition, starts_at_login], ["running", true]);
    const port = Number(new URL(address!).port);

    // It goes on without the app, and only this machine reaches it.
    host.quit();
    const program = path.join(debugDir, "snowblocks");
    const status = spawnSync(program, ["status", "--json"], {
      env: {
        ...{ PATH: process.env.PATH, HOME: place.own, SNOWBLOCKS_ON: address! },
        ...{ SNOWBLOCKS_CONFIG_DIR: work, SNOWBLOCKS_KEYCHAIN: "off" },
      },
      encoding: "utf8",
    });
    assert.match(status.stdout, new RegExp(address!), status.stderr);
    assert(await answers("127.0.0.1", port));
    const elsewhere = Object.values(networkInterfaces())
      .flatMap((all) => all ?? [])
      .filter(({ internal, family }) => !internal && family === "IPv4");
    for (const { address } of elsewhere)
      assert.equal(await answers(address, port), false, "Another device reaches it");
    const listens = ["-nP", `-iTCP:${String(port)}`, "-sTCP:LISTEN", "-Fn"];
    const lines = execFileSync("lsof", listens, { encoding: "utf8" }).split("\n");
    assert.deepEqual(
      lines.filter((line) => line.startsWith("n")),
      [`n127.0.0.1:${String(port)}`],
    );
    await relaunch();
    await button(/^Harbour.*Switch workspace$/).waitFor();

    // Turned off, it does not start when they log in, and says how to start it.
    const login = page.getByRole("switch", { name: "Start when I log in" });
    await openSettings();
    await page.getByRole("heading", { name: "On this machine" }).waitFor();
    assert(await login.isChecked());
    await login.click();
    await page.getByRole("switch", { name: "Start when I log in", checked: false }).waitFor();
    for (const end = performance.now() + 5000; (await look()).starts_at_login; await delay(50))
      assert(performance.now() < end, "It still starts at login");
    await place.logInAgain();
    await relaunch();
    await titled("Snowblocks is stopped");
    await page.getByText("Your data is still on this machine.").waitFor();
    await button("Start").click();
    await button(/^Harbour.*Switch workspace$/).waitFor(patience);
    await openSettings();
    await page.getByRole("switch", { name: "Start when I log in", checked: false }).waitFor();
    assert.equal(place.server("autostart").starts_with_machine, false);
    await login.click();
    await page.getByRole("switch", { name: "Start when I log in", checked: true }).waitFor();
    for (const end = performance.now() + 5000; !(await look()).starts_at_login; await delay(50))
      assert(performance.now() < end, "It does not start at login");
    await place.logInAgain();
    await until("running");

    // Stopped, it stays stopped until they start it. Another program can have its port then.
    await relaunch();
    await button(/^Harbour.*Switch workspace$/).waitFor();
    await openSettings();
    await button("Stop").click();
    const asked = page.getByRole("alertdialog");
    await asked.getByRole("button", { name: "Stop" }).click();
    await titled("Snowblocks is stopped");
    await relaunch();
    await titled("Snowblocks is stopped");
    assert.equal(place.server("status").error, "stopped");
    const other = createServer().listen(port, "127.0.0.1");
    await once(other, "listening");
    await button("Start").click();
    await says(
      new RegExp(`^Port ${String(port)} of this machine is in use by .+ Quit that program`),
    );
    other.close();
    await button("Try again").click();
    await button(/^Harbour.*Switch workspace$/).waitFor(patience);

    // It is removed, and the data waits for them.
    const remove = async (data: boolean) => {
      await openSettings();
      await button("Remove").click();
      if (data) await asked.getByRole("checkbox").click();
      const name = data ? "Remove and delete data" : "Remove";
      await asked.getByRole("button", { name, exact: true }).click();
      await titled("Where should Snowblocks run?");
    };
    await remove(false);
    await page.getByText("Its data is still on this machine.").waitFor();
    assert.deepEqual(place.services(), []);
    assert(!vault(), "The session is still in the keychain");
    assert.deepEqual(readdirSync(place.folder), ["data"]);
    assert.deepEqual(readdirSync(place.agents), ["notes.txt"]);
    await button(/^On this machine/).click();
    await titled("Sign in");
    await page.getByLabel("Username or email").fill("maple");
    await page.getByLabel("Password", { exact: true }).fill(password);
    await button("Sign in").click();
    await button(/^Harbour.*Switch workspace$/).waitFor();

    // A newer version comes out. The first one does not start, so the old one runs again.
    from.have("update-broken");
    const running = place.version();
    await openSettings();
    await button("Check now").click();
    await page.getByText(/^\d+\.\d+\.\d+ is available$/).waitFor();
    const updates = async (press: string) => {
      await button(press).click();
      await asked.getByRole("button", { name: "Update", exact: true }).click();
      // The server goes away only once the new version is unpacked and checked.
      await page.getByText("Snowblocks is being updated").first().waitFor({ timeout: 90_000 });
    };
    await updates("Update");
    await page
      .getByText(`so ${running} runs again. Nothing was lost.`)
      .waitFor({ timeout: 90_000 });
    assert.equal(place.version(), running);
    assert.equal(place.server("status").error, undefined);
    // The next one does. They stay where they are, and stay signed in.
    from.have("update");
    await updates("Try again");
    await page.getByText("Snowblocks is back").waitFor({ timeout: 90_000 });
    await page.getByText("No newer version is known", { exact: true }).waitFor();
    assert.notEqual(place.version(), running);
    await page.getByText(`Snowblocks ${place.version()}`, { exact: true }).waitFor();
    await relaunch();
    await button(/^Harbour.*Switch workspace$/).waitFor(patience);

    // Something was wrong when an update went back. Whoever has only the app goes on from there.
    place.isStuck(place.version());
    await relaunch();
    await titled("Snowblocks doesn’t run");
    await says(/^Going back did not work\./);
    await button("Try again").click();
    await button(/^Harbour.*Switch workspace$/).waitFor(patience);
    assert.equal(place.server("status").error, undefined);

    // With its data, nothing of it is left.
    await remove(true);
    await page.getByText("Snowblocks and its data are removed from this machine.").waitFor();
    assert.deepEqual(place.services(), []);
    assert.deepEqual(place.files(), before);
    assert(!vault());
    assert(!existsSync(place.folder));
    assert(!host.output.includes(password));
  } catch (error) {
    console.error(await page.locator("body").innerText());
    console.error(await look().catch(() => "The app does not answer"));
    throw error;
  } finally {
    await context.close();
    host.quit();
    removeMachines();
  }
}

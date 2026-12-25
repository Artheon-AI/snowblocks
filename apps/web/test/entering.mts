// Two people with only the desktop app: one sets up a new instance, the other is invited. Neither
// ever sees a browser, and their passwords stay between the app and the instance.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import type { BrowserContext, Page } from "playwright";

import { gate, type Host, type Tools } from "./connections.mts";
import { inviter } from "./invitations.mts";
import { asking, draw } from "./passwords.mts";
import { freePort, issueCode, launch, native, post, webOrigin } from "./support.mts";
import { expect, signIn } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

/** Each of them is found nowhere else, so finding one anywhere means that it got away. */
const passwords = {
  aspen: "aspen keeps bees in winter",
  birch: "birch reads maps at night",
  "birch, mistyped": "birch reads maps at noon",
  "birch, new": "birch paints a small boat",
  cedar: "cedar walks along the quay",
};
type Entering<Run extends Host> = Pick<Tools<Run>, "browser" | "openApp" | "vault"> & {
  /** A run of the app with settings of its own, which nobody has used before. */
  start: (folder: string) => Run;
  /** Every page that a system browser was asked to open. */
  opened: () => string[];
  /** Where the apps keep their files. */
  files: string;
};

/** Every file below a folder that has one of these in it. */
function filesWith(folder: string, words: string[]) {
  const found: string[] = [];
  for (const name of readdirSync(folder, { recursive: true, encoding: "utf8" })) {
    const file = path.join(folder, name);
    if (!lstatSync(file).isFile()) continue;
    const content = readFileSync(file);
    if (words.some((word) => content.includes(word))) found.push(file);
  }
  return found;
}

function on(page: Page) {
  const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
  return {
    button,
    titled: (name: string) => page.getByRole("heading", { name, exact: true }).waitFor(),
    says: (text: string | RegExp) => page.getByRole("alert").getByText(text).waitFor(),
    async type(fields: Record<string, string>) {
      for (const [label, text] of Object.entries(fields))
        await page.getByLabel(label, { exact: true }).fill(text);
    },
    async paste(label: string, text: string) {
      await page.getByLabel(label).fill(text);
      await page.getByLabel(label).press("Enter");
    },
  };
}

export async function checkEntering<Run extends Host>(database: Postgres, tools: Entering<Run>) {
  const { browser, openApp, start, opened, vault } = tools;
  const webPort = await freePort();
  const running = await launch(database, 0, undefined, webPort);
  const origin = await webOrigin("127.0.0.1", running.url, webPort);
  const { instance_id } = (await (await fetch(running.url + "/api/readiness")).json()) as {
    instance_id: string;
  };
  // Everyone gets there by an address of their own, so each has an entry of their own in the vault.
  const [atAspen, atBirch, atCedar] = await Promise.all([
    gate(running.url),
    gate(running.url),
    gate(running.url),
  ]);
  const link = (at: { url: string }, page: string, secret: string) =>
    `${at.url}${page}#${instance_id}.${secret}`;
  const hosts: Run[] = [];
  const contexts: BrowserContext[] = [];
  const addresses: string[] = [];
  /** Someone opens the app for the first time. */
  async function first(name: string) {
    const host = start(name);
    const context = await browser.newContext({
      viewport: { width: 1200, height: 768 },
      reducedMotion: "reduce",
    });
    hosts.push(host);
    contexts.push(context);
    context.on("request", (request) => addresses.push(request.url()));
    context.on("page", (page) =>
      page.on("framenavigated", (frame) => addresses.push(page.url(), frame.url())),
    );
    const page = await openApp(context, origin, () => host);
    return { host, page, ...on(page) };
  }
  try {
    // Aspen has a server, and wants to know first what an address that leads nowhere does.
    const aspen = await first("aspen");
    await aspen.titled("Where should Snowblocks run?");
    const runs = aspen.button(/^It already runs somewhere/);
    await runs.click();
    await aspen.titled("Connect to Snowblocks");
    const nowhere = `http://127.0.0.1:${String(await freePort())}`;
    await aspen.paste("Invitation or address", nowhere);
    await aspen.says("Check that the instance is running, then try again.");
    await aspen.paste("Invitation or address", "http://office.example.test");
    await aspen.says(/^Use an https:\/\/ address/);
    await aspen.paste("Invitation or address", atAspen.url + "/blocks");
    await aspen.says(/^Enter only the address/);
    await aspen.button("Back").press("Enter");
    await runs.and(aspen.page.locator(":focus")).waitFor();

    await aspen.button(/^On a server/).click();
    const code = issueCode(database, "entering");
    const setup = link(atAspen, "/setup", code);
    await aspen.paste("Setup link or address", setup.slice(0, -1));
    await aspen.says(/^This isn’t a whole setup link/);
    assert.equal(atAspen.heard.length, 0, "Part of a link went somewhere");
    await aspen.paste("Setup link or address", setup);
    await aspen.titled("Create your account");
    await aspen.page.getByText(`On ${atAspen.host}. You will be its administrator.`).waitFor();
    // Looking at it spends nothing, and sends nothing of it either.
    assert(!atAspen.heard.some(({ text }) => text.includes(code)));
    assert.equal(database.sql("SELECT claimed FROM installation").trim(), "f");
    await aspen.type({ Username: "aspen", "Email address": "aspen@example.test" });
    await aspen.type({ Password: "short" });
    await aspen.button("Create account").click();
    await aspen.says(/^Use 15 to 256 characters/);
    await aspen.type({ Password: passwords.aspen });
    await aspen.button("Create account").click();
    await aspen.titled("Name your workspace");
    assert(vault(instance_id, atAspen.url));
    await aspen.type({ "Workspace name": "North" });
    await aspen.button("Create workspace").click();
    await aspen.titled("Get started");

    // Birch pastes what aspen sent, and is in that workspace.
    const helper = await signIn(running.url, instance_id, "aspen", passwords.aspen);
    const { secret } = await inviter(await helper.enter("North")).link();
    const birch = await first("birch");
    await runsSomewhere(birch, link(atBirch, "/join", secret));
    await birch.titled("Join North");
    await birch.type({ Username: "birch", "Email address": "birch@example.test" });
    await birch.type({ Password: passwords.birch });
    await birch.button("Create account and join").click();
    await birch.titled("Welcome to North, birch");
    assert(vault(instance_id, atBirch.url));

    // They log out, mistype their password once, and are back.
    const logOut = async () => {
      await birch.page.keyboard.press("Control+,");
      await birch.button("You").click();
      await birch.button("Log out this device").click();
      await birch.titled("Sign in");
      assert(!vault(instance_id, atBirch.url));
    };
    const enter = async (password: string) => {
      await birch.type({ "Username or email": "birch", Password: password });
      await birch.button("Sign in").click();
    };
    await logOut();
    await enter(passwords["birch, mistyped"]);
    await birch.says(/^That didn’t match. Check your username or email and your password/);
    assert(!vault(instance_id, atBirch.url));
    await enter(passwords.birch);
    await birch.button(/^North.*Switch workspace$/).waitFor();
    assert(vault(instance_id, atBirch.url));

    // They forget it, and paste the link that aspen makes for them.
    await logOut();
    const account = database.sql("SELECT id FROM accounts WHERE username = 'birch'").trim();
    const again = draw();
    const { makeLink } = asking(running.url, instance_id);
    await expect(await makeLink(helper, account, again, passwords.aspen), 200);
    await birch.page.getByRole("link", { name: "Forgot your password?" }).click();
    await birch.paste("Link for a new password", link(atBirch, "/reset", again));
    await birch.type({ "New password": passwords["birch, new"] });
    await birch.button("Set password").click();
    await birch.titled("Your new password is set");
    await enter(passwords.birch);
    await birch.says(/^That didn’t match/);
    await enter(passwords["birch, new"]);
    await birch.button(/^North.*Switch workspace$/).waitFor();

    // Cedar got the invitation that birch has used, and then a server that does not answer.
    const cedar = await first("cedar");
    await runsSomewhere(cedar, link(atCedar, "/join", secret));
    await cedar.titled("This invitation was already used");
    await cedar.page.getByText("Otherwise ask for a new link.").waitFor();
    await cedar.type({ "Username or email": "cedar", Password: passwords.cedar });
    atCedar.close();
    await cedar.button("Sign in").click();
    await cedar.says("Check your connection and that it is running, then try again.");

    // The session of the app is no browser. It lets nobody else in, whoever asks and however.
    const [connection] = (await birch.host.known()).connections;
    const { actor } = await signIn(running.url, instance_id, "birch", passwords["birch, new"]);
    const challenge = createHash("sha256").update(draw()).digest("hex");
    const terminal = { instance_id, challenge, name: "aspen-vps" };
    const started = await expect(
      await native(running.url, "terminal-sign-in/start", terminal),
      200,
    );
    const request = (JSON.parse(started) as { link: string }).link.split("/").pop()!;
    const answer = { actor, request, allow: true };
    const approval = { actor, challenge: "0".repeat(64), port: 49321 };
    const tokens = [atAspen, atBirch].map(tokenAt);
    const own = tokens[1]!;
    assert.equal((await native(running.url, "sessions", actor, own)).status, 200);
    const cookie = `__Host-snowblocks-${instance_id}=${own}`;
    for (const [operation, body, status] of [
      ["terminal-sign-in/answer", answer, 403],
      ["client-authorization/approve", approval, 401],
    ] as const) {
      const ask = { connection: connection!.id, method: "POST", path: "/api/" + operation };
      await assert.rejects(
        birch.host.call("request", { ...ask, body: JSON.stringify(body) }),
        /blocked/,
      );
      assert.equal((await post(running.url, operation, body, cookie)).status, status);
      assert.equal((await native(running.url, operation, body, own)).status, 403);
    }

    // No browser, neither for a page of this instance nor for one of its web client.
    const asked = opened().filter((page) => page.includes(instance_id) || page.startsWith(origin));
    assert.deepEqual(asked, []);

    // A password went into the body of the requests that need one, and nowhere else.
    for (const { heard } of [atAspen, atBirch, atCedar])
      for (const { url, text } of heard) {
        const [head = "", body = ""] = text.split(/\n(?=[^\n]*$)/);
        for (const [whose, password] of Object.entries(passwords)) {
          const inHead = decodeURIComponent(head).includes(password);
          assert(!inHead, `An address or a header has the password of ${whose}`);
          if (body.includes(password))
            assert.match(url, /^\/api\/(claim|sign-in|invitations\/join|password\/reset)$/, whose);
        }
      }
    const secrets = [...Object.values(passwords), ...tokens];
    const forms = secrets.flatMap((one) => [one, encodeURIComponent(one)]);
    for (const { page } of [aspen, birch, cedar]) {
      const stored = await page.evaluate(() =>
        JSON.stringify([
          Object.entries(localStorage),
          Object.entries(sessionStorage),
          history.state,
          location.href,
        ]),
      );
      for (const form of forms) assert(!stored.includes(form), "The page kept a password");
    }
    const said = [...addresses, ...hosts.map(({ output }) => output), running.logs()].join("\n");
    for (const form of forms) assert(!said.includes(form), "A password was said");
    // What the apps, the server and PostgreSQL wrote down, once all of it is on the disk.
    database.sql("CHECKPOINT");
    await delay(100);
    for (const folder of [tools.files, database.socket])
      assert.deepEqual(filesWith(folder, forms), [], "A password is in a file");
    // The search finds what is there.
    assert.notDeepEqual(filesWith(database.socket, ["birch@example.test"]), []);
    assert.notDeepEqual(filesWith(tools.files, [instance_id]), []);
  } catch (error) {
    for (const context of contexts)
      for (const page of context.pages()) console.error(await page.locator("body").innerText());
    throw error;
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
    for (const host of hosts) host.quit();
    for (const each of [atAspen, atBirch, atCedar]) each.close();
    await running.stop();
  }
}

async function runsSomewhere(person: ReturnType<typeof on>, text: string) {
  await person.button(/^It already runs somewhere/).click();
  await person.paste("Invitation or address", text);
}

/** The session that this app used last. */
function tokenAt({ heard }: Awaited<ReturnType<typeof gate>>) {
  const token = heard.flatMap(({ text }) => /Bearer (\S+)/i.exec(text)?.[1] ?? []).at(-1);
  assert(token, "No session was used here");
  return token;
}

// One app connected to several instances. A gate stands in front of each address the app
// uses, and writes down every request that arrives there, with its headers and body.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, request as forward } from "node:http";
import type { Socket } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

import type { Browser, BrowserContext, Page } from "playwright";

import { add, added, crm } from "./blocks.mts";
import { deviceOf } from "./device.mts";
import { inviter } from "./invitations.mts";
import { capture, captureAll } from "./station.mts";
import { launch, post, workspacePassword } from "./support.mts";
import { fits, type signIn } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

type Connection = { id: string; address: string; instance: string | null };
export type Host = {
  output: string;
  call: <T>(op: string, args?: Record<string, unknown>) => Promise<T>;
  known: () => Promise<{ connections: Connection[]; current: string | null }>;
  status: (connection: string) => Promise<string>;
  quit: () => void;
};
type Instance = Awaited<ReturnType<typeof signIn>> & {
  running: Awaited<ReturnType<typeof launch>>;
  origin: string;
  instance_id: string;
  webPort: number;
};
export type Tools<Run extends Host> = {
  browser: Browser;
  instance: (database: Postgres) => Promise<Instance>;
  /** Another run of the app with the same settings, which can be beside the first. */
  start: () => Run;
  openApp: (
    context: BrowserContext,
    address: string,
    host: () => Run,
    seen?: (args: Record<string, unknown>) => void,
  ) => Promise<Page>;
  /** Sign in at an address, in a browser that approves. */
  connect: (host: Run, browser: Browser, address: string) => Promise<string>;
  /** Approve the sign-in that the app on screen is waiting for. */
  approve: (page: Page) => Promise<void>;
  /** Whether the system vault has a session under this name. */
  vault: (instance: string, address: string) => boolean;
};

/** The address of an instance, everything that anyone ever asked there, and what it said. */
export async function gate(target: string) {
  const heard: { url: string; text: string }[] = [];
  const said: { url: string; text: string }[] = [];
  let redirect: string | undefined;
  type Held = {
    path: string;
    part: Part;
    every: boolean;
    arrived: () => void;
    released: Promise<void>;
  };
  let held: Held | undefined;
  /** Wait here if this is what a test holds. */
  async function pass(url: string, part: Part) {
    if (!held || held.part !== part || !url.endsWith(held.path)) return;
    const { arrived, released, every } = held;
    if (!every) held = undefined;
    arrived();
    await released;
  }
  const server = createServer((incoming, outgoing) => {
    const { method, url = "", rawHeaders } = incoming;
    const chunks: Buffer[] = [];
    incoming.on("data", (chunk: Buffer) => chunks.push(chunk));
    incoming.on("end", () => {
      const body = Buffer.concat(chunks);
      heard.push({ url, text: [method, url, ...rawHeaders, body.toString()].join("\n") });
      if (redirect) return outgoing.writeHead(307, { location: redirect + url }).end();
      void (async () => {
        await pass(url, "request");
        // Its connection went meanwhile, so nobody at this address gets it any more.
        if (outgoing.destroyed) return;
        const upstream = forward(target + url, { method, headers: incoming.headers }, (reply) => {
          const parts: Buffer[] = [];
          reply.on("data", (part: Buffer) => parts.push(part));
          reply.on("error", () => outgoing.destroy());
          reply.on("end", () => {
            const whole = Buffer.concat(parts);
            void pass(url, "answer").then(() => {
              said.push({ url, text: whole.toString() });
              outgoing.writeHead(reply.statusCode!, reply.headers).end(whole);
            });
          });
        });
        // As when the computer behind this address is off.
        upstream.on("error", () => outgoing.destroy());
        outgoing.on("close", () => upstream.destroy());
        upstream.end(body);
      })();
    });
  });
  const sockets = new Set<Socket>();
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  return {
    url: `http://127.0.0.1:${String(address.port)}`,
    host: `127.0.0.1:${String(address.port)}`,
    heard,
    said,
    /**
     * Another installation is at this address from now on. It also gets what is held, if
     * the connections stay open.
     */
    serve(next: string, cut = true) {
      target = next;
      redirect = undefined;
      if (cut) for (const socket of sockets) socket.destroy();
    },
    redirect: (to: string) => (redirect = to),
    /**
     * Keep the next request to this path from the instance until it is released. Or let the
     * instance act on it now, and keep its answer from the app. `every` also keeps those
     * that follow it.
     */
    hold(path: string, part: Part = "request", every = false) {
      let open = () => {};
      const released = new Promise<void>((resolve) => (open = resolve));
      const arrival = new Promise<void>(
        (resolve) => (held = { path, part, every, arrived: resolve, released }),
      );
      const release = () => {
        if (held?.released === released) held = undefined;
        open();
      };
      return { arrival, release };
    },
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}
type Part = "request" | "answer";
type Gate = Awaited<ReturnType<typeof gate>>;

const tokensIn = ({ heard }: Gate) => [
  ...new Set(heard.flatMap(({ text }) => /Bearer (\S+)/i.exec(text)?.[1] ?? [])),
];
/** Nothing that arrived at a gate names any of this. */
function clean({ heard }: Gate, words: Record<string, string>, from = 0) {
  for (const { text } of heard.slice(from))
    for (const [name, word] of Object.entries(words))
      assert(!text.toLowerCase().includes(word.toLowerCase()), `It heard ${name}:\n${text}`);
}

/** An open menu or dialog follows a new width one frame later. */
async function settled(page: Page) {
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve))),
      ),
  );
  await fits(page);
}

const wide = { viewport: { width: 1200, height: 768 }, reducedMotion: "reduce" } as const;

export async function checkConnections<Run extends Host>(databases: Postgres[], tools: Tools<Run>) {
  const { browser, openApp } = tools;
  const [one, two, three] = await Promise.all(databases.map(tools.instance));
  assert(one && two && three);
  const [gateOne, gateTwo, gateNew] = await Promise.all([
    gate(one.running.url),
    gate(two.running.url),
    gate(two.running.url),
  ]);
  const gates = [gateOne, gateTwo, gateNew];
  const [north, other] = [await one.enter("North"), await two.enter("North")];
  await added(await add(north, { ...crm, destination: "https://crm-one.example/" }));
  await added(await add(other, { ...crm, destination: "https://crm-two.example/" }));
  /** What only one instance may ever hear of. */
  const secretsOf = (own: Instance, at: Gate, place: typeof north) => ({
    "an instance ID": own.instance_id,
    "an account": own.actor.account_id,
    "a workspace": place.context.workspace_id,
    "a membership": place.context.membership_id,
    "an address": at.host,
  });
  let host = tools.start();
  const context = await browser.newContext(wide);
  try {
    // They sign in to each one by itself, and the vault keeps a session for each.
    const first = await tools.connect(host, browser, gateOne.url);
    const second = await tools.connect(host, browser, gateTwo.url);
    assert.notEqual(first, second);
    await host.call("select", { connection: second });
    const page = await openApp(context, one.origin, () => host);
    const button = (name: string | RegExp) => page.getByRole("button", { name });
    const row = (name: string | RegExp) => page.getByRole("menuitem", { name });
    const switcher = (at: Gate) => button(`North at ${at.host}, Switch workspace`);
    const heading = (name: string) => page.getByRole("heading", { name, exact: true });
    const tile = (at: "one" | "two", name = "CRM") =>
      button(`${name}, opens crm-${at}.example outside Snowblocks`);
    const go = async (from: Gate, to: Gate) => {
      await switcher(from).click();
      await row(new RegExp(`North.*${to.host}`)).click();
      await switcher(to).waitFor();
    };

    // Two businesses called North. The one used last is on screen, and both say where they are.
    await switcher(gateTwo).waitFor();
    await tile("two").waitFor();
    assert.equal(await tile("one").count(), 0);
    await switcher(gateTwo).press("Enter");
    await row(new RegExp(`North.*${gateOne.host}`)).waitFor();
    assert.equal(await row(/North/).count(), 2);
    assert.equal(await row(/South/).count(), 2);
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      for (const width of [1200, 430, 320]) {
        await page.setViewportSize({ width, height: 768 });
        await capture(page, `several-switcher-${colorScheme}-${String(width)}`);
        await settled(page);
      }
    }
    await page.setViewportSize(wide.viewport);
    await page.emulateMedia({ colorScheme: "light" });
    // Only with the keyboard: the other North is the first row.
    await page.keyboard.press("Home");
    await page.keyboard.press("Enter");
    await switcher(gateOne).waitFor();
    await tile("one").click();
    await heading("CRM").waitFor();
    assert(await page.evaluate(() => document.activeElement !== document.body));

    // An edit is on its way when they go to the other business and the first server stops.
    await button("Edit").press("Enter");
    await page.getByLabel("Name", { exact: true }).fill("Clients");
    const edit = gateOne.hold("/blocks/edit");
    await page.getByLabel("Name", { exact: true }).press("Enter");
    await edit.arrival;
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await go(gateOne, gateTwo);
    await tile("two").waitFor();
    const before = await page.getByRole("main").innerText();
    await one.running.stop();
    edit.release();
    await delay(1500);
    assert.equal(await page.getByRole("main").innerText(), before, "A late answer showed up");
    assert.equal(await page.getByRole("alert").count(), 0);
    // The other one is as usable as ever.
    await tile("two").click();
    await button("Edit").press("Enter");
    await page.getByLabel("Name", { exact: true }).fill("Customers");
    await page.getByLabel("Name", { exact: true }).press("Enter");
    await heading("Customers").waitFor();
    await switcher(gateTwo).click();
    const waiting = row(/North.*can’t be reached now · 1 change may not be saved/);
    await waiting.waitFor();
    await capture(page, "several-offline-switcher");
    await waiting.click();
    await page.getByText("Instance unavailable").waitFor();
    await button(`Open ${gateTwo.host}`).waitFor();
    for (const width of [1200, 430, 320]) {
      await page.setViewportSize({ width, height: 768 });
      await capture(page, `several-unavailable-${String(width)}`);
      await settled(page);
    }
    await page.setViewportSize(wide.viewport);
    await button(`Open ${gateTwo.host}`).press("Enter");
    // It is where they left it, and so is the first one once its server is back.
    await heading("Customers").waitFor();
    one.running = await launch(databases[0]!, one.running.port, undefined, one.webPort);
    await go(gateTwo, gateOne);
    await page.getByRole("tab", { name: "Clients", selected: true }).waitFor();
    await page.getByText(/Could not confirm your changes/).waitFor();
    await capture(page, "several-resumed");
    await button("Try again").press("Enter");
    await page.getByText(/Could not confirm your changes/).waitFor({ state: "hidden" });
    await heading("Clients").waitFor();
    type List = { blocks: { name: string }[] };
    const names = async (place: typeof north) =>
      (
        (await (await place.send("blocks", { workspace: place.context })).json()) as List
      ).blocks.map((b) => b.name);
    assert.deepEqual([await names(north), await names(other)], [["Clients"], ["Customers"]]);

    // Search finds the other businesses too.
    await page.keyboard.press("Control+k");
    await page.getByRole("combobox").fill("South");
    for (const { host } of [gateOne, gateTwo])
      await page.getByRole("option", { name: new RegExp(`South.*${host}`) }).waitFor();
    await capture(page, "several-search");
    await page.keyboard.press("Escape");

    // An invitation that names an address nobody should ask, for an instance the app knows.
    const { secret } = await inviter(other).link("viewer");
    const trap = await gate(two.running.url);
    gates.push(trap);
    await switcher(gateOne).click();
    await row("Join a workspace").click();
    const link = page.getByLabel("Invitation link");
    await link.fill(`${trap.url}/join#${two.instance_id}.${secret}`);
    await link.press("Enter");
    await heading("This invitation is for another Snowblocks").waitFor();
    await capture(page, "several-invitation");
    for (const each of gates) clean(each, { "the invitation": secret });
    await button("Go to " + gateTwo.host).press("Enter");
    await heading("You’re already in North").waitFor();
    assert(gateTwo.heard.some(({ text }) => text.includes(secret)));
    clean(gateOne, { "the invitation": secret });
    assert.deepEqual(trap.heard, []);
    await page.getByRole("link", { name: "Back to Snowblocks" }).click();
    await switcher(gateTwo).waitFor();

    // Nothing that belongs to one of them ever arrived at the other, in any header or body.
    const [ones, twos] = [tokensIn(gateOne), tokensIn(gateTwo)];
    assert.equal(ones.length, 1);
    assert.equal(twos.length, 1);
    clean(gateOne, { ...secretsOf(two, gateTwo, other), "a session": twos[0]! });
    clean(gateTwo, { ...secretsOf(one, gateOne, north), "a session": ones[0]! });

    // An address that answers with a redirect gets nobody anywhere.
    const asked = gateTwo.heard.length;
    gateOne.redirect(gateTwo.url);
    await switcher(gateTwo).click();
    await row("Connections").click();
    await button(new RegExp(`^${gateOne.host}.*Can’t be reached`)).click();
    await page.getByText("Instance unavailable").waitFor();
    clean(gateTwo, { ...secretsOf(one, gateOne, north), "a session": ones[0]! }, asked);
    gateOne.serve(one.running.url);
    await button("Retry").click();
    await switcher(gateOne).waitFor();

    // The second one moved. Its session stays where it was issued, its place comes along.
    gateTwo.serve(three.running.url);
    const strange = gateTwo.heard.length;
    await switcher(gateOne).click();
    await row(`${gateTwo.host} Another Snowblocks answers there`).click();
    await heading("Another Snowblocks answers at this address").waitFor();
    for (const [width, colorScheme] of [
      [1200, "light"],
      [430, "dark"],
      [320, "light"],
    ] as const) {
      await page.setViewportSize({ width, height: 768 });
      await page.emulateMedia({ colorScheme });
      await capture(page, `several-replaced-${String(width)}`);
      await settled(page);
    }
    await button("Connections").click();
    await button(`New address for ${gateTwo.host}`).waitFor();
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      for (const width of [1200, 430, 320]) {
        await page.setViewportSize({ width, height: 768 });
        await capture(page, `several-connections-${colorScheme}-${String(width)}`);
        await settled(page);
      }
    }
    await page.setViewportSize(wide.viewport);
    await page.emulateMedia({ colorScheme: "light" });
    await button(`New address for ${gateTwo.host}`).press("Enter");
    const field = page.getByLabel("Instance address");
    await field.fill(gateOne.url);
    await field.press("Enter");
    // That is another one, which they use already.
    await page.getByText(/^Another Snowblocks answers at this address/).waitFor();
    await field.fill(gateNew.url);
    await capture(page, "several-new-address");
    await field.press("Enter");
    await button("Sign in with your browser").waitFor();
    clean(gateNew, { "the earlier session": twos[0]! });
    assert(!tools.vault(two.instance_id, gateTwo.url));
    await button("Sign in with your browser").click();
    await tools.approve(page);
    await switcher(gateNew).waitFor();
    await page.getByRole("tab", { name: "Customers" }).waitFor();
    // Whoever answers at the old address heard who asks for nothing, and no session.
    clean(
      gateTwo,
      { "a session": "bearer", "another session": twos[0]!, ...secretsOf(two, gateNew, other) },
      strange,
    );

    // A fresh installation took the address of the first one, with an edit on its way there.
    await go(gateNew, gateOne);
    await heading("Clients").waitFor();
    await button("Edit").press("Enter");
    await page.getByLabel("Name", { exact: true }).fill("Too late");
    const late = gateOne.hold("/blocks/edit");
    await page.getByLabel("Name", { exact: true }).press("Enter");
    await late.arrival;
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await go(gateOne, gateNew);
    gateOne.serve(three.running.url);
    const fresh = gateOne.heard.length;
    await button(/^North.*Switch workspace/).click();
    await row(`${gateOne.host} Another Snowblocks answers there`).click();
    await heading("Another Snowblocks answers at this address").waitFor();
    const losing = "1 change may not be saved. This device forgets it if you go on.";
    await page.getByText(losing).waitFor();
    await captureAll(page, "several-replaced-losing");
    await button("Use the new one").press("Enter");
    await button("Sign in with your browser").waitFor();
    clean(
      gateOne,
      { "a session": "bearer", "the earlier session": ones[0]!, ...secretsOf(one, gateNew, north) },
      fresh,
    );
    assert(!tools.vault(one.instance_id, gateOne.url));
    const stored = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
    assert(!stored.includes(one.instance_id), "It still remembers the one before");
    assert(stored.includes(two.instance_id));

    await button("Sign in with your browser").click();
    await tools.approve(page);
    await switcher(gateOne).waitFor();

    // They change their password at the other one while it is not on screen. Nothing of it stays.
    const device = await deviceOf(context, one.origin);
    const kept = async () => (await device.found()).some(({ key }) => key[0] === two.instance_id);
    assert(await kept());
    const change = async (current: string, password: string) => {
      const form = crypto.randomUUID().replaceAll("-", "");
      const body = { actor: two.actor, current, password, form };
      const reply = await post(two.running.url, "account/password", body, two.cookie);
      assert.equal(reply.status, 204);
    };
    await change(workspacePassword, "a passphrase for the other one");
    await switcher(gateOne).click();
    await row(`${gateNew.host} Signed out`).waitFor();
    assert.equal(await row(/North/).count(), 1);
    await page.keyboard.press("Escape");
    for (let i = 0; await kept(); i++) {
      assert(i < 40, "The copy of its workspace stayed");
      await delay(50);
    }
    await change("a passphrase for the other one", workspacePassword);
    await tools.connect(host, browser, gateNew.url);

    // Signing out of one leaves the other, and the connection stays.
    await page.keyboard.press("Control+,");
    // The app says how the account is, and never asks for a password.
    await page.getByText("Change them in your browser, under Settings and You.").waitFor();
    await page.getByText("Without a confirmed address, you need an administrator").waitFor();
    await button("Open in browser").waitFor();
    assert.equal(await page.locator("input[type=password]").count(), 0);
    await capture(page, "several-account");
    await button("Snowblocks instance").click();
    await page.getByText("Do this in your browser, under Settings").waitFor();
    await capture(page, "several-accounts");
    await button("You").click();
    await button("Sign out this device").click();
    await button("Sign in with your browser").waitFor();
    assert(!tools.vault(three.instance_id, gateOne.url));
    assert(tools.vault(two.instance_id, gateNew.url));

    // Another run of the app beside this one forgets the other connection.
    const beside = tools.start();
    const [emptied, full] = (await beside.known()).connections;
    assert.deepEqual([emptied!.instance, full!.instance], [three.instance_id, two.instance_id]);
    await button("Connections").click();
    await button(new RegExp(`^${gateNew.host}`)).click();
    await button("North, Switch workspace").waitFor();
    assert.deepEqual(await beside.call("forget", { connection: full!.id }), { ended: true });
    beside.quit();
    await heading("Connections").waitFor();
    assert(!tools.vault(two.instance_id, gateNew.url));
    assert.equal(await button(new RegExp(gateNew.host)).count(), 0);
    assert(!(await page.content()).includes("Customers"));

    // The last one is forgotten while nobody can be told.
    await tools.connect(host, browser, gateOne.url);
    gateOne.close();
    await button(`Forget ${gateOne.host}`).click();
    const question = page.getByRole("alertdialog");
    await question.waitFor();
    for (const width of [1200, 320]) {
      await page.setViewportSize({ width, height: 768 });
      await capture(page, `several-forget-${String(width)}`);
      await settled(page);
    }
    await page.setViewportSize(wide.viewport);
    await question.getByRole("button", { name: "Forget" }).press("Enter");
    await page.getByText(/your session there may still be open/).waitFor();
    await capture(page, "several-forgotten");
    assert(!tools.vault(three.instance_id, gateOne.url));
    host.quit();
    host = tools.start();
    await page.reload();
    await heading("Welcome to Snowblocks").waitFor();
    assert.deepEqual(await host.known(), { connections: [], current: null });
    assert.equal(host.output.includes("Bearer"), false);
  } catch (error) {
    for (const page of context.pages()) {
      await capture(page, "several-failed");
      console.error(await page.locator("body").innerText());
    }
    throw error;
  } finally {
    await context.close();
    host.quit();
    for (const each of gates) each.close();
    await Promise.all([one, two, three].map(({ running }) => running.stop()));
  }
}

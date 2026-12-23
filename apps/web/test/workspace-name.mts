import assert from "node:assert/strict";

import { setTimeout as delay } from "node:timers/promises";

import type { Browser, Page } from "playwright";

import {
  add,
  added,
  crm,
  cutOff,
  hold,
  overlap,
  visit,
  type Place,
  type Renamed,
} from "./blocks.mts";
import { readAll } from "./converge.mts";
import { invitee, inviter, receive } from "./invitations.mts";
import { ask, batch, promptly, tap } from "./live.mts";
import { capture } from "./station.mts";
import { launch, nextRequest, post, setVisible, webOrigin } from "./support.mts";
import { expect, fits, seedTeam, signIn, touchable } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

const forbidden = { error: "forbidden" };
const changed = { error: "name_changed" };
const reused = { error: "operation_reused" };

/** Give the workspace another name, from the version that someone saw. */
export function rename(
  place: Place,
  name: string,
  version: number,
  operation_id: string = crypto.randomUUID(),
) {
  return place.send("rename", { workspace: place.context, operation_id, version, name });
}
const renamed = async (reply: Response) => JSON.parse(await expect(reply, 200)) as Renamed;

/** Who may rename a workspace, what a repeated and a late request do, and who hears of it. */
export async function checkWorkspaceName(database: Postgres) {
  const { running, instance_id } = await seedTeam(database, "name");
  const { url } = running;
  const person = (username: string) => signIn(url, instance_id, username);
  const alex = await person("alex");
  const cam = await person("cam");
  const operator = await person("operator");
  const north = await alex.enter("North");
  const devNorth = await (await person("dev")).enter("North");
  const camNorth = await cam.enter("North");
  const camSouth = await cam.enter("South");
  const beaSouth = await (await person("bea")).enter("South");
  const name = async (place: Place) => (await readAll(place)).workspace;
  assert.deepEqual(await name(north), { name: "North", version: 0 });
  const { block } = await added(await add(north, crm));

  // Cam has South open and hears that a workspace of theirs has another name. Bea is only in
  // South, and hears nothing at all.
  const peopleOf = async (place: Place) =>
    (JSON.parse(await expect(await ask(place, 0, false), 200)) as { people: string }).people;
  const [camBefore, beaBefore] = [await peopleOf(camSouth), await peopleOf(beaSouth)];

  // Everyone in North waits for news, and is told the new name with its place in the history.
  const waiting = [camNorth, devNorth].map((place) => batch(ask(place, 1)));
  const elsewhere = tap(url, cam, camSouth, 0);
  await delay(150);
  const operation = crypto.randomUUID();
  const first = await renamed(await rename(north, "  Harbour ", 0, operation));
  assert.deepEqual(first, {
    ...{ position: 2, mark: first.mark, operation_id: operation },
    workspace: { name: "Harbour", version: 2 },
  });
  await promptly(Promise.all(waiting), "The new name");
  for (const { changes } of await Promise.all(waiting)) assert.deepEqual(changes, [first]);
  await promptly(elsewhere.ended, "The new name of a workspace that is not open");
  assert(!elsewhere.bytes().includes("Harbour"));
  assert.notEqual(await peopleOf(camSouth), camBefore);
  assert.equal(await peopleOf(beaSouth), beaBefore);
  assert.deepEqual(await name(camNorth), first.workspace);
  assert.deepEqual((await readAll(north)).blocks, [block]);
  assert.deepEqual(
    (await cam.directory()).workspaces.map((w) => w.name),
    ["Harbour", "South"],
  );
  assert.equal(((await (await camNorth.open()).json()) as { name: string }).name, "Harbour");

  // An answer that was lost is told again, also after someone chose another name since.
  assert.deepEqual(await renamed(await rename(north, "Harbour", 0, operation)), first);
  const second = await renamed(await rename(devNorth, "Quay", 2));
  assert.equal(second.workspace.version, 3);
  assert.deepEqual(await renamed(await rename(north, "Harbour", 0, operation)), first);
  assert.deepEqual(await name(north), second.workspace);
  // One operation means one thing.
  await expect(await rename(north, "Other", 0, operation), 409, reused);
  await expect(await rename(devNorth, "Harbour", 0, operation), 409, reused);

  // Nobody replaces a name that they have not seen. Two people who want the same agree.
  await expect(await rename(north, "Pier", 2), 409, changed);
  await expect(await rename(north, "Pier", 0), 409, changed);
  assert.equal((await renamed(await rename(north, "Quay", 2))).workspace.version, 4);
  await expect(await rename(north, "Pier", 99), 409, { error: "restored" });

  // The rule is the one for a new workspace.
  for (const wrong of ["", "   ", "x".repeat(101), "A\nB"])
    await expect(await rename(north, wrong, 4), 422, { error: "invalid_name" });
  await expect(await rename(north, "Pier", 4, "not an operation"), 400);
  const longest = "é".repeat(100);
  assert.equal((await renamed(await rename(north, longest, 4))).workspace.name, longest);
  const last = await renamed(await rename(north, "Lighthouse", 5));

  // Editors, Viewers and people outside change nothing and learn nothing.
  const inSouth = await readAll(beaSouth);
  for (const place of [camNorth, camSouth, beaSouth])
    for (const wish of ["Mine", ""]) await expect(await rename(place, wish, 0), 403, forbidden);
  const { workspace_id } = north.context;
  const south = beaSouth.context.workspace_id;
  const outsider = { ...north.context, actor: operator.actor };
  const send = (to: string, workspace: object, cookie: string) =>
    post(
      url,
      `workspaces/${to}/rename`,
      { workspace, operation_id: operation, seen: [], version: 0, name: "Mine" },
      cookie,
    );
  await expect(await send(workspace_id, outsider, operator.cookie), 403, forbidden);
  const nowhere = { ...outsider, workspace_id: crypto.randomUUID() };
  await expect(await send(nowhere.workspace_id, nowhere, operator.cookie), 403, forbidden);
  await expect(await send(south, north.context, alex.cookie), 400);
  await expect(await send(workspace_id, north.context, ""), 401);
  assert.deepEqual(await name(north), last.workspace);
  assert.deepEqual(await readAll(beaSouth), inSouth);

  // Two new names at once. One waits for the other, and then says that it came too late.
  const race = await overlap(
    database,
    camNorth,
    hold("NEW.named = 'Held'"),
    () => rename(devNorth, "Held", last.position),
    () => rename(north, "Late", last.position),
  );
  database.sql("DROP TRIGGER hold ON changes");
  assert.deepEqual(
    race.responses.map((r) => r.status),
    [200, 409],
  );
  const held = await name(north);
  assert.equal(held.name, "Held");

  // Whoever lost the right to it cannot even ask again what became of it.
  const role = (to: string) =>
    database.sql(`UPDATE memberships m SET role='${to}' FROM accounts a
      WHERE a.id=m.account_id AND a.username='dev'`);
  const mine = crypto.randomUUID();
  const byDev = await renamed(await rename(devNorth, "Dev’s", held.version, mine));
  role("viewer");
  await expect(await rename(devNorth, "Dev’s", held.version, mine), 403, forbidden);
  role("admin");
  assert.deepEqual(await renamed(await rename(devNorth, "Dev’s", held.version, mine)), byDev);

  // An invitation that is open says what the workspace is called now.
  const { secret } = await inviter(north).link("editor");
  const preview = async () =>
    JSON.parse(await expect(await invitee(url, instance_id).preview(secret), 200)) as {
      workspace_name: string;
    };
  assert.equal((await preview()).workspace_name, "Dev’s");
  await expect(await rename(north, "North", byDev.position), 200);
  assert.equal((await preview()).workspace_name, "North");

  // Whoever made a workspace and never heard of it finds it, also under another name.
  const creation = { creation_id: crypto.randomUUID(), first_setup: false, name: "West" };
  const create = (body: object) =>
    post(url, "workspaces/create", { actor: alex.actor, ...creation, ...body }, alex.cookie);
  const made = JSON.parse(await expect(await create({}), 200)) as { workspace_id: string };
  await expect(await rename(await alex.enter("West"), "East", 0), 200);
  assert.deepEqual(JSON.parse(await expect(await create({}), 200)), { ...made, name: "East" });

  const now = await name(north);
  await running.stop();
  const restarted = await launch(database);
  const again = await signIn(restarted.url, instance_id, "cam");
  assert.deepEqual(await name(await again.enter("North")), now);
  await restarted.stop();
  const logs = running.logs() + restarted.logs();
  for (const secret of ["Harbour", "Lighthouse", operation])
    assert(!logs.includes(secret), "Private data in diagnostics");
}

/** In both themes. Ends in the one it had. */
async function captureBoth(page: Page, name: string) {
  const dark = await page.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches);
  for (const colorScheme of dark ? (["light", "dark"] as const) : (["dark", "light"] as const)) {
    await page.emulateMedia({ colorScheme });
    await capture(page, `${name}-${String(page.viewportSize()!.width)}-${colorScheme}`);
  }
}

const wide = { width: 1280, height: 800 };
const phone = { width: 390, height: 844 };

/** What people see while someone renames the workspace, and what a failed rename leaves them. */
export async function browserWorkspaceName(database: Postgres, browser: Browser) {
  const { running, instance_id } = await seedTeam(database, "name-browser");
  const { url } = running;
  const alexApi = await signIn(url, instance_id, "alex");
  const north = await alexApi.enter("North");
  const devNorth = await (await signIn(url, instance_id, "dev")).enter("North");
  await added(await add(north, crm));
  const now = async () => (await readAll(north)).workspace;
  /** Dev renames it somewhere else, over whatever it is called now. */
  const elsewhere = async (name: string) =>
    renamed(await rename(devNorth, name, (await now()).version));
  const people = receive(browser, running, instance_id, await webOrigin("127.0.0.1", url));
  const address = `${people.origin}/instances/${instance_id}/workspaces/${north.context.workspace_id}`;

  /** Someone with the workspace open, and what they do in its settings. */
  async function start(username: string, viewport = wide, dark = false) {
    const visitor = await visit(browser, address, (await now()).name, username, viewport, dark);
    const { page, button, menu } = visitor;
    const form = page.getByRole("dialog", { name: "Rename workspace" });
    return {
      ...visitor,
      form,
      name: page.getByLabel("Workspace name"),
      save: form.getByRole("button", { name: /^(Save|Try again)$/ }),
      settings: async () => {
        await menu();
        await button("Settings").tap();
        await button("Workspace").tap();
        await page.getByRole("heading", { name: "Workspace details" }).waitFor();
      },
      details: page.getByRole("region", { name: "Workspace details" }),
      closed: () => form.waitFor({ state: "hidden" }),
    };
  }
  const alex = await start("alex");
  const { page, form, name, save, details } = alex;
  const focused = (what: ReturnType<Page["locator"]>) => what.and(page.locator(":focus")).waitFor();

  // Two others look at it: an Editor on a phone, and someone who holds an invitation.
  const cam = await start("cam", phone, true);
  const { secret } = await inviter(north).link("viewer");
  const guest = await people.open(phone.width, phone.height);
  await guest.page.goto(people.link(secret));
  await guest.says(/North/);

  // Alex renames it. A name that is not one says so in its field.
  await alex.settings();
  await details.getByText("North", { exact: true }).waitFor();
  await page.getByText("dev", { exact: true }).waitFor();
  await captureBoth(page, "name-settings");
  await details.getByRole("button", { name: "Rename" }).press("Enter");
  await focused(name);
  assert.equal(await name.inputValue(), "North");
  await captureBoth(page, "name-form");
  await name.fill("  ");
  await name.press("Enter");
  await alex.says("Use 1 to 100 characters.");
  await focused(name);
  await name.fill("Harbour");
  await name.press("Enter");
  await alex.closed();
  await focused(details.getByRole("button", { name: "Rename" }));
  await details.getByText("Harbour", { exact: true }).waitFor();
  assert.equal((await now()).name, "Harbour");
  // Cam reads it on Home without a reload, then in the menu and in the settings.
  await promptly(cam.heading("Harbour"), "The new name on another page");
  await cam.settings();
  await cam.details.getByText("Harbour", { exact: true }).waitFor();
  assert.equal(await cam.details.getByRole("button").count(), 0, "An Editor can rename it");
  await fits(cam.page);
  await captureBoth(cam.page, "name-editor");
  await elsewhere("Quay");
  await promptly(cam.details.getByText("Quay", { exact: true }).waitFor(), "It in Settings");
  await promptly(details.getByText("Quay", { exact: true }).waitFor(), "It in Alex’s settings");
  await page.keyboard.press("Escape");
  await details.waitFor({ state: "hidden" });
  await alex.button(/^Quay/).first().waitFor();
  // Nobody there is a member yet, so their page looks now and then.
  await guest.page.getByText(/Quay/).first().waitFor({ timeout: 15000 });
  assert.equal(await guest.page.getByText(/North|Harbour/).count(), 0);

  // The reply is lost. The new name stays in sight and says that it is not confirmed, and
  // trying again saves it once.
  const operations: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/rename"))
      operations.push((request.postDataJSON() as Renamed).operation_id);
  });
  await alex.settings();
  await details.getByRole("button", { name: "Rename" }).press("Enter");
  await name.fill("Pier");
  await nextRequest(page, "**/rename").losesReply();
  const reachable = await cutOff(page);
  await save.press("Enter");
  await alex.says(/Could not confirm that your changes were saved/);
  await captureBoth(page, "name-unconfirmed");
  await form.getByRole("button", { name: "Close" }).press("Enter");
  await alex.closed();
  await details.getByText("Pier", { exact: true }).waitFor();
  await captureBoth(page, "name-unconfirmed-settings");
  assert.equal((await now()).name, "Pier");
  await details.getByRole("button", { name: "Rename" }).press("Enter");
  await save.press("Enter");
  await alex.closed();
  await reachable();
  assert.equal(operations.length, 2);
  assert.equal(operations[0], operations[1], "Trying again started another operation");
  assert.equal((await now()).version, 4, "It was saved twice");

  // Two new names at once. Alex sees the other one and decides, and nothing is replaced unseen.
  await details.getByRole("button", { name: "Rename" }).press("Enter");
  await name.fill("Mole");
  await setVisible(page, false);
  await elsewhere("Dock");
  await save.press("Enter");
  const conflict = page.locator('[data-conflict="name"]');
  await conflict.getByText("Dock", { exact: true }).waitFor();
  assert.equal(await name.getAttribute("readonly"), null);
  await setVisible(page, true);
  assert.equal(await name.inputValue(), "Mole");
  assert.equal((await now()).name, "Dock");
  await captureBoth(page, "name-conflict");
  await alex.button("Use saved name").press("Enter");
  await focused(name);
  assert.equal(await name.inputValue(), "Dock");
  await name.fill("Mole");
  await elsewhere("Wharf");
  await conflict.getByText("Wharf", { exact: true }).waitFor();
  await alex.button("Keep my name").press("Enter");
  await name.press("Enter");
  await alex.closed();
  assert.equal((await now()).name, "Mole");

  // Dev types a name on a phone and stops being an Admin. The form says so, and the text stays.
  const dev = await start("dev", phone, true);
  await dev.settings();
  await captureBoth(dev.page, "name-settings");
  await dev.details.getByRole("button", { name: "Rename" }).tap();
  await dev.name.fill("Dev’s name");
  await fits(dev.page);
  await touchable(dev.page, "dialog");
  await captureBoth(dev.page, "name-form");
  const role = (to: string) =>
    database.sql(`UPDATE memberships m SET role='${to}' FROM accounts a
      WHERE a.id=m.account_id AND a.username='dev'`);
  role("viewer");
  await dev.says("Only the Owner and Admins can rename the workspace.");
  await dev.says("Your changes were not saved. You can still copy them.");
  assert.equal(await dev.name.inputValue(), "Dev’s name");
  assert.equal(await dev.save.count(), 0);
  await captureBoth(dev.page, "name-refused");
  await dev.button("Close").tap();
  await dev.closed();
  assert.equal(await dev.details.getByRole("button").count(), 0);
  // The instance refuses one that was sent before the page heard of it.
  role("admin");
  await dev.details.getByRole("button", { name: "Rename" }).tap();
  await dev.name.fill("Too late");
  const sent = Promise.withResolvers<void>();
  const demoted = Promise.withResolvers<void>();
  await dev.page.route(
    "**/rename",
    async (route) => {
      sent.resolve();
      await demoted.promise;
      await route.continue();
    },
    { times: 1 },
  );
  await dev.save.tap();
  await sent.promise;
  role("viewer");
  demoted.resolve();
  await dev.says("Your changes were not saved. You can still copy them.");
  await dev.button("Close").tap();
  await dev.details.getByText("Mole", { exact: true }).waitFor();
  assert.equal((await now()).name, "Mole");
  role("admin");

  // The longest name still leaves room for everything beside it.
  await elsewhere("Harbour and lighthouse company ".repeat(4).slice(0, 100).trim());
  await dev.details.getByText(/^Harbour and lighthouse/).waitFor();
  await dev.details.getByRole("button", { name: "Rename" }).waitFor();
  await fits(dev.page);
  await captureBoth(dev.page, "name-long");
  await elsewhere("Mole");
  // Alex still has the settings open, which hide the page behind them.
  await details.getByText("Mole", { exact: true }).waitFor();

  // The same words from the shell after the page is loaded again.
  await page.reload();
  await alex.heading("Mole");
  await alex.button(/^Mole/).first().waitFor();
  for (const { context } of [alex, cam, dev]) await context.close();
  await guest.context.close();
}

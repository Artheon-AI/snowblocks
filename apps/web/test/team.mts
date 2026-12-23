import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import type { Browser, Page } from "playwright";

import { capture } from "./station.mts";
import {
  claim,
  currentActor,
  issueCode,
  launch,
  post,
  sessionCookie,
  webOrigin,
  workspacePassword,
  type Hosting,
} from "./support.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

type Workspace = { workspace_id: string; membership_id: string; name: string; role: string };
type Member = {
  membership_id: string;
  username: string;
  role: string;
  current: boolean;
  assignable_roles: string[];
};
type Person = Awaited<ReturnType<typeof signIn>>;

const fixture = (name: string) => readFileSync(`apps/server/tests/fixtures/${name}.sql`, "utf8");
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export type Point = { position: number; mark: string };
const told = new Map<string, Point>();
/** Remember the last point in a workspace's history that anyone here was told of. */
export function tell(workspace: string, { position, mark }: Point, restored = false) {
  if (restored || position >= (told.get(workspace)?.position ?? 0))
    told.set(workspace, { position, mark });
}
export const seenIn = (workspace: string) => [told.get(workspace) ?? []].flat();

/** Alex owns North and South. Bea, Cam, Dev and two accounts without access are seeded. */
export async function seedTeam(
  database: Postgres,
  code: string,
  webPort?: number,
  hosting?: Hosting,
) {
  const running = await launch(database, 0, undefined, webPort, hosting);
  const { instance_id } = (await (await fetch(running.url + "/api/readiness")).json()) as {
    instance_id: string;
  };
  const login = { instance_id, username: "alex", password: workspacePassword };
  sessionCookie(await claim(running.url, { ...login, code: issueCode(database, code) }));
  for (const name of ["businesses", "team", "agency"]) database.sql(fixture(name));
  return { running, instance_id };
}

export async function signIn(
  url: string,
  instance_id: string,
  username: string,
  password = workspacePassword,
) {
  const cookie = sessionCookie(await post(url, "sign-in", { instance_id, username, password }));
  const actor = await currentActor(url, cookie);
  const directory = async () =>
    (await (await post(url, "workspaces", actor, cookie)).json()) as {
      can_create: boolean;
      workspaces: Workspace[];
    };
  /** Read the live membership once, as a page does when it opens. */
  async function enter(name: string) {
    const workspace = (await directory()).workspaces.find((w) => w.name === name);
    assert(workspace, `${username} has no membership in ${name}`);
    const context = {
      actor,
      workspace_id: workspace.workspace_id,
      membership_id: workspace.membership_id,
    };
    /** Like a client, say what the change is made from, unless the test says it. */
    async function send(operation: string, body: object) {
      const seen = operation === "blocks" ? [] : seenIn(workspace!.workspace_id);
      const response = await post(
        url,
        `workspaces/${workspace!.workspace_id}/${operation}`,
        /^(blocks|layout)/.test(operation) ? { seen, ...body } : body,
        cookie,
      );
      if (response.ok && /^(blocks|layout)/.test(operation))
        tell(workspace!.workspace_id, (await response.clone().json()) as Point);
      return response;
    }
    return {
      workspace,
      context,
      send,
      open: () => send("open", context),
      list: () => send("members", context),
      change: (target: Member, to: string, from = target.role) =>
        send("members/role", { workspace: context, membership_id: target.membership_id, from, to }),
      remove: (target: Member) =>
        send("members/remove", { workspace: context, membership_id: target.membership_id }),
    };
  }
  return { username, cookie, actor, directory, enter };
}

export async function expect(response: Response, status: number, body?: unknown) {
  const text = await response.text();
  assert.equal(response.status, status, text);
  assert.equal(response.headers.get("cache-control"), "no-store");
  if (body !== undefined) assert.deepEqual(text ? JSON.parse(text) : null, body);
  return text;
}
const forbidden = { error: "forbidden" };
const changed = { error: "access_changed" };

async function members(place: Awaited<ReturnType<Person["enter"]>>) {
  const response = await place.list();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const list = (await response.json()) as Member[];
  for (const member of list) {
    assert.deepEqual(Object.keys(member).sort(), [
      "assignable_roles",
      "current",
      "membership_id",
      "password_reset",
      "role",
      "username",
    ]);
    assert.match(member.membership_id, uuid);
  }
  return Object.fromEntries(list.map((member) => [member.username, member]));
}
const roles = (list: Record<string, Member>) =>
  Object.fromEntries(Object.values(list).map((m) => [m.username, m.role]));

/** Wait until this many requests wait for others in the database, or sleep in it. */
export async function waitForLock(database: Postgres, count: number, type = "Lock") {
  for (let i = 0; ; i++) {
    const waiting = database.sql(
      `SELECT count(*) FROM pg_stat_activity WHERE application_name='snowblocks-server'
         AND state='active' AND wait_event_type='${type}'`,
    );
    if (Number(waiting) >= count) return;
    assert(i < 60, "The competing request never reached the database");
    await delay(30);
  }
}

export async function checkTeam(database: Postgres) {
  const { running, instance_id } = await seedTeam(database, "team");
  const { url } = running;
  const person = (username: string) => signIn(url, instance_id, username);
  const alex = await person("alex");
  const dev = await person("dev");
  const cam = await person("cam");
  const bea = await person("bea");
  const north = await alex.enter("North");
  const south = await alex.enter("South");
  const devNorth = await dev.enter("North");
  const camNorth = await cam.enter("North");
  const camSouth = await cam.enter("South");
  const beaSouth = await bea.enter("South");
  assert.notEqual(camNorth.context.membership_id, camSouth.context.membership_id);
  assert.deepEqual(await (await camNorth.open()).json(), camNorth.workspace);

  // Each manager sees their own business and only what they may do there.
  const seen = await members(north);
  assert.deepEqual(
    Object.values(seen).map((m) => [m.username, m.role, m.current, m.assignable_roles]),
    [
      ["alex", "owner", true, []],
      ["dev", "admin", false, ["admin", "editor", "viewer"]],
      ["cam", "editor", false, ["admin", "editor", "viewer"]],
    ],
  );
  const forDev = await members(devNorth);
  assert.deepEqual(
    Object.values(forDev).map((m) => [m.username, m.current, m.assignable_roles]),
    [
      ["alex", false, []],
      ["dev", true, []],
      ["cam", false, ["editor", "viewer"]],
    ],
  );
  const inSouth = await members(south);
  assert.deepEqual(roles(inSouth), { alex: "owner", cam: "editor", bea: "viewer" });

  // Editors, Viewers, other businesses and instance administrators learn nothing.
  for (const place of [camNorth, camSouth, beaSouth])
    await expect(await place.list(), 403, forbidden);
  const operator = await person("operator");
  for (const membership_id of [north.context.membership_id, crypto.randomUUID()]) {
    const context = { ...north.context, actor: operator.actor, membership_id };
    for (const [operation, body] of [
      ["open", context],
      ["members", context],
      [
        "members/role",
        {
          workspace: context,
          membership_id: seen.cam!.membership_id,
          from: "editor",
          to: "viewer",
        },
      ],
      ["members/remove", { workspace: context, membership_id: seen.cam!.membership_id }],
    ] as const)
      await expect(
        await post(url, `workspaces/${context.workspace_id}/${operation}`, body, operator.cookie),
        403,
        forbidden,
      );
  }
  database.sql(`INSERT INTO memberships (workspace_id, account_id, role)
    SELECT w.id, a.id, 'viewer' FROM workspaces w, accounts a
    WHERE w.name='South' AND a.username='operator'`);
  const operatorSouth = await operator.enter("South");
  assert.equal((await operator.directory()).can_create, true);
  await expect(await operatorSouth.list(), 403, forbidden);
  await expect(await operatorSouth.remove(inSouth.bea!), 403, forbidden);

  // A mismatched destination, account, instance, member or role never lands elsewhere.
  await expect(
    await north.send("members", { ...north.context, workspace_id: south.context.workspace_id }),
    400,
  );
  for (const field of ["account_id", "instance_id"]) {
    const actor = { ...alex.actor, [field]: crypto.randomUUID() };
    await expect(await north.send("members", { ...north.context, actor }), 401);
    await expect(
      await north.send("members/remove", {
        workspace: { ...north.context, actor },
        membership_id: seen.cam!.membership_id,
      }),
      401,
    );
  }
  await expect(
    await north.send("members", { ...north.context, membership_id: south.context.membership_id }),
    403,
    forbidden,
  );
  await expect(await north.remove(inSouth.bea!), 409, changed);
  await expect(await north.change(inSouth.cam!, "viewer"), 409, changed);
  await expect(await north.change(seen.cam!, "superuser"), 400);
  await expect(
    await post(
      url,
      `workspaces/${north.context.workspace_id}/members/remove`,
      { workspace: north.context, membership_id: seen.cam!.membership_id },
      alex.cookie,
      "https://wrong.example",
    ),
    400,
  );

  // Admins manage Editors and Viewers. The Owner's role never changes here.
  for (const target of [forDev.alex!, forDev.dev!]) {
    for (const to of ["owner", "admin", "editor", "viewer"])
      await expect(await devNorth.change(target, to), 403, forbidden);
    await expect(await devNorth.remove(target), 403, forbidden);
  }
  for (const to of ["owner", "admin"])
    await expect(await devNorth.change(forDev.cam!, to), 403, forbidden);
  for (const to of ["admin", "editor", "viewer"])
    await expect(await north.change(seen.alex!, to), 403, forbidden);
  await expect(await north.remove(seen.alex!), 403, forbidden);
  for (const target of [seen.cam!, seen.dev!])
    await expect(await north.change(target, "owner"), 403, forbidden);
  for (const target of [seen.alex!, seen.dev!, seen.cam!]) {
    await expect(await camNorth.change(target, "viewer"), 403, forbidden);
    await expect(await camNorth.remove(target), 403, forbidden);
  }
  assert.deepEqual(await members(north), seen, "A refused request changed the team");
  assert.deepEqual(await members(south), {
    ...inSouth,
    operator: (await members(south)).operator,
  });

  // Appoint Cam in North. A page Cam already had open gains and loses that
  // authority on its next request, and it never reaches South or the instance.
  await expect(await north.change(seen.cam!, "admin"), 204, null);
  assert.deepEqual(roles(await members(camNorth)), { alex: "owner", cam: "admin", dev: "admin" });
  assert.equal((await cam.directory()).can_create, false);
  await expect(
    await post(
      url,
      "workspaces/create",
      { actor: cam.actor, name: "Mine", creation_id: crypto.randomUUID(), first_setup: false },
      cam.cookie,
    ),
    403,
  );
  await expect(await camSouth.list(), 403, forbidden);
  assert.equal(
    ((await (await camSouth.open()).json()) as Workspace).role,
    "editor",
    "A role in North changed South",
  );
  // A manager who still sees the earlier role must look again. A repeated
  // request whose first reply was lost finds its result already saved.
  await expect(await north.change(seen.cam!, "viewer"), 409, changed);
  const promoted = (await members(north)).cam!;
  assert.equal(promoted.membership_id, seen.cam!.membership_id);
  await expect(await devNorth.remove(promoted), 403, forbidden);
  for (let i = 0; i < 2; i++) await expect(await north.change(promoted, "viewer"), 204, null);
  await expect(await camNorth.list(), 403, forbidden);
  await expect(await camNorth.change(seen.dev!, "viewer"), 403, forbidden);
  assert.deepEqual(await (await camNorth.open()).json(), {
    ...camNorth.workspace,
    role: "viewer",
  });

  // Remove Cam from North. South and Cam's own session still work.
  const asViewer = (await members(devNorth)).cam!;
  await expect(await devNorth.remove(asViewer), 204, null);
  await expect(await camNorth.open(), 403, forbidden);
  assert.deepEqual(await (await camSouth.open()).json(), camSouth.workspace);
  assert.deepEqual((await cam.directory()).workspaces, [camSouth.workspace]);
  assert.deepEqual(roles(await members(north)), { alex: "owner", dev: "admin" });
  await expect(await devNorth.remove(asViewer), 409, changed);

  // Rejoining, even with more authority, revives neither side of an old page.
  database.sql(`INSERT INTO memberships (workspace_id, account_id, role)
    SELECT w.id, a.id, 'admin' FROM workspaces w, accounts a
    WHERE w.name='North' AND a.username='cam'`);
  await expect(await camNorth.open(), 403, forbidden);
  await expect(await camNorth.list(), 403, forbidden);
  await expect(await camNorth.remove(seen.dev!), 403, forbidden);
  await expect(await north.remove(promoted), 409, changed);
  await expect(await north.change(promoted, "viewer"), 409, changed);
  const rejoined = await cam.enter("North");
  assert.notEqual(rejoined.context.membership_id, camNorth.context.membership_id);
  assert.deepEqual(roles(await members(rejoined)), { alex: "owner", cam: "admin", dev: "admin" });

  // The Owner demotes Dev while Dev's own change waits behind it. Permission
  // is read when the change is written, so Dev's request is refused.
  const before = await members(north);
  await expect(await north.change(before.cam!, "editor"), 204);
  const target = (await members(devNorth)).cam!;
  database.sql(`CREATE FUNCTION hold_role() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(1.5); RETURN NEW; END $$;
    CREATE TRIGGER hold_role BEFORE UPDATE ON memberships FOR EACH ROW EXECUTE FUNCTION hold_role()`);
  const demotion = north.change(before.dev!, "viewer");
  for (
    let i = 0;
    !database.sql(
      "SELECT 1 FROM pg_stat_activity WHERE application_name='snowblocks-server' AND wait_event='PgSleep'",
    );
    i++
  ) {
    assert(i < 100, "The demotion never reached the database");
    await delay(20);
  }
  const overtaken = devNorth.remove(target);
  const ended = dev.directory();
  await waitForLock(database, 1);
  await expect(await demotion, 204);
  await expect(await overtaken, 403, forbidden);
  assert.equal((await ended).workspaces.length, 1);
  database.sql("DROP TRIGGER hold_role ON memberships");
  assert.deepEqual(roles(await members(north)), { alex: "owner", cam: "editor", dev: "viewer" });

  // Two different decisions about one member cannot both win.
  const latest = await members(north);
  await expect(await north.change(latest.dev!, "admin"), 204);
  const race = await Promise.all([
    north.change(latest.cam!, "viewer"),
    devNorth.remove(latest.cam!),
    north.change(latest.cam!, "admin"),
  ]);
  const accepted = race.filter((response) => response.status === 204).length;
  assert(accepted >= 1 && race.every((r) => [204, 403, 409].includes(r.status)));
  assert(!(race[0].status === 204 && race[2].status === 204), "Both role changes were accepted");

  // Ending a session also ends its authority over the team.
  const sessions = (await (await post(url, "sessions", alex.actor, alex.cookie)).json()) as {
    id: string;
    current: boolean;
  }[];
  await post(
    url,
    "sessions/revoke",
    { actor: alex.actor, session_id: sessions.find((s) => s.current)!.id },
    alex.cookie,
  );
  await expect(await north.list(), 401);
  await expect(await north.remove(latest.dev!), 401);

  await running.stop();
  const again = await launch(database);
  const back = await signIn(again.url, instance_id, "alex");
  assert.equal(roles(await members(await back.enter("North"))).alex, "owner");
  await again.stop();
  const logs = running.logs() + readFileSync(path.join(database.socket, "data/server.log"), "utf8");
  for (const value of [
    workspacePassword,
    alex.cookie.split("=")[1]!,
    north.context.workspace_id,
    north.context.membership_id,
    seen.cam!.membership_id,
  ])
    assert(!logs.includes(value), "Private team data in diagnostics");
}

/** People who joined before membership lifetimes keep their access and roles. */
export async function upgradeTeam(database: Postgres) {
  database.sql(
    "CREATE TABLE schema_migrations (version integer PRIMARY KEY, script text NOT NULL)",
  );
  for (const [index, name] of [
    "001_installation",
    "002_single_instance",
    "003_accounts",
    "004_claim",
    "005_sessions",
    "006_workspaces",
    "007_session_expiry",
    "008_client_grants",
  ].entries()) {
    const script = readFileSync(`apps/server/migrations/${name}.sql`, "utf8");
    database.sql(script);
    database.sql(
      `INSERT INTO schema_migrations VALUES (${String(index + 1)},$migration$${script}$migration$)`,
    );
  }
  database.sql(fixture("account"));
  database.sql("UPDATE accounts SET username='alex'; UPDATE installation SET claimed=true");
  for (const name of ["businesses", "team", "agency"]) database.sql(fixture(name));
  const running = await launch(database);
  const { instance_id } = (await (await fetch(running.url + "/api/readiness")).json()) as {
    instance_id: string;
  };
  const cookie = `__Host-snowblocks-${instance_id}=synthetic-session`;
  const actor = await currentActor(running.url, cookie);
  const { workspaces } = (await (await post(running.url, "workspaces", actor, cookie)).json()) as {
    workspaces: Workspace[];
  };
  assert.equal(new Set(workspaces.map((w) => w.membership_id)).size, 2);
  const { workspace_id, membership_id } = workspaces.find((w) => w.name === "North")!;
  const response = await post(
    running.url,
    `workspaces/${workspace_id}/members`,
    { actor, workspace_id, membership_id },
    cookie,
  );
  assert.equal(response.status, 200);
  assert.deepEqual(
    ((await response.json()) as Member[]).map((m) => [m.username, m.role]),
    [
      ["alex", "owner"],
      ["dev", "admin"],
      ["cam", "editor"],
    ],
  );
  await running.stop();
}

/** Every body the instance sent this page, whether or not it was drawn. */
function receivedBy(page: Page) {
  const bodies: Promise<string>[] = [];
  page.on("response", (response) => {
    if (response.url().includes("/api/")) bodies.push(response.text().catch(() => ""));
  });
  return async () => (await Promise.all(bodies)).join("\n");
}

/** Nothing is wider than the screen, and a phone does not zoom into a field on it. */
export async function fits(page: Page) {
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  const small = await page.evaluate(() =>
    window.innerWidth < 640
      ? Array.from(document.querySelectorAll("input, textarea"))
          .filter(
            (field) => field.checkVisibility() && parseFloat(getComputedStyle(field).fontSize) < 16,
          )
          .map((field) => field.closest("label")?.textContent ?? field.outerHTML)
      : [],
  );
  assert.deepEqual(small, [], "A phone zooms into these fields");
}

/** Controls a thumb has to hit, in the topmost window. */
export async function touchable(page: Page, role: "dialog" | "alertdialog" | "region") {
  for (const control of await page.getByRole(role).last().locator("button:visible").all()) {
    const box = await control.boundingBox();
    assert(box && box.height >= 44, `${await control.innerText()} is too small to tap`);
  }
}

const longName = "zz-" + "a-very-long-username-".repeat(3) + "end";

export async function browserTeam(database: Postgres, browser: Browser) {
  const { running, instance_id } = await seedTeam(database, "team-browser");
  const origin = await webOrigin("127.0.0.1", running.url);
  const alexApi = await signIn(running.url, instance_id, "alex");
  const north = await alexApi.enter("North");
  const south = await alexApi.enter("South");
  const address = (id: string) => `${origin}/instances/${instance_id}/workspaces/${id}`;

  async function open(username: string, viewport: { width: number; height: number }, dark = false) {
    const phone = viewport.width < 640;
    const context = await browser.newContext({
      viewport,
      isMobile: phone,
      hasTouch: true,
      reducedMotion: "reduce",
      colorScheme: dark ? "dark" : "light",
    });
    const page = await context.newPage();
    page.setDefaultTimeout(7000);
    const received = receivedBy(page);
    await page.goto(address(north.context.workspace_id));
    const button = page.getByRole("button", { name: "Sign in", exact: true });
    await button.tap();
    await page.getByLabel("Username").fill(username);
    await page.getByLabel("Password", { exact: true }).fill(workspacePassword);
    await button.tap();
    await page.getByRole("heading", { name: "North", exact: true }).waitFor();
    async function settings() {
      if (phone) await page.getByRole("button", { name: "Open navigation" }).tap();
      await page.getByRole("button", { name: "Settings", exact: true }).tap();
      await page.getByRole("button", { name: "Workspace", exact: true }).tap();
      await page.getByRole("heading", { name: "Team", exact: true }).waitFor();
    }
    const row = (name: string) => page.getByRole("listitem").filter({ hasText: name });
    const role = (name: string) => page.getByRole("combobox", { name: "Role of " + name });
    const says = (text: string | RegExp) => page.getByText(text).waitFor();
    return { page, context, settings, row, role, says, received };
  }

  const alex = await open("alex", { width: 1200, height: 768 });
  /** Who is here, as Alex's page last heard. It says so whenever it asks for news. */
  let heard: string | null | undefined;
  alex.page.on("request", (r) => {
    if (r.url().endsWith("/blocks/changes"))
      heard = (r.postDataJSON() as { people: string | null }).people;
  });
  const cam = await open("cam", { width: 430, height: 800 });
  const dev = await open("dev", { width: 320, height: 420 }, true);

  // Loading keeps the shape of the list. A failure can be retried.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await alex.page.route(
    "**/members",
    async (route) => {
      await held;
      await route.abort();
    },
    { times: 1 },
  );
  await alex.settings();
  await alex.says("Loading the team…");
  await capture(alex.page, "team-loading");
  release();
  await alex.says("Could not load the team.");
  await capture(alex.page, "team-failed");
  await alex.page.getByRole("button", { name: "Retry" }).press("Enter");
  await alex.role("cam").waitFor();
  // Retry is gone, so the keyboard continues from the list's heading.
  await alex.page
    .getByRole("heading", { name: "Team", exact: true })
    .and(alex.page.locator(":focus"))
    .waitFor();
  assert.match(await alex.row("alex").innerText(), /You[\s\S]*Owner/);
  assert.equal(await alex.role("alex").count(), 0);
  assert.equal(await alex.page.getByRole("button", { name: "Remove alex" }).count(), 0);
  await capture(alex.page, "team-owner");

  // Change a role from the keyboard. Cam's open page follows on its next request.
  // Type like a person. Keys a millisecond apart overtake the highlight they move.
  const type = async (key: string) => {
    await delay(100);
    await alex.page.keyboard.press(key);
  };
  await alex.role("cam").focus();
  await type("Enter");
  await alex.page.getByRole("option", { name: "Viewer" }).waitFor();
  assert.deepEqual(await alex.page.getByRole("option").allInnerTexts(), [
    "Admin",
    "Editor",
    "Viewer",
  ]);
  await capture(alex.page, "team-roles");
  await type("ArrowDown");
  await type("Enter");
  await alex.says("cam is now a Viewer.");
  // Focus returns once the list of roles has closed.
  await alex.role("cam").and(alex.page.locator(":focus")).waitFor();
  await cam.settings();
  await cam.page.getByText("viewer", { exact: true }).waitFor();
  await cam.says("Only the Owner and Admins can see and manage members.");
  await capture(cam.page, "team-viewer-430");
  await cam.page.keyboard.press("Escape");

  // The reply is lost after the change is saved, then a request never arrives.
  async function choose(person: typeof alex, name: string, to: string) {
    await person.role(name).tap();
    await person.page.getByRole("option", { name: to }).tap();
  }
  await alex.page.route(
    "**/members/role",
    async (route) => {
      assert.equal((await route.fetch()).status(), 204);
      await route.abort();
    },
    { times: 1 },
  );
  await choose(alex, "cam", "Editor");
  await alex.says("cam is now an Editor.");
  await alex.page.route("**/members/role", (route) => route.abort(), { times: 1 });
  // Screen readers announce only what appears in a region that was there before.
  const regions = await alex.page.evaluateHandle(() => [
    ...Array.from(document.querySelectorAll('[role="alert"]')),
  ]);
  await choose(alex, "cam", "Viewer");
  await alex.says("Could not confirm the change for cam. Try again.");
  const text = "Could not confirm the change for cam";
  assert(
    await regions.evaluate((all, said) => all.some((r) => r.textContent?.includes(said)), text),
    "The failure appeared in a new region",
  );
  assert.equal(await alex.role("cam").innerText(), "Editor");
  await capture(alex.page, "team-unconfirmed");

  // Dev puts the role back before Alex's reply arrives. The message agrees with the list.
  const devNorth = await (await signIn(running.url, instance_id, "dev")).enter("North");
  const setCam = async (to: string) =>
    expect(await devNorth.change((await members(devNorth)).cam!, to), 204);
  const nowViewer = alex.page.getByText("cam is now a Viewer.");
  /** Hold a saved change's reply until `meanwhile` is done, then wait for the list to settle. */
  async function overtaken(url: string, meanwhile: () => unknown, act: () => Promise<void>) {
    await alex.page.route(
      url,
      async (route) => {
        const reply = await route.fetch();
        assert.equal(reply.status(), 204);
        await meanwhile();
        await route.fulfill({ response: reply });
      },
      { times: 1 },
    );
    const list = alex.page.waitForResponse((response) => response.url().endsWith("/members"));
    await act();
    await list;
    await alex.page.locator('[role="combobox"][aria-busy="true"]').waitFor({ state: "detached" });
  }
  await overtaken(
    "**/members/role",
    () => setCam("editor"),
    () => choose(alex, "cam", "Viewer"),
  );
  assert.equal(await alex.role("cam").innerText(), "Editor");
  assert.equal(await nowViewer.count(), 0, "The message contradicts the list");
  // A list that arrives later can also overtake a message.
  await choose(alex, "cam", "Viewer");
  await nowViewer.waitFor();
  await setCam("editor");
  await alex.page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
  await alex.role("cam").filter({ hasText: "Editor" }).waitFor();
  assert.equal(await nowViewer.count(), 0, "The message outlived the role");
  // The page has heard of everything up to now. A change that is taken back at once is no news.
  const owner = await (await signIn(running.url, instance_id, "alex")).enter("North");
  async function caughtUp() {
    const now = { workspace: owner.context, after: 0, wait: false };
    const answer = await expect(await owner.send("blocks/changes", now), 200);
    const { people } = JSON.parse(answer) as { people: string };
    for (const end = Date.now() + 7_000; heard !== people; await delay(20))
      assert(Date.now() < end, "Alex's page never heard of the last change");
  }
  await caughtUp();
  // The change is saved and the list cannot be read. The old list does not hide the result.
  await alex.page.route("**/members", (route) => route.abort());
  await choose(alex, "cam", "Viewer");
  await nowViewer.waitFor();
  await alex.says("Could not check the team. This list may be out of date.");
  await caughtUp();
  // The page hears of the next change too, and cannot read the list then either.
  const unread = alex.page.waitForEvent("requestfailed", (r) => r.url().endsWith("/members"));
  await setCam("editor");
  await unread;
  await caughtUp();
  await alex.page.unroute("**/members");
  await alex.page.getByRole("button", { name: "Retry" }).tap();
  await alex.page.getByRole("button", { name: "Retry" }).waitFor({ state: "hidden" });
  assert.equal(await alex.role("cam").innerText(), "Editor");
  assert.equal(await nowViewer.count(), 0, "The message outlived the retry");

  // An Admin sees a shorter list of roles, and no controls for Owner or Admins.
  await dev.settings();
  await dev.role("cam").scrollIntoViewIfNeeded();
  await fits(dev.page);
  await touchable(dev.page, "dialog");
  await capture(dev.page, "team-admin-320");
  assert.equal(await dev.page.getByRole("combobox", { name: /^Role of/ }).count(), 1);
  assert.equal(await dev.page.getByRole("button", { name: /^Remove / }).count(), 1);
  await dev.role("cam").tap();
  await dev.page.getByRole("option", { name: "Viewer" }).waitFor();
  assert.deepEqual(await dev.page.getByRole("option").allInnerTexts(), ["Editor", "Viewer"]);
  await capture(dev.page, "team-roles-320");
  await dev.page.keyboard.press("Escape");
  await dev.page.getByRole("option").first().waitFor({ state: "hidden" });

  // Removing asks first. Meanwhile the Owner appoints Cam, so it is refused.
  const removeCam = dev.page.getByRole("button", { name: "Remove cam", exact: true });
  const question = dev.page.getByRole("alertdialog", { name: "Remove cam from North?" });
  const confirm = question.getByRole("button", { name: "Remove", exact: true });
  await removeCam.tap();
  await question.waitFor();
  await question.getByRole("button", { name: "Cancel" }).tap();
  await question.waitFor({ state: "hidden" });
  assert(await removeCam.evaluate((el) => el === document.activeElement));
  await removeCam.tap();
  await choose(alex, "cam", "Admin");
  await alex.says("cam is now an Admin.");
  await confirm.tap();
  await question.waitFor({ state: "hidden" });
  await dev.says("You can no longer change cam’s access.");
  assert.equal(await dev.page.getByRole("combobox", { name: /^Role of/ }).count(), 0);
  await choose(alex, "cam", "Editor");
  await alex.says("cam is now an Editor.");
  await dev.page.keyboard.press("Escape");
  await dev.page.getByRole("dialog").waitFor({ state: "hidden" });

  // Remove Cam by touch after one failed attempt.
  await dev.settings();
  await removeCam.tap();
  await dev.page.route("**/members/remove", (route) => route.abort(), { times: 1 });
  await confirm.tap();
  await question.getByText("Could not confirm that cam was removed. Try again.").waitFor();
  await fits(dev.page);
  await touchable(dev.page, "alertdialog");
  await capture(dev.page, "team-remove-320");
  await confirm.tap();
  await dev.says("cam no longer has access to North.");
  assert.equal(await dev.row("cam").count(), 0);
  const team = dev.page.getByRole("heading", { name: "Team", exact: true });
  assert(await team.evaluate((el) => el === document.activeElement));

  // Cam's open page loses North by itself and South still opens.
  const other = await cam.context.newPage();
  other.setDefaultTimeout(7000);
  await other.goto(address(south.context.workspace_id));
  await other.getByRole("heading", { name: "South", exact: true }).waitFor();
  await cam.says("Your access to this workspace ended");
  assert(!(await cam.page.innerText("body")).includes("North"));
  await fits(cam.page);
  await capture(cam.page, "access-ended-430");
  await cam.page.emulateMedia({ colorScheme: "dark" });
  await capture(cam.page, "access-ended-430-dark");
  await other.getByRole("button", { name: /Switch workspace/ }).tap();
  await other.getByRole("menuitem", { name: /South.*Editor/i }).waitFor();
  assert.equal(await other.getByRole("menuitem").count(), 2);
  await other.close();

  // Rejoining does not revive the open page. Cam opens the new membership.
  database.sql(`INSERT INTO memberships (workspace_id, account_id, role)
    SELECT w.id, a.id, 'viewer' FROM workspaces w, accounts a
    WHERE w.name='North' AND a.username='cam'`);
  await cam.page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
  await cam.page.getByRole("button", { name: /Open North/ }).waitFor();
  await cam.says("Your access to this workspace ended");
  await cam.page.getByRole("button", { name: /Open South/ }).tap();
  await cam.page.getByRole("heading", { name: "South", exact: true }).waitFor();
  assert.equal(cam.page.url(), address(south.context.workspace_id));
  await cam.page.goto(address(north.context.workspace_id));
  await cam.page.getByRole("heading", { name: "North", exact: true }).waitFor();
  // Leave and rejoin while the same page waits for changes.
  database.sql(`WITH left_ AS (DELETE FROM memberships m USING workspaces w, accounts a
      WHERE w.id=m.workspace_id AND a.id=m.account_id AND w.name='North' AND a.username='cam')
    SELECT 1`);
  database.sql(`INSERT INTO memberships (workspace_id, account_id, role)
    SELECT w.id, a.id, 'editor' FROM workspaces w, accounts a
    WHERE w.name='North' AND a.username='cam'`);
  await cam.says("Your access to this workspace ended");
  await cam.page.getByRole("button", { name: /Open North/ }).tap();
  await cam.page.getByRole("heading", { name: "North", exact: true }).waitFor();
  // Nothing the instance ever sent Cam named another member.
  const camReceived = await cam.received();
  assert(camReceived.includes('"username":"cam"'));
  for (const name of ["alex", "dev", "bea"]) assert(!camReceived.includes(`"${name}"`));

  // Dev loses the Admin role with Team settings open. The names disappear.
  await choose(alex, "dev", "Editor");
  await alex.says("dev is now an Editor.");
  await dev.page
    .getByText("Only the Owner and Admins can see and manage members.")
    .waitFor({ timeout: 2000 });
  assert(!(await dev.page.innerText("body")).includes("alex"));
  await capture(dev.page, "team-downgraded-320");

  // Remove with the keyboard, in the dark theme.
  await alex.page.emulateMedia({ colorScheme: "dark" });
  await alex.page.getByRole("button", { name: "Remove dev", exact: true }).press("Enter");
  const removal = alex.page.getByRole("alertdialog");
  await removal.waitFor();
  // A destructive question must not start on its destructive answer.
  await removal.getByRole("button", { name: "Cancel" }).and(alex.page.locator(":focus")).waitFor();
  await capture(alex.page, "team-remove-dark");
  await alex.page.keyboard.press("Tab");
  await alex.page.keyboard.press("Enter");
  await alex.says("dev no longer has access to North.");
  await capture(alex.page, "team-owner-dark");
  await alex.page.keyboard.press("Escape");
  await alex.page.getByRole("dialog").waitFor({ state: "hidden" });
  await dev.says("Your access to this workspace ended");
  await dev.says(/Ask the Owner or an Admin/);
  await fits(dev.page);
  await capture(dev.page, "access-ended-320");

  // Cam rejoins before the reply to a removal arrives.
  await alex.settings();
  await overtaken(
    "**/members/remove",
    () =>
      database.sql(`INSERT INTO memberships (workspace_id, account_id, role)
        SELECT w.id, a.id, 'viewer' FROM workspaces w, accounts a
        WHERE w.name='North' AND a.username='cam'`),
    async () => {
      await alex.page.getByRole("button", { name: "Remove cam", exact: true }).tap();
      await removal.getByRole("button", { name: "Remove", exact: true }).tap();
    },
  );
  await removal.waitFor({ state: "hidden" });
  assert.equal(await alex.role("cam").innerText(), "Viewer");
  assert.equal(
    await alex.page.getByText("cam no longer has access to North.").count(),
    0,
    "The message contradicts the list",
  );
  for (const person of [alex, cam, dev]) await person.context.close();

  // The Owner manages a long team from either phone width, in either theme.
  database.sql(`WITH added AS (INSERT INTO accounts (username, email, instance_admin, password_hash)
      SELECT name, name || '@example.test', false, a.password_hash FROM accounts a CROSS JOIN (
        SELECT 'person-' || lpad(n::text, 2, '0') AS name FROM generate_series(1, 14) n
        UNION ALL SELECT '${longName}') people
      WHERE a.username='alex' RETURNING id)
    INSERT INTO memberships (workspace_id, account_id, role)
    SELECT w.id, added.id, 'viewer' FROM workspaces w, added WHERE w.name='North'`);
  for (const [width, dark] of [
    [320, false],
    [430, true],
  ] as const) {
    const owner = await open("alex", { width, height: width === 320 ? 568 : 860 }, dark);
    await owner.settings();
    const last = owner.role(longName);
    await last.scrollIntoViewIfNeeded();
    await fits(owner.page);
    await touchable(owner.page, "dialog");
    await capture(owner.page, `team-long-${String(width)}`);
    await choose(owner, longName, "Editor");
    await owner.says(`${longName} is now an Editor.`);
    // A refusal near the top of a long list stays in sight.
    await owner.page.route("**/members/role", (route) => route.abort(), { times: 1 });
    await choose(owner, "person-01", "Admin");
    const refusal = owner.page.getByText("Could not confirm the change for person-01. Try again.");
    await refusal.waitFor();
    await owner.role("person-01").scrollIntoViewIfNeeded();
    const line = await refusal.boundingBox();
    assert(line && line.y >= 0, "The refusal is above the screen");
    assert(
      line.y + line.height <= owner.page.viewportSize()!.height,
      "The refusal is out of sight",
    );
    await capture(owner.page, `team-long-refused-${String(width)}`);
    // Members are listed by role, so the row moves. Put it back for the next width.
    await choose(owner, longName, "Viewer");
    await owner.says(`${longName} is now a Viewer.`);
    await owner.page.getByRole("button", { name: "Remove " + longName }).tap();
    const box = await owner.page.getByRole("alertdialog").boundingBox();
    assert(box && box.x >= 0 && box.x + box.width <= width, "The question leaves the screen");
    await touchable(owner.page, "alertdialog");
    await capture(owner.page, `team-long-remove-${String(width)}`);
    await owner.context.close();
  }
  await running.stop();
}

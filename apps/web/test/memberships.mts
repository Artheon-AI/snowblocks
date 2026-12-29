import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import {
  claim,
  currentActor,
  identity,
  issueCode,
  launch,
  post,
  recover,
  sessionCookie,
  unnamed,
  workspacePassword,
} from "./support.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

export type Workspace = { workspace_id: string; membership_id: string; name: string; role: string };

export async function setupBusinesses(database: Postgres) {
  const running = await launch(database);
  const instance_id = await identity(running.url);
  const login = { instance_id, username: "alex", password: workspacePassword };
  const cookie = sessionCookie(
    await claim(running.url, { ...login, code: issueCode(database, "alex") }),
  );
  const actor = await currentActor(running.url, cookie);
  const request = { actor, name: "North", creation_id: crypto.randomUUID(), first_setup: true };
  const create = (changes = {}) =>
    post(running.url, "workspaces/create", { ...request, ...changes }, cookie);
  for (const name of [" ", "x".repeat(101), "bad\nname"]) {
    const invalid = await create({ name });
    assert.equal(invalid.status, 422);
    assert.deepEqual(await invalid.json(), { error: "invalid_name" });
  }
  assert.equal((await create({ creation_id: "?" })).status, 400);
  for (const field of ["account_id", "instance_id"]) {
    assert.equal((await create({ actor: { ...actor, [field]: crypto.randomUUID() } })).status, 401);
  }
  database.sql(`CREATE FUNCTION stall_creation() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(20); RETURN NEW; END $$;
    CREATE TRIGGER stalled BEFORE INSERT ON workspaces FOR EACH ROW EXECUTE FUNCTION stall_creation()`);
  const blocked = create();
  for (
    let i = 0;
    !database.sql(
      "SELECT 1 FROM pg_stat_activity WHERE application_name='snowblocks-server' AND wait_event='PgSleep'",
    );
    i++
  ) {
    assert(i < 100, "Creation never reached the blocked statement");
    await delay(30);
  }
  assert.equal((await fetch(running.url + "/api/readiness")).status, 200);
  assert.equal((await blocked).status, 503);
  database.sql("DROP TRIGGER stalled ON workspaces");
  database.sql("ALTER TABLE memberships ADD CONSTRAINT interrupt_owner CHECK(false)");
  assert.equal((await create()).status, 503);
  assert.deepEqual(await (await post(running.url, "workspaces", actor, cookie)).json(), {
    person: unnamed("alex"),
    photo: null,
    can_create: true,
    workspaces: [],
  });
  database.sql("ALTER TABLE memberships DROP CONSTRAINT interrupt_owner");
  const peer = await launch(database);
  const [first, retry] = await Promise.all([
    create(),
    post(peer.url, "workspaces/create", request, cookie),
  ]);
  await peer.stop();
  assert.equal(first.status, 200);
  const north = (await first.json()) as Workspace;
  assert.match(north.workspace_id, /^[0-9a-f-]{36}$/);
  const owned = (name: string) =>
    database.sql(`SELECT m.id FROM memberships m JOIN workspaces w ON w.id=m.workspace_id
      WHERE w.name='${name}' AND m.role='owner'`);
  assert.deepEqual(north, {
    workspace_id: north.workspace_id,
    membership_id: owned("North"),
    name: "North",
    picture: null,
    role: "owner",
    time_zone: "UTC",
    currency: "EUR",
  });
  assert.deepEqual(await retry.json(), north);
  assert.equal((await create({ name: "Changed" })).status, 409);
  assert.equal((await create({ creation_id: crypto.randomUUID() })).status, 409);
  const another = { first_setup: false, name: "South", creation_id: crypto.randomUUID() };
  const south = (await (await create(another)).json()) as Workspace;
  assert.notEqual(south.workspace_id, north.workspace_id);
  assert.deepEqual(south, {
    workspace_id: south.workspace_id,
    membership_id: owned("South"),
    name: "South",
    picture: null,
    role: "owner",
    time_zone: "UTC",
    currency: "EUR",
  });
  await running.stop();
  database.stop();
  database.start();
  const server = await launch(database);
  assert.deepEqual(
    await (await post(server.url, "workspaces/create", request, cookie)).json(),
    north,
  );
  assert.deepEqual(await (await post(server.url, "workspaces", actor, cookie)).json(), {
    person: unnamed("alex"),
    photo: null,
    can_create: true,
    workspaces: [north, south],
  });
  assert.deepEqual(
    await (await post(server.url, "workspaces/create", { ...request, ...another }, cookie)).json(),
    south,
  );
  const signedBackIn = sessionCookie(await post(server.url, "sign-in", login));
  assert.deepEqual(await (await post(server.url, "workspaces", actor, signedBackIn)).json(), {
    person: unnamed("alex"),
    photo: null,
    can_create: true,
    workspaces: [north, south],
  });
  const ready = await fetch(server.url + "/api/readiness", { headers: { cookie } });
  assert.equal(((await ready.json()) as { status: string }).status, "signed_in");
  return { server, north, south, actor, cookie, request };
}

export async function checkMemberships(
  database: Postgres,
  fixture: Awaited<ReturnType<typeof setupBusinesses>>,
) {
  const {
    server: { url },
    north,
    south,
    actor: alex,
    cookie: owner,
    request,
  } = fixture;
  const { instance_id } = alex;
  type Place = Pick<Workspace, "workspace_id" | "membership_id">;
  const open = (
    cookie: string,
    actor: typeof alex,
    { workspace_id, membership_id }: Place,
    intended = workspace_id,
  ) =>
    post(
      url,
      `workspaces/${workspace_id}/open`,
      { actor, workspace_id: intended, membership_id },
      cookie,
    );
  /** The instance's own record of who joined what. */
  const joined = (username: string, workspace: Workspace, role: string) => ({
    ...workspace,
    membership_id: database.sql(`SELECT m.id FROM memberships m JOIN accounts a ON a.id=m.account_id
      WHERE a.username='${username}' AND m.workspace_id='${workspace.workspace_id}'`),
    role,
  });
  assert.deepEqual(await (await open(owner, alex, north)).json(), north);
  assert.equal((await open(owner, alex, north, south.workspace_id)).status, 400);
  for (const field of ["account_id", "instance_id"]) {
    const wrong = { ...alex, [field]: crypto.randomUUID() };
    assert.equal((await open(owner, wrong, north)).status, 401);
    assert.equal((await post(url, "workspaces", wrong, owner)).status, 401);
  }
  for (const [username, expected] of [
    ["bea", [joined("bea", south, "viewer")]],
    ["cam", [joined("cam", north, "editor")]],
    ["dev", [joined("dev", north, "admin")]],
    ["operator", []],
    ["guest", []],
  ] as const) {
    const cookie = sessionCookie(
      await post(url, "sign-in", { instance_id, username, password: workspacePassword }),
    );
    const actor = await currentActor(url, cookie);
    const list = () => post(url, "workspaces", actor, cookie);
    assert.deepEqual(await (await list()).json(), {
      person: unnamed(username),
      photo: null,
      can_create: username === "operator",
      workspaces: expected,
    });
    assert.equal((await open(cookie, alex, north)).status, 401);
    assert.equal((await post(url, "workspaces/create", request, cookie)).status, 401);
    const create = { ...request, actor, first_setup: false, creation_id: crypto.randomUUID() };
    if (username !== "operator")
      assert.equal((await post(url, "workspaces/create", create, cookie)).status, 403);
    const nowhere = { workspace_id: crypto.randomUUID(), membership_id: crypto.randomUUID() };
    // The Owner's own memberships of North and South open nothing for others.
    for (const place of [north, south, nowhere, ...expected]) {
      const response = await open(cookie, actor, place);
      const allowed = expected.find((w) => w === place);
      assert.equal(response.status, allowed ? 200 : 403);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.deepEqual(await response.json(), allowed ?? { error: "forbidden" });
    }
    if (username === "operator") {
      const password = "new synthetic operator passphrase";
      assert.equal(recover(database.socket, username, password), 0);
      assert.equal((await list()).status, 401);
      const renewed = sessionCookie(
        await post(url, "sign-in", { instance_id, username, password }),
      );
      assert.deepEqual(await (await post(url, "workspaces", actor, renewed)).json(), {
        person: unnamed(username),
        photo: null,
        can_create: true,
        workspaces: [],
      });
      for (const workspace of [north, south]) {
        assert.equal((await open(renewed, actor, workspace)).status, 403);
        assert.deepEqual(await (await open(owner, alex, workspace)).json(), workspace);
      }
      database.sql("UPDATE accounts SET instance_admin=false WHERE username='operator'");
      for (const invalid of [{ name: " " }, { creation_id: "?" }]) {
        const body = { ...create, ...invalid };
        assert.equal((await post(url, "workspaces/create", body, renewed)).status, 403);
        assert.equal((await post(url, "workspaces/create", body, cookie)).status, 401);
      }
    }
    if (username === "cam") {
      database.sql(
        "UPDATE memberships SET role='viewer' WHERE account_id=(SELECT id FROM accounts WHERE username='cam')",
      );
      const [place] = expected;
      assert.deepEqual(await (await open(cookie, actor, place)).json(), {
        ...place,
        role: "viewer",
      });
      database.sql(
        "DELETE FROM memberships WHERE account_id=(SELECT id FROM accounts WHERE username='cam')",
      );
      assert.equal((await open(cookie, actor, place)).status, 403);
      assert.deepEqual(await (await list()).json(), {
        ...{ person: unnamed("cam"), photo: null, can_create: false, workspaces: [] },
      });
    }
  }
  // Transfer ownership in the fixture. Even an original creator with
  // instance-wide powers cannot replay a receipt to read a lost business.
  database.sql(`BEGIN;
    DELETE FROM memberships WHERE workspace_id IN (SELECT id FROM workspaces WHERE name='North')
      AND role='owner';
    UPDATE memberships SET role='owner' WHERE account_id=(SELECT id FROM accounts WHERE username='dev');
    COMMIT`);
  assert.equal((await post(url, "workspaces/create", request, owner)).status, 409);
  assert.equal((await open(owner, alex, north)).status, 403);
  assert.deepEqual(await (await open(owner, alex, south)).json(), south);
  const logs =
    fixture.server.logs() + readFileSync(path.join(database.socket, "data/server.log"), "utf8");
  for (const value of [
    workspacePassword,
    owner.split("=")[1]!,
    north.name,
    south.name,
    request.creation_id,
  ]) {
    assert(!logs.includes(value), "Private workspace data in diagnostics");
  }
}

export async function checkIndependentBusiness(
  database: Postgres,
  url: string,
  fixture: Awaited<ReturnType<typeof setupBusinesses>>,
) {
  const instance_id = await identity(url);
  const cookie = sessionCookie(
    await claim(url, {
      instance_id,
      username: "alex",
      password: workspacePassword,
      code: issueCode(database, "independent-business"),
    }),
  );
  const actor = await currentActor(url, cookie);
  database.sql(readFileSync("apps/server/tests/fixtures/businesses.sql", "utf8"));
  database.sql(readFileSync("apps/server/tests/fixtures/team.sql", "utf8"));
  const directory = (await (await post(url, "workspaces", actor, cookie)).json()) as {
    workspaces: Workspace[];
  };
  assert.deepEqual(
    directory.workspaces.map((w) => w.name).sort((a, b) => a.localeCompare(b)),
    ["North", "South"],
  );
  const north = directory.workspaces.find((w) => w.name === "North")!;
  assert.equal(north.role, "owner");
  assert.notEqual(north.workspace_id, fixture.north.workspace_id);
  const { workspace_id, membership_id } = fixture.north;
  const elsewhere = { actor, workspace_id, membership_id };
  assert.equal((await post(url, `workspaces/${workspace_id}/open`, elsewhere, cookie)).status, 403);
  assert.equal((await post(url, "workspaces/create", fixture.request, cookie)).status, 401);
  assert.equal((await post(url, "workspaces", actor, fixture.cookie)).status, 401);
}

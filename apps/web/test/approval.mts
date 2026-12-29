import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";

import type { Browser, Page } from "playwright";

import {
  claim,
  currentActor,
  freePort,
  identity,
  issueCode,
  launch,
  native,
  post,
  recover,
  sessionCookie,
  webOrigin,
  workspacePassword,
  type Session,
} from "./support.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

async function signInForApproval(page: Page, login: { username: string; password: string }) {
  const button = page.getByRole("button", { name: "Sign in", exact: true });
  await page.getByLabel("Username").fill(login.username);
  await page.getByLabel("Password", { exact: true }).fill(login.password);
  await button.tap();
}

export async function checkBrowserApproval(database: Postgres, browser: Browser) {
  const webPort = await freePort();
  const running = await launch(database, 0, undefined, webPort);
  const origin = await webOrigin("127.0.0.1", running.url, webPort);
  const instance_id = await identity(running.url);
  const login = { instance_id, username: "aspen", password: workspacePassword };
  await claim(running.url, { ...login, code: issueCode(database, "approval") });
  const { authorize_url } = (await (
    await fetch(running.url + "/api/client-authorization")
  ).json()) as { authorize_url: string };
  assert.equal(authorize_url, origin + "/authorize");
  // Stands in for the native app's one-time listener.
  const callbacks: URL[] = [];
  let result = "connected";
  const app = createServer((request, response) => {
    callbacks.push(new URL(request.url!, "http://127.0.0.1"));
    response.writeHead(303, { location: authorize_url + "?result=" + result }).end();
  }).listen(0, "127.0.0.1");
  await once(app, "listening");
  const address = app.address();
  assert(address && typeof address !== "string");
  const verifier = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
  const challenge = "2a8abfa8cb9906290437854193ca6bca41d4d4e26d1d454bd66a35158095e737";
  const state = "00112233445566778899aabbccddeeff";
  const link = (changes = {}) =>
    authorize_url +
    "?" +
    String(
      new URLSearchParams({
        instance: instance_id,
        challenge,
        state,
        port: String(address.port),
        ...changes,
      }),
    );
  const context = await browser.newContext({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 320, height: 640 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(link());
  // An email address does as well as the username.
  await signInForApproval(page, { ...login, username: "Aspen@example.test" });
  await page.getByText("2A8A BFA8", { exact: true }).waitFor();
  const allow = page.getByRole("button", { name: "Allow" });
  await allow.focus();
  await page.keyboard.press("Enter");
  await page.getByText("You’re signed in").waitFor();
  assert.equal(page.url(), authorize_url + "?result=connected");
  const approved = callbacks.pop()!;
  assert.equal(approved.pathname, "/callback");
  assert.deepEqual([...approved.searchParams.keys()].sort(), ["code", "instance", "state"]);
  assert.equal(approved.searchParams.get("state"), state);
  const code = approved.searchParams.get("code")!;
  const exchanged = await native(running.url, "client-authorization/exchange", {
    instance_id,
    code,
    verifier,
    port: address.port,
  });
  assert.equal(exchanged.status, 200);
  const { token } = (await exchanged.json()) as { token: string };
  assert(
    !(await page.evaluate(() => JSON.stringify(Object.entries(localStorage)))).includes(token),
  );
  result = "cancelled";
  await page.goto(link());
  await page.getByRole("button", { name: "Cancel" }).tap();
  await page.getByText("Sign-in cancelled").waitFor();
  assert.equal(callbacks.pop()!.searchParams.get("error"), "access_denied");
  await page.goto(link({ instance: crypto.randomUUID() }));
  await page.getByText("The app asked for a different instance").waitFor();
  assert.equal(await allow.count(), 0);
  await page.goto(link({ port: "80" }));
  await page.getByText("This sign-in link isn’t valid").waitFor();
  // A page framing the approval could trick a person into allowing it.
  await page.goto(origin);
  await page.evaluate((src) => {
    const frame = document.createElement("iframe");
    frame.src = src;
    document.body.append(frame);
  }, link());
  await page.frameLocator("iframe").getByText("This sign-in link isn’t valid").waitFor();
  assert.equal(callbacks.length, 0);
  await context.close();
  app.close();
  await running.stop();
}

export async function checkClientAuthorization(database: Postgres, other: string) {
  const running = await launch(database);
  const { url } = running;
  const instance_id = await identity(url);
  const metadata = await fetch(url + "/api/client-authorization");
  assert.equal(metadata.headers.get("cache-control"), "no-store");
  assert.deepEqual(await metadata.json(), {
    instance_id,
    authorize_url: "http://127.0.0.1:5173/authorize",
  });
  const credentials = { instance_id, username: "aspen", password: "synthetic aspen password" };
  const cookie = sessionCookie(
    await claim(url, { ...credentials, code: issueCode(database, "client") }),
  );
  const actor = await currentActor(url, cookie);
  // The digest is a fixed literal for this verifier, computed outside Snowblocks.
  const verifier = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
  const challenge = "2a8abfa8cb9906290437854193ca6bca41d4d4e26d1d454bd66a35158095e737";
  const approval = { actor, challenge, port: 49321 };
  const approve = (changes = {}, proof = cookie, origin = url) =>
    post(url, "client-authorization/approve", { ...approval, ...changes }, proof, origin);
  async function grant(proof = cookie) {
    const response = await approve({}, proof);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const { code } = (await response.json()) as { code: string };
    assert.match(code, /^[0-9a-f]{32}$/);
    return code;
  }
  const exchange = (code: string, changes = {}, extra = {}) =>
    native(
      url,
      "client-authorization/exchange",
      { instance_id, code, verifier, port: 49321, ...changes },
      "",
      { "user-agent": "Snowblocks/99.0.0 (Macintosh)", ...extra },
    );
  for (const [changes, status] of [
    [{ challenge: "short" }, 400],
    [{ port: 80 }, 400],
    [{ port: 70000 }, 400],
    [{ actor: { ...actor, instance_id: crypto.randomUUID() } }, 401],
    [{ actor: { ...actor, account_id: crypto.randomUUID() } }, 401],
  ] as const)
    assert.equal((await approve(changes)).status, status);
  assert.equal((await approve({}, "")).status, 401);
  assert.equal((await approve({}, cookie, "http://127.0.0.1:49321")).status, 400);

  // A page can never collect the credential, even on the instance's own origin.
  const code = await grant();
  for (const extra of [{ origin: url }, { "sec-fetch-site": "same-origin" }])
    assert.equal((await exchange(code, {}, extra)).status, 400);
  const elsewhere = (await (await fetch(other + "/api/readiness")).json()) as {
    instance_id: string;
  };
  assert.notEqual(elsewhere.instance_id, instance_id);
  assert.equal((await exchange(code, { instance_id: elsewhere.instance_id })).status, 403);
  assert.equal(
    (
      await native(other, "client-authorization/exchange", {
        instance_id: elsewhere.instance_id,
        code,
        verifier,
        port: 49321,
      })
    ).status,
    403,
  );
  const redeem = async (approved: string) => {
    const response = await exchange(approved);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert(!response.headers.has("set-cookie"));
    const session = (await response.json()) as { token: string };
    assert.deepEqual(session, { instance_id, token: session.token });
    assert.match(session.token, /^[0-9a-f]{32}$/);
    return session.token;
  };
  const token = await redeem(code);
  const works = async (proof: string) => (await native(url, "sessions", actor, proof)).status;

  // Any wrong binding spends the code. Expiry and replacement end it too.
  const wrong = [{ verifier: verifier.replace("0", "1") }, { port: 49322 }];
  for (const changes of wrong) {
    const attempt = await grant();
    assert.equal((await exchange(attempt, changes)).status, 403);
    assert.equal((await exchange(attempt)).status, 403);
  }
  const expired = await grant();
  database.sql("UPDATE client_grants SET expires_at=now()");
  assert.equal((await exchange(expired)).status, 403);
  const replaced = await grant();
  const extra = await redeem(await grant());
  assert.equal((await exchange(replaced)).status, 403);

  // The client that never saw its session asks again, which ends that session
  // and no other. Someone who only has the code changes nothing.
  for (const changes of wrong) assert.equal((await exchange(code, changes)).status, 403);
  assert.equal(await works(token), 200);
  const lost = await grant();
  const unseen = await redeem(lost);
  assert.equal((await exchange(lost)).status, 403);
  assert.equal(await works(unseen), 401);
  assert.equal((await exchange(lost)).status, 403);
  const racing = await grant();
  const race = await Promise.all([exchange(racing), exchange(racing)]);
  assert.deepEqual(
    race.map((r) => r.status).sort((a, b) => a - b),
    [200, 403],
  );
  const raced = ((await race.find((r) => r.ok)!.json()) as { token: string }).token;
  assert.equal(await works(raced), 401);
  for (const proof of [token, extra]) assert.equal(await works(proof), 200);

  // A native session cannot approve another client or start a new session,
  // even beside a browser's cookie or in place of one.
  const spare = await grant();
  for (const [operation, body] of [
    ["client-authorization/approve", approval],
    ["client-authorization/exchange", { instance_id, code: spare, verifier, port: 49321 }],
    ["sign-in", credentials],
    ["claim", { ...credentials, code: "synthetic-code" }],
  ] as const)
    for (const extraHeaders of [{}, { cookie }]) {
      const refused = await native(url, operation, body, token, extraHeaders);
      assert.equal(refused.status, 403, operation);
      assert.equal(refused.headers.get("cache-control"), "no-store");
      assert(!refused.headers.has("set-cookie"));
    }
  assert.equal((await approve({}, `snowblocks-${instance_id}=${token}`)).status, 401);
  assert.equal((await exchange(spare, { port: 49322 })).status, 403);

  // The native session reads the same account and is revoked on its own.
  const ready = (await (
    await fetch(url + "/api/readiness", { headers: { authorization: "Bearer " + token } })
  ).json()) as { account_id: string };
  assert.equal(ready.account_id, actor.account_id);
  assert.equal((await native(url, "sessions", actor, "invalid")).status, 401);
  assert.equal(
    (await native(url, "sessions", actor, "invalid", { cookie })).status,
    401,
    "A cookie must not rescue a rejected native credential",
  );
  const sessions = (await (await native(url, "sessions", actor, token)).json()) as Session[];
  assert.equal(sessions.length, 3);
  const mine = sessions.find((s) => s.current)!;
  assert.equal(mine.device, "Snowblocks desktop on Mac");
  const revoke = { actor, session_id: mine.id };
  assert.equal((await post(url, "sessions/revoke", revoke, cookie)).status, 204);
  assert.equal((await native(url, "sessions", actor, token)).status, 401);
  assert.equal((await native(url, "sessions", actor, extra)).status, 200);

  // Signing out the approving browser or recovering the account voids a live code.
  const second = sessionCookie(await post(url, "sign-in", credentials));
  const orphaned = await grant(second);
  const list = (await (await post(url, "sessions", actor, second)).json()) as Session[];
  assert.equal(
    (
      await post(
        url,
        "sessions/revoke",
        { actor, session_id: list.find((s) => s.current)!.id },
        second,
      )
    ).status,
    204,
  );
  assert.equal((await exchange(orphaned)).status, 403);
  const recovered = await grant();
  assert.equal(recover(database.socket, "aspen", "another synthetic password"), 0);
  assert.equal((await exchange(recovered)).status, 403);
  assert.equal((await native(url, "sessions", actor, extra)).status, 401);
  await running.stop();
  const logs = running.logs() + readFileSync(path.join(database.socket, "data/server.log"), "utf8");
  for (const value of [token, extra, unseen, code, verifier, challenge, credentials.password])
    assert(!logs.includes(value), "Private authorization data in diagnostics");
}

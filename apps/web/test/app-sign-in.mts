// The desktop app asks for passwords itself. Whatever it gets for one is the session of an app,
// so it can let no other app and no terminal in. Only a browser does that.
import assert from "node:assert/strict";

import {
  addressOf,
  claim,
  currentActor,
  issueCode,
  launch,
  native,
  post,
  sessionCookie,
  workspacePassword,
  type Session,
} from "./support.mts";
import type { Postgres } from "../../../scripts/postgres.ts";
import { inviter } from "./invitations.mts";
import { draw } from "./passwords.mts";
import { expect, signIn } from "./team.mts";
import { terminals } from "./terminals.mts";

const device = { "user-agent": "Snowblocks/0.1.0 (Macintosh)" };

/** The app takes its session from the answer itself. No browser is there to keep the cookie. */
function issued(response: Response) {
  const token = /^__Host-snowblocks-[0-9a-f-]{36}=([0-9a-f]{32});/.exec(
    response.headers.get("set-cookie") ?? "",
  );
  assert(token, "No session came with the answer");
  return token[1]!;
}

export async function checkAppSignIn(database: Postgres) {
  const running = await launch(database);
  const { url } = running;
  const { instance_id } = (await (await fetch(url + "/api/readiness")).json()) as {
    instance_id: string;
  };
  const login = { instance_id, username: "aspen", password: workspacePassword };
  const ask = async (operation: string, body: object, status: number) => {
    const response = await native(url, operation, body, "", device);
    await expect(response, status);
    return response;
  };
  const works = async (actor: object, token: string) =>
    (await native(url, "sessions", actor, token)).status === 200;

  // Something else than 128 random bits is no proof, and the setup code stays good.
  const code = issueCode(database, "app");
  const first = { ...login, email: addressOf("aspen"), code };
  await ask("claim", { ...first, app_proof: "short" }, 400);
  const claimed = issued(await ask("claim", { ...first, app_proof: draw() }, 204));
  const cookie = sessionCookie(await post(url, "sign-in", login));
  const actor = await currentActor(url, cookie);

  await ask("sign-in", { ...login, app_proof: "SHORT".padEnd(32, "0") }, 400);
  const lost = { ...login, app_proof: draw() };
  const unseen = issued(await ask("sign-in", lost, 204));
  assert(await works(actor, unseen));
  // The answer got lost, so the app asks again. The session nobody has ends.
  const signedIn = issued(await ask("sign-in", lost, 204));
  assert(!(await works(actor, unseen)));
  assert(await works(actor, signedIn));

  const workspace = { actor, creation_id: crypto.randomUUID(), name: "North", first_setup: true };
  await expect(await post(url, "workspaces/create", workspace, cookie), 200);
  const aspen = await signIn(url, instance_id, "aspen");
  const { secret } = await inviter(await aspen.enter("North")).link();
  const join = {
    ...{ instance_id, secret, form: draw(), username: "birch", email: addressOf("birch") },
    password: workspacePassword,
  };
  await ask("invitations/join", { ...join, app_proof: "" }, 400);
  const joining = { ...join, app_proof: draw() };
  const missed = issued(await ask("invitations/join", joining, 200));
  const joined = issued(await ask("invitations/join", joining, 200));
  const birch = {
    instance_id,
    account_id: (await signIn(url, instance_id, "birch")).actor.account_id,
  };
  assert(!(await works(birch, missed)));

  // However it began and however it is shown, it lets nobody else in.
  const approval = { challenge: "2a8abfa8cb9906290437854193ca6bca".padEnd(64, "0"), port: 49321 };
  const terminal = terminals(url, { cookie, actor });
  for (const [who, token] of [
    [actor, claimed],
    [actor, signedIn],
    [birch, joined],
  ] as const) {
    const sessions = (await (await native(url, "sessions", who, token)).json()) as Session[];
    const mine = sessions.find(({ current }) => current);
    assert.equal(mine?.device, "Snowblocks desktop on Mac");
    const shown = `__Host-snowblocks-${instance_id}=${token}`;
    await expect(
      await post(url, "client-authorization/approve", { actor: who, ...approval }, shown),
      401,
    );
    const { id } = await terminal.begin();
    await expect(await terminal.answer(id, true, { actor: who, cookie: shown }), 403);
    const answer = { actor: who, request: id, allow: true };
    await expect(await native(url, "terminal-sign-in/answer", answer, token), 403);
    // The browser beside it still does.
    await expect(
      await post(url, "client-authorization/approve", { actor, ...approval }, cookie),
      200,
    );
    await expect(await terminal.answer(id, true), 204);
  }
  await running.stop();
  for (const value of [login.password, lost.app_proof, joining.app_proof, signedIn, joined])
    assert(!running.logs().includes(value), "Something private in the log");
}

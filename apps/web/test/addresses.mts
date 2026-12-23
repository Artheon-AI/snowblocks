import assert from "node:assert/strict";

import { invitee, inviter } from "./invitations.mts";
import { asking, draw, forgive, refused, what } from "./passwords.mts";
import { workspacePassword } from "./support.mts";
import { expect, seedTeam, signIn } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

/** An account has two names, which are worth the same and tell strangers nothing. */
export async function checkAddresses(database: Postgres) {
  const { running, instance_id } = await seedTeam(database, "addresses");
  const { url } = running;
  const ask = asking(url, instance_id);
  const alex = await ask.enter("alex");
  for (const name of ["ALEX", "alex@example.test", "Alex@Example.TEST"])
    assert.deepEqual((await ask.enter(name)).actor, alex.actor, name);

  // A newcomer gives an address of their own. What is refused makes no account.
  const owner = inviter(await (await signIn(url, instance_id, "alex")).enter("North"));
  const { secret } = await owner.link("viewer");
  const form = draw();
  const join = (username: string, email: string) =>
    invitee(url, instance_id).join(secret, username, workspacePassword, "", form, email);
  const accounts = () => Number(database.sql("SELECT count(*) FROM accounts"));
  const before = accounts();
  for (const email of ["", "erin", "erin@", "erin@example", "two words@example.test"])
    await expect(await join("erin", email), 422, refused("invalid_email"));
  await expect(await join("erin", "BEA@example.test"), 409, refused("email_taken"));
  await expect(await join("Bea", "erin@example.test"), 409, refused("username_taken"));
  assert.equal(accounts(), before);
  // Asking for addresses counts like asking for usernames, and both together.
  for (let i = 2; i < 20; i++) {
    database.sql("UPDATE attempts SET at = at - interval '2 minutes' WHERE kind = 'join'");
    const [name, email] = i % 2 ? ["bea", "new@example.test"] : ["new", "bea@example.test"];
    await expect(await join(name!, email!), 409);
  }
  await expect(await join("erin", "erin@example.test"), 429, refused("too_many_today"));
  forgive(database);
  // Whoever sends the form again after a lost reply gets into the account it made.
  const twice = [await join("erin", "Erin@example.test"), await join("erin", "Erin@example.test")];
  for (const response of twice) await expect(response, 200);
  assert.equal(accounts(), before + 1);
  const erin = await ask.enter("erin@EXAMPLE.test");
  assert.equal((await ask.details(erin)).email, "Erin@example.test");

  // Six wrong passwords are six under both names together. Every answer is what two names
  // get that nobody has, also for the right password after that.
  const heard = async (names: string[], last: string) => {
    forgive(database);
    const answers: string[] = [];
    for (let i = 0; i < 14; i++) {
      const response = await ask.login(names[i % 2]!, i < 6 ? "not the password" : last);
      answers.push(`${response.status} ${await response.text()}`);
    }
    return answers;
  };
  const real = await heard(["cam", "cam@example.test"], workspacePassword);
  const invented = await heard(["nobody", "nobody@example.test"], workspacePassword);
  assert.deepEqual(real, invented);
  assert.deepEqual(
    real.map((answer) => answer.slice(0, 3)),
    [...Array.from({ length: 12 }, () => "401"), "429", "429"],
  );
  forgive(database);
  await expect(await ask.login("cam@example.test"), 204);
  // Signing in takes nothing from either name.
  assert.equal(database.sql("SELECT count(*) FROM attempts"), "0");

  // Only the password changes an address, and a session stays.
  const cam = await ask.enter("cam");
  const [old, next] = ["cam@example.test", "cam@new.test"];
  const change = ask.changeEmail;
  await expect(await change(cam, old, next, "a guess"), 422, refused("wrong_password"));
  await expect(await change(cam, old, "cam@new"), 422, refused("invalid_email"));
  await expect(await change(cam, old, "BEA@example.test"), 409, refused("email_taken"));
  await expect(await change({ ...cam, cookie: "" }, old, next), 401);
  await expect(await change({ ...cam, actor: erin.actor }, old, next), 401);
  await expect(await ask.login("cam@example.test"), 204);
  for (let i = 0; i < 2; i++) await expect(await change(cam, old, next), 204);
  assert(await ask.works(cam));
  const details = await ask.details(cam);
  assert.equal(details.email, "cam@new.test");
  assert.deepEqual(what(details), ["email_changed"]);
  assert.equal(details.events[0]!.times, 1, "Repeating it changed something");
  await expect(await ask.login("cam@example.test"), 401);
  assert.deepEqual((await ask.enter("CAM@new.test")).actor, cam.actor);
  // One address for two people who want it at the same moment.
  const both = await Promise.all([
    change(cam, next, "one@new.test"),
    change(erin, "erin@example.test", "one@new.test"),
  ]);
  assert.deepEqual(
    both.map((r) => r.status).sort((a, b) => a - b),
    [204, 409],
  );
  // Nobody who is signed in can go through addresses either.
  forgive(database);
  const now = (await ask.details(cam)).email;
  for (let i = 0; i < 6; i++) await expect(await change(cam, now, "bea@example.test"), 409);
  await expect(await change(cam, now, "bea@example.test"), 429, refused("rate_limited"));
  await running.stop();
  assert(!running.logs().includes("@"), "An address was logged");
}

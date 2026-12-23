import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import type { Browser, Page } from "playwright";

import { invitee, inviter, visitors } from "./invitations.mts";
import { mailAccount, readMessage, startMailServer, type MailServer } from "./mail-server.mts";
import {
  binary,
  freePort,
  launch,
  post as postTo,
  servers,
  stop,
  workspacePassword,
  type Hosting,
} from "./support.mts";
import { capture } from "./station.mts";
import { expect, fits, seedTeam, signIn } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

type Person = Awaited<ReturnType<typeof signIn>>;
type Place = Awaited<ReturnType<Person["enter"]>>;
type Email = {
  email_id: string;
  recipient: string | null;
  state: string;
  problem: string | null;
  next_attempt: string | null;
  earlier: string | null;
};
type Invitation = { invitation_id: string; state: string; role: string; email: Email | null };

export const publicOrigin = "https://snowblocks.test";
const sender = "snowblocks@example.test";
/** What an operator sets to send mail through `server`. */
export function mailSettings(database: Postgres, server: Pick<MailServer, "port">): Hosting {
  const file = path.join(database.socket, "mail-password");
  writeFileSync(file, mailAccount.password + "\n", { mode: 0o600 });
  return {
    SNOWBLOCKS_PUBLIC_ORIGIN: publicOrigin,
    SNOWBLOCKS_SMTP_HOST: "localhost",
    SNOWBLOCKS_SMTP_PORT: String(server.port),
    SNOWBLOCKS_SMTP_TLS: "none",
    SNOWBLOCKS_SMTP_USERNAME: mailAccount.username,
    SNOWBLOCKS_SMTP_PASSWORD_FILE: file,
    SNOWBLOCKS_SMTP_FROM: sender,
  };
}

/** What a manager's client does to invite by email. */
export function mailer(place: Place) {
  const { context: workspace } = place;
  const base = inviter(place);
  const draw = () => randomBytes(16).toString("hex");
  const send = (
    email: string | null,
    { role = "editor", secret = draw(), operation_id = crypto.randomUUID() as string } = {},
  ) => place.send("invitations/create", { workspace, operation_id, secret, role, email });
  const all = async () =>
    JSON.parse(await expect(await base.list(), 200)) as {
      join_address: string;
      email: string;
      invitations: Invitation[];
    };
  return {
    ...{ send, all, revoke: base.revoke },
    replace: (
      { invitation_id }: Invitation,
      email: string | null,
      { secret = draw(), operation_id = crypto.randomUUID() as string } = {},
    ) =>
      place.send("invitations/replace", { workspace, operation_id, secret, invitation_id, email }),
    /** Send the message of an invitation again, after one that failed. */
    again: (
      { invitation_id, email }: Invitation,
      operation_id: string = crypto.randomUUID(),
      email_id = email?.email_id,
    ) => place.send("invitations/resend", { workspace, operation_id, invitation_id, email_id }),
    /** Invite someone and return what the instance answers. */
    async invite(email: string, options?: Parameters<typeof send>[1]) {
      return JSON.parse(await expect(await send(email, options), 200)) as Invitation;
    },
    /** Read the list until the delivery of an invitation is in this state. */
    async reaches({ invitation_id }: Invitation, state: string, seconds = 10) {
      let last: Invitation | undefined;
      for (let i = 0; i < seconds * 20; i++) {
        last = (await all()).invitations.find((one) => one.invitation_id === invitation_id);
        if (last?.email?.state === state) return last;
        await delay(50);
      }
      return assert.fail(`Never became ${state}, but is ${JSON.stringify(last?.email)}`);
    },
  };
}
const secretIn = (link: string) => link.split(".").at(-1)!;
const refused = (error: string) => ({ error });
type Running = Awaited<ReturnType<typeof launch>>;

/** An instance that sends through a mail server of its own, and the people of North. */
async function mailing(
  database: Postgres,
  name: string,
  {
    hosting = {} as Hosting,
    ...options
  }: Parameters<typeof startMailServer>[0] & {
    hosting?: Hosting;
  } = {},
) {
  const post = await startMailServer(options);
  const settings = { ...mailSettings(database, post), ...hosting };
  const started = await seedTeam(database, name, undefined, settings);
  const { instance_id } = started;
  const { port } = started.running;
  let running: Running = started.running;
  const logs: (() => string)[] = [running.logs];
  await ready(running, post);
  const person = (username: string) => signIn(running.url, instance_id, username);
  const north = await (await person("alex")).enter("North");
  const owner = mailer(north);
  return {
    ...{ post, settings, instance_id, url: running.url, person, north, owner },
    ...invitee(running.url, instance_id),
    server: () => running,
    /** Whatever happened to the server, start another one in its place. */
    async restart(hosting: Hosting = settings) {
      running = await launch(database, port, undefined, 5173, hosting);
      logs.push(running.logs);
      return running;
    },
    /**
     * Do not wait for the pause after a failure, or for a server that died. A server looks
     * by itself after a while, and at once when it is told that there is something.
     */
    hurry: (tell = true) =>
      database.sql(`UPDATE invitation_emails SET due_at = now() WHERE state = 'queued';
        UPDATE invitation_emails SET claimed_until = now() WHERE claimed_until IS NOT NULL;
        ${tell ? "NOTIFY snowblocks, 'email'" : ""}`),
    /** Nothing more arrives, although the server had the time. */
    async quiet(count: number) {
      await delay(500);
      assert.equal(post.taken.length, count, "Another message was sent");
    },
    /** End, and look for what must not be anywhere. `kept` are addresses still in use. */
    async finish(secrets: string[] = [], kept: string[] = []) {
      await running.stop();
      await post.close();
      const said =
        logs.map((read) => read()).join("") +
        readFileSync(path.join(database.socket, "data/server.log"), "utf8");
      const stored = database.sql(`SELECT string_agg(e::text, ' ') FROM invitation_emails e
        UNION ALL SELECT string_agg(i::text, ' ') FROM invitations i
        UNION ALL SELECT string_agg(c::text, ' ') FROM changes c`);
      const links = post.taken.map(({ data }) => secretIn(readMessage(data).link));
      assert(links.every((secret) => /^[0-9a-f]{32}$/.test(secret)));
      for (const secret of [...secrets, ...links, mailAccount.password])
        for (const written of [secret, Buffer.from(secret).toString("hex")])
          assert(!(said + stored).includes(written), "A secret was kept");
      for (const address of post.taken.flatMap(({ to }) => to)) {
        assert(!said.includes(address), "A log has an address");
        assert(kept.includes(address) || !stored.includes(address), `${address} was kept`);
      }
      return said;
    },
  };
}
/** The server tried its settings, so that what a check plans is for the messages. */
async function ready(running: Running, post: MailServer) {
  await post.until(() => running.logs().includes("The mail server is ready"), "the mail server");
}
const linkOf = ({ data }: { data: string }) => secretIn(readMessage(data).link);

/** An invitation reaches a mailbox after its sender is gone, and its link works once. */
export async function checkMail(database: Postgres) {
  const place = await mailing(database, "mail");
  const { post, owner, north, person, preview, accept, join, instance_id } = place;
  const { taken } = post;
  const secrets: string[] = [];
  const draw = () => {
    secrets.push(randomBytes(16).toString("hex"));
    return secrets.at(-1)!;
  };

  // The message says who, where, what and until when, and has a link that works.
  const invited = await owner.invite("erin@example.com");
  assert.deepEqual([invited.state, invited.role], ["pending", "editor"]);
  assert.equal(invited.email?.recipient, "erin@example.com");
  const message = await post.next(0);
  assert.deepEqual([message.from, message.to], [sender, ["erin@example.com"]]);
  const read = readMessage(message.data);
  assert(read.link.startsWith(`${publicOrigin}/join#${instance_id}.`), read.link);
  assert.equal(read.subject, "Invitation to “North” on Snowblocks");
  const { headers } = read;
  assert.equal(headers["from"], `Snowblocks <${sender}>`);
  assert.equal(headers["to"], "erin@example.com");
  assert.equal(headers["auto-submitted"], "auto-generated");
  assert.match(headers["message-id"]!, /^<[0-9a-f-]{36}@example\.test>$/);
  assert(Math.abs(Date.parse(headers["date"]!) - Date.now()) < 60_000, headers["date"]);
  assert(headers["content-type"]!.startsWith("multipart/alternative"));
  const { expires_at } = (await owner.all()).invitations[0] as unknown as { expires_at: string };
  const until = new Date(expires_at);
  for (const part of [read.text, read.html]) {
    for (const fact of ["“North”", "“alex”", "Editor", publicOrigin, read.link, "expect this?"])
      assert(part.includes(fact), `The message lacks ${fact}`);
    assert(part.includes(`${until.getUTCDate()} `) && part.includes(" UTC"));
  }
  // Nothing in it is loaded from anywhere, and every link leads to the invitation.
  assert(!/<img|<script|url\(|<link|@import/i.test(read.html));
  const targets = [...read.html.matchAll(/href="([^"]*)"/g)].map((found) => found[1]);
  assert.deepEqual(targets, [read.link, read.link]);
  const accepted = await owner.reaches(invited, "accepted");
  assert.equal(accepted.state, "pending");
  await expect(await join(linkOf(message), "erin"), 200);
  await expect(await join(linkOf(message), "frank"), 410);

  // The copied link and the one that was sent both work, and only one of them once.
  const [guest, bea] = [await person("guest"), await person("bea")];
  for (const first of ["copied", "sent"] as const) {
    const copied = draw();
    const both = await owner.invite("both@example.com", { secret: copied });
    const sent = linkOf(await post.next(taken.length));
    assert.notEqual(sent, copied);
    for (const secret of [copied, sent]) await expect(await preview(secret), 200);
    const [used, other] = first === "copied" ? [copied, sent] : [sent, copied];
    // An address does not say who may use a link.
    await expect(await accept(used, first === "copied" ? guest : bea), 200);
    for (const secret of [used, other])
      await expect(await preview(secret), 410, refused("invitation_used"));
    await expect(await join(other, "frank"), 410, refused("invitation_used"));
    const after = (await owner.all()).invitations.find(
      (i) => i.invitation_id === both.invitation_id,
    );
    assert.equal(after?.email?.recipient, null, "The address stayed after the invitation ended");
  }

  // Names cannot write headers, markup or links, and stay readable.
  const called = (name: string) =>
    database.sql(`UPDATE workspaces SET name = $name$${name}$name$ WHERE name <> 'South'`);
  const send = async () => {
    const count = taken.length;
    await owner.invite("names@example.com");
    return readMessage((await post.next(count)).data);
  };
  called(`<a href="https://evil.example">Click</a>\r\nBcc: evil@example.com`);
  const evil = await send();
  assert(!/^bcc:/im.test(evil.head));
  assert(!evil.html.includes('href="https://evil'));
  assert(!evil.text.includes("https://evil.example") && !evil.text.includes("evil@example.com"));
  assert.equal(evil.html.match(/<a /g)?.length, 2);
  assert.equal(taken.at(-1)!.to.length, 1);
  const long = "Bäckerei & Söhne ".repeat(6).trim().slice(0, 100);
  called(long);
  const wide = await send();
  assert.equal(wide.subject, `Invitation to “${long}” on Snowblocks`);
  assert(wide.html.includes(long.replaceAll("&", "&amp;")) && wide.text.includes(long));
  const lines = taken.at(-1)!.data.split("\r\n");
  assert(lines.every((line) => line.length <= 998));
  called("מאפיית \u202eשלום");
  const hebrew = await send();
  assert(hebrew.html.includes("<bdi>“מאפיית שלום”</bdi>") && !hebrew.text.includes("\u202e"));
  called("North");

  // What is no address makes no invitation. One request has one recipient.
  const before = (await owner.all()).invitations.length;
  for (const wrong of [
    ...["", " ", "erin", "erin@localhost", "erin @example.com", "Erin <erin@example.com>"],
    ...["a@example.com,b@example.com", "a@example.com b@example.com", '"a b"@example.com'],
    ...["a@example.com\r\nBcc: b@example.com", "a@[127.0.0.1]", "ü@example.com"],
    "a".repeat(250) + "@example.com",
  ])
    await expect(await owner.send(wrong), 422, refused("invalid_email"));
  assert.equal((await owner.all()).invitations.length, before);

  // Whether an address belongs to an account changes nothing that anyone could see.
  database.sql("UPDATE accounts SET email = 'cam@example.com' WHERE username = 'cam'");
  const answers = [];
  for (const address of ["cam@example.com", "nobody@example.com"]) {
    const invitation = await owner.invite(address);
    const settled = await owner.reaches(invitation, "accepted");
    const { email, state, role } = settled;
    answers.push({ state, role, email: { ...email, email_id: "", recipient: "" } });
    const parts = readMessage((await post.next(taken.length - 1)).data);
    answers.push(parts.text.replace(parts.link, "").replace(/Works until.*/, ""));
  }
  assert.deepEqual(answers.slice(0, 2), answers.slice(2));

  // A repeated request, however often and at once, sends one message.
  let count = taken.length;
  const [secret, operation_id] = [draw(), crypto.randomUUID()];
  const repeat = () => owner.send("once@example.com", { secret, operation_id });
  const replies = await Promise.all([1, 2, 3, 4, 5].map(repeat));
  const ids = await Promise.all(
    replies.map(async (r) => (JSON.parse(await expect(r, 200)) as Invitation).invitation_id),
  );
  assert.equal(new Set(ids).size, 1);
  await post.next(count);
  await expect(await repeat(), 200);
  await place.quiet(count + 1);
  const reused = refused("operation_reused");
  await expect(await owner.send("else@example.com", { secret, operation_id }), 409, reused);
  await expect(await owner.send(null, { secret, operation_id }), 409, reused);

  // Only managers send, and only what they may invite for.
  const [dev, cam] = [await person("dev"), await person("cam")];
  const admin = mailer(await dev.enter("North"));
  const editor = mailer(await cam.enter("North"));
  const forbidden = refused("forbidden");
  await expect(await editor.send("x@example.com"), 403, forbidden);
  await expect(await editor.send("not an address"), 403, forbidden);
  await expect(await admin.send("x@example.com", { role: "admin" }), 403, forbidden);
  const elsewhere = mailer(await (await person("alex")).enter("South"));
  count = taken.length;
  const nobody = "550 5.1.1 No such user";
  post.plan("rcpt", nobody);
  const failed = await owner.reaches(
    await owner.invite("typo@example.com", { role: "admin" }),
    "failed",
  );
  await expect(await editor.again(failed), 403, forbidden);
  await expect(await admin.again(failed), 403, forbidden);
  const changed = refused("access_changed");
  await expect(await elsewhere.again(failed), 409, changed);
  await expect(await owner.again(failed, "not an operation"), 400);
  await expect(await owner.again(failed, undefined, crypto.randomUUID()), 409, changed);
  // Two windows ask at once, and each of them twice. One message leaves.
  const windows = [crypto.randomUUID(), crypto.randomUUID()];
  const asked = await Promise.all([...windows, ...windows].map((id) => owner.again(failed, id)));
  assert.deepEqual(
    asked.map((r) => r.status).sort((a, b) => a - b),
    [200, 200, 409, 409],
  );
  await owner.reaches(failed, "accepted");
  for (const id of windows) await owner.again(failed, id);
  await place.quiet(count + 1);
  // What was accepted is not sent again. A new invitation is.
  await expect(await owner.again((await owner.all()).invitations[0]!), 409, changed);
  // Whoever lost the right to invite sends nothing any more.
  post.plan("rcpt", nobody);
  const theirs = await admin.reaches(await admin.invite("theirs@example.com"), "failed");
  const team = JSON.parse(await expect(await north.list(), 200)) as Parameters<
    Place["change"]
  >[0][];
  const member = team.find((m) => m.username === "dev")!;
  await expect(await north.change(member, "editor"), 204);
  await expect(await admin.again(theirs), 403, forbidden);
  await expect(await owner.again(theirs), 409, changed);
  await expect(await north.change({ ...member, role: "editor" }, "admin"), 204);
  await place.quiet(count + 1);

  // Managers hear of every step at once. Nobody else hears of any, and no page that
  // follows the workspace is told an address.
  const watch = async (place: Place) => {
    const ask = async (wait: boolean, people?: string) =>
      expect(
        await place.send("blocks/changes", {
          ...{ workspace: place.context, after: 0, wait, people },
        }),
        200,
      );
    const people = async () => (JSON.parse(await ask(false)) as { people: string }).people;
    return { ask, people };
  };
  const [managing, editing] = [await watch(north), await watch(await cam.enter("North"))];
  const theirMark = await editing.people();
  const held = post.hold("content");
  const seen = [await managing.people()];
  const followed = await owner.invite("follow@example.com");
  await held.arrived;
  await owner.reaches(followed, "sending");
  seen.push(await managing.people());
  const news = managing.ask(true, seen[1]);
  held.release();
  const told = await news;
  seen.push((JSON.parse(told) as { people: string }).people);
  assert.equal(new Set(seen).size, 3, "A change of a delivery was not announced");
  assert.equal(await editing.people(), theirMark);
  for (const answer of [
    told,
    await editing.ask(false),
    await expect(await north.open(), 200),
    await expect(await north.send("blocks", { workspace: north.context }), 200),
    await expect(await north.list(), 200),
  ])
    assert(!answer.includes("@example.com"), "An address is in what pages follow");

  // The address goes with the invitation, or a week after it ran out.
  const address = async ({ invitation_id }: Invitation) =>
    database.sql(
      `SELECT coalesce(string_agg(recipient, ','), '') FROM invitation_emails
       WHERE invitation_id = '${invitation_id}'`,
    );
  const [revoked, replaced, old] = [
    await owner.invite("revoked@example.com"),
    await owner.invite("replaced@example.com"),
    await owner.invite("old@example.com"),
  ];
  await owner.reaches(old, "accepted");
  await expect(await owner.revoke(revoked), 204);
  await expect(await owner.replace(replaced, null, { secret: draw() }), 200);
  assert.deepEqual([await address(revoked), await address(replaced)], ["", ""]);
  const age = (of: Invitation, days: number) =>
    database.sql(`UPDATE invitations SET expires_at = now() - interval '${days} days'
      WHERE id = '${of.invitation_id}'`);
  age(old, 6);
  const listed = (await owner.all()).invitations.find((i) => i.invitation_id === old.invitation_id);
  assert.deepEqual([listed?.state, listed?.email?.recipient], ["expired", "old@example.com"]);
  // A manager sends a new one there, whether or not the old one ran out.
  count = taken.length;
  const renewed = JSON.parse(
    await expect(await owner.replace(old, "old@example.com", { secret: draw() }), 200),
  ) as Invitation;
  assert.equal((await post.next(count)).to[0], "old@example.com");
  await owner.reaches(renewed, "accepted");
  age(renewed, 8);
  assert.equal(await address(renewed), "old@example.com");

  // Only so many a day, counted across a restart. Links can still be copied.
  database.sql(`INSERT INTO invitation_emails (invitation_id, workspace_id, operation_id, state,
                                   created_at)
    SELECT '${revoked.invitation_id}', '${north.context.workspace_id}', 'fill-' || n, 'dropped',
      now() - interval '23 hours'
    FROM generate_series(1, 50 - emails_today('${north.context.workspace_id}')::int) n`);
  const limit = refused("email_limit");
  await expect(await owner.send("more@example.com"), 409, limit);
  await place.server().stop();
  await place.restart();
  await post.until(
    () =>
      database.sql(`SELECT count(*) FROM invitation_emails
    WHERE invitation_id = '${renewed.invitation_id}' AND recipient IS NOT NULL`) === "0",
    "tidying",
  );
  await expect(await owner.send("more@example.com"), 409, limit);
  await expect(await owner.again(theirs), 409, limit);
  await expect(await owner.send(null, { secret: draw() }), 200);
  await expect(await elsewhere.send("south@example.com"), 200);
  await post.until(() => taken.some(({ to }) => to[0] === "south@example.com"), "the other one");
  database.sql("UPDATE invitation_emails SET created_at = now() - interval '25 hours'");
  await expect(await owner.send("more@example.com"), 200);
  await post.until(() => taken.some(({ to }) => to[0] === "more@example.com"), "the next day");
  const kept = ["names", "cam", "nobody", "once", "typo", "follow", "south", "more"];
  await place.finish(
    secrets,
    kept.map((name) => name + "@example.com"),
  );
}

/** Whatever the mail server says or does, managers hear what is known and no more. */
export async function checkMailRefusals(database: Postgres) {
  const place = await mailing(database, "refusals");
  const { post, owner, preview } = place;
  const { taken } = post;
  let sent = 0;
  const invite = () => owner.invite(`person${++sent}@example.com`);
  // Only a person can do something about these. The server does not try again.
  for (const [step, answer, problem] of [
    ["connect", "554 5.7.1 Go away", "settings"],
    ["auth", "535 5.7.8 Wrong password for person@example.com", "settings"],
    ["mail", "550 5.7.1 Not from you", "settings"],
    ["rcpt", "550 5.1.1 <person@example.com> does not exist", "address"],
    ["rcpt", "553 5.1.3 Bad address", "address"],
    ["rcpt", "554 5.7.1 Relay access denied", "settings"],
    ["data", "554 5.5.1 No", "refused"],
    ["content", "554 5.6.0 Looks like spam", "refused"],
  ] as const) {
    post.plan(step, answer);
    const { email } = await owner.reaches(await invite(), "failed");
    assert.deepEqual([email?.problem, email?.next_attempt], [problem, null], answer);
  }
  // Someone at the mail server may have read what it refused. That link opens nothing.
  const dead = async (message: { data: string } | undefined) =>
    expect(await preview(linkOf(message!)), 404, refused("invitation_unknown"));
  assert.equal(post.given.length, 1);
  await dead(post.given[0]);
  place.hurry();
  await place.quiet(0);
  // These pass. Nobody has to do anything, and one message arrives in the end.
  for (const [step, answer, problem] of [
    ["connect", "421 4.3.2 Not now", "busy"],
    ["connect", "drop", "unreachable"],
    ["ehlo", "drop", "unreachable"],
    ["auth", "454 4.7.0 Later", "busy"],
    ["mail", "451 4.3.0 Later", "busy"],
    ["rcpt", "450 4.2.0 Greylisted", "busy"],
    ["rcpt", "drop", "unreachable"],
    ["data", "452 4.3.1 Full", "busy"],
    ["data", "drop", "unreachable"],
    ["content", "451 4.3.0 Try again", "busy"],
  ] as const) {
    const count = taken.length;
    post.plan(step, answer);
    const invited = await invite();
    const waiting = async () =>
      (await owner.all()).invitations.find((i) => i.invitation_id === invited.invitation_id)?.email;
    let email = await waiting();
    for (let i = 0; !email?.problem && i < 100; i++) {
      await delay(50);
      email = await waiting();
    }
    assert.deepEqual([email?.state, email?.problem], ["queued", problem], `${step} ${answer}`);
    const pause = Date.parse(email!.next_attempt!) - Date.now();
    assert(pause > 50_000 && pause <= 60_000, `It waits for ${pause} ms`);
    if (step === "content") await dead(post.given.at(-1));
    place.hurry();
    await owner.reaches(invited, "accepted");
    assert.equal(taken.length, count + 1);
    await expect(await preview(linkOf(taken.at(-1)!)), 200);
  }
  // It gives up in the end, after pauses that grow.
  post.plan("rcpt", ...Array.from({ length: 5 }, () => "450 4.2.0 Later" as const));
  let count = taken.length;
  const busy = await invite();
  const pauses: number[] = [];
  for (let attempt = 1; attempt < 5; attempt++) {
    const query = `SELECT extract(epoch FROM due_at - now())::int FROM invitation_emails
      WHERE invitation_id = '${busy.invitation_id}' AND attempts = ${attempt}
      AND state = 'queued' AND problem = 'busy'`;
    await post.until(() => database.sql(query) !== "", `attempt ${attempt}`);
    pauses.push(Math.round(Number(database.sql(query)) / 60));
    place.hurry();
  }
  assert.deepEqual(pauses, [1, 5, 30, 120]);
  const over = await owner.reaches(busy, "failed");
  assert.equal(over.email?.problem, "busy");
  await place.quiet(count);
  // A person starts over, with all attempts.
  await expect(await owner.again(over), 200);
  await owner.reaches(busy, "accepted");
  assert.equal(taken.length, count + 1);

  // The connection ends while the message leaves. Whether it was taken or not, nobody
  // knows, so it is not sent again until a person says so. Then both links work, once.
  for (const answer of ["vanish", "drop"] as const) {
    count = taken.length;
    post.plan("content", answer);
    const invited = await invite();
    const { email } = await owner.reaches(invited, "unknown");
    assert.deepEqual([email?.problem, email?.next_attempt], [null, null]);
    place.hurry();
    const arrived = answer === "vanish" ? 1 : 0;
    await place.quiet(count + arrived);
    const [first] = post.given.slice(-1);
    await expect(await preview(linkOf(first!)), 200);
    const again = (await owner.all()).invitations.find(
      (i) => i.invitation_id === invited.invitation_id,
    )!;
    // What becomes of the next one changes nothing about that, and managers hear of both.
    post.plan("rcpt", "550 5.1.1 No such user");
    await expect(await owner.again(again), 200);
    const both = await owner.reaches(invited, "failed");
    assert.deepEqual([again.email?.earlier, both.email?.earlier], [null, "unknown"]);
    await expect(await preview(linkOf(first!)), 200);
    await expect(await owner.again(both), 200);
    assert.equal((await owner.reaches(invited, "accepted")).email?.earlier, "unknown");
    assert.equal(taken.length, count + arrived + 1);
    const links = taken.slice(count).map(linkOf);
    assert.equal(new Set(links).size, links.length);
    for (const secret of links) await expect(await preview(secret), 200);
    await expect(await place.join(links[0]!, answer), 200);
    for (const secret of links)
      await expect(await preview(secret), 410, refused("invitation_used"));
  }
  // The reasons are in the log, without what the mail server said.
  const said = await place.finish(
    [],
    Array.from({ length: sent }, (_, i) => `person${i + 1}@example.com`),
  );
  assert(said.includes("code=550") && !said.includes("Greylisted") && !said.includes("person"));
}

/** A mail server that stops answering holds nobody up for long. */
export async function checkMailStalls(a: Postgres, b: Postgres) {
  b.start();
  const [before, after] = [await mailing(a, "stall"), await mailing(b, "stall")];
  before.post.plan("rcpt", "stall");
  after.post.plan("content", "stall");
  const [early, late] = [
    await before.owner.invite("early@example.com"),
    await after.owner.invite("late@example.com"),
  ];
  const next = await after.owner.invite("next@example.com");
  await before.owner.reaches(early, "sending");
  await after.owner.reaches(late, "sending");
  // Nothing in the database waits for it, and people can do what they want meanwhile.
  await delay(500);
  for (const database of [a, b])
    assert.equal(
      database.sql(`SELECT count(*) FROM pg_stat_activity
        WHERE application_name = 'snowblocks-server' AND state LIKE 'idle in transaction%'`),
      "0",
    );
  for (const { owner } of [before, after]) {
    const started = performance.now();
    await expect(await owner.revoke(await owner.invite("other@example.com")), 204);
    assert(performance.now() - started < 1500, "The mail server held up a change");
  }
  await Promise.all([
    (async () => {
      await before.post.until(
        () => a.sql("SELECT problem FROM invitation_emails WHERE state = 'queued'") !== "",
        ...(["the end of a stall", 30] as const),
      );
      before.hurry();
      await before.owner.reaches(early, "accepted");
      assert.equal(before.post.taken.length, 1);
    })(),
    (async () => {
      await after.owner.reaches(late, "unknown", 75);
      // The one behind it still leaves.
      await after.owner.reaches(next, "accepted");
      assert.equal(after.post.taken.length, 1);
    })(),
  ]);
  await before.finish([], ["early@example.com"]);
  await after.finish([], ["next@example.com"]);
}

/** An instance whose server dies while it sends. */
async function crashing(database: Postgres) {
  const place = await mailing(database, "crashes");
  let sent = 0;
  const address = () => `crash${++sent}@example.com`;
  const row = (invitation: Invitation) =>
    database.sql(`SELECT state || ' ' || attempts FROM invitation_emails
      WHERE invitation_id = '${invitation.invitation_id}'`);
  const gone = async () => {
    const { url } = place.server();
    for (;;)
      if (
        !(await fetch(url + "/api/health").then(
          () => true,
          () => false,
        ))
      )
        return;
  };
  return {
    ...{ ...place, address, row },
    die: async () => {
      place.server().kill();
      await gone();
    },
    /** End as every check does, with the addresses that were used. */
    finish: (secrets: string[] = []) =>
      place.finish(
        secrets,
        Array.from({ length: sent }, (_, i) => `crash${i + 1}@example.com`),
      ),
  };
}

/** The server dies before the message is handed over, and the next one sends it. */
export async function checkMailCrashes(database: Postgres) {
  const place = await crashing(database);
  const { post, owner, address, row, die } = place;
  const { taken } = post;

  // While it is saved: there is an invitation with its email, or neither of them. The
  // sender hears nothing, asks again, and one message leaves.
  database.sql(`CREATE FUNCTION hold() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(0.6); RETURN NULL; END $$;
    CREATE TRIGGER hold AFTER INSERT ON invitation_emails
    FOR EACH ROW EXECUTE FUNCTION hold()`);
  const request = { secret: randomBytes(16).toString("hex"), operation_id: crypto.randomUUID() };
  const first = address();
  const cut = owner.send(first, request).then(
    () => true,
    () => false,
  );
  await post.until(
    () => database.sql("SELECT 1 FROM pg_stat_activity WHERE wait_event = 'PgSleep'") === "1",
    "the save",
  );
  await die();
  assert.equal(await cut, false);
  await delay(800);
  database.sql("DROP FUNCTION hold CASCADE");
  const saved = (table: string) => database.sql(`SELECT count(*) FROM ${table}`);
  assert.equal(saved("invitations"), saved("invitation_emails"));
  await place.restart();
  await owner.reaches(await owner.invite(first, request), "accepted");
  assert.equal(taken.length, 1);

  // Before the message is handed over, the next server sends it.
  for (const step of ["connect", "auth", "rcpt"] as const) {
    const count: number = taken.length;
    const { arrived } = post.hold(step);
    const invited = await owner.invite(address());
    await arrived;
    await die();
    assert.equal(row(invited), "sending 1");
    await place.restart();
    // Nobody takes it from a server that may still be alive.
    await owner.reaches(invited, "sending");
    await place.quiet(count);
    // Once the next server finds it by itself.
    place.hurry(step !== "connect");
    await owner.reaches(invited, "accepted", 15);
    assert.equal(taken.length, count + 1);
    assert.equal(row(invited), "accepted 2");
  }
  await place.finish([request.secret]);
}

/** The server dies or stops later, and what became of the message is known afterwards. */
export async function checkMailHandovers(database: Postgres) {
  const place = await crashing(database);
  const { post, owner, preview, join, address, row, die } = place;
  const { taken } = post;

  // Once it is handed over nobody knows, whether the mail server has it or not.
  for (const step of ["data", "content"] as const) {
    const count: number = taken.length;
    const { arrived, release } = post.hold(step);
    const invited = await owner.invite(address());
    await arrived;
    await die();
    release();
    const arrives = step === "content" ? 1 : 0;
    await post.until(() => taken.length === count + arrives, "what was handed over");
    await place.restart();
    await owner.reaches(invited, "sending");
    place.hurry();
    await owner.reaches(invited, "unknown");
    await place.quiet(count + arrives);
    if (arrives) await expect(await preview(linkOf(taken.at(-1)!)), 200);
  }
  // It was accepted, and the server died before it could save that.
  database.sql(`CREATE FUNCTION hold() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(30); RETURN NULL; END $$;
    CREATE TRIGGER hold AFTER UPDATE ON invitation_emails
    FOR EACH ROW WHEN (NEW.state = 'accepted') EXECUTE FUNCTION hold()`);
  let count: number = taken.length;
  const unsaved = await owner.invite(address());
  await post.until(
    () => database.sql("SELECT 1 FROM pg_stat_activity WHERE wait_event = 'PgSleep'") === "1",
    "the answer",
  );
  await die();
  database.sql(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity
    WHERE wait_event = 'PgSleep'`);
  database.sql("DROP FUNCTION hold CASCADE");
  assert.equal(row(unsaved), "handed_over 1");
  await place.restart();
  place.hurry();
  await owner.reaches(unsaved, "unknown");
  await place.quiet(count + 1);
  await expect(await join(linkOf(taken.at(-1)!), "unsaved"), 200);

  // The last of several attempts ends with its server. That does not go on for ever.
  const doomed = await (async () => {
    const { arrived } = post.hold("rcpt");
    const invited = await owner.invite(address());
    await arrived;
    await die();
    database.sql(`UPDATE invitation_emails SET attempts = 5
      WHERE invitation_id = '${invited.invitation_id}'`);
    return invited;
  })();
  await place.restart();
  place.hurry();
  assert.equal((await owner.reaches(doomed, "failed", 15)).email?.problem, "unreachable");
  // However an attempt ended, its link is gone unless its message may have left.
  assert.equal(
    database.sql(`SELECT string_agg(DISTINCT state, ' ' ORDER BY state) FROM invitation_emails
      WHERE invitation_behind(secret_hash) IS NOT NULL`),
    "handed_over",
  );

  // One that is told to stop does not wait for a mail server, and leaves nothing unsure
  // that it can put back.
  const stopping = async (step: "rcpt" | "content") => {
    const { arrived } = post.hold(step);
    const invited = await owner.invite(address());
    await arrived;
    const started = performance.now();
    await place.server().stop();
    assert(performance.now() - started < 4000, "The mail server kept it from stopping");
    return invited;
  };
  count = taken.length;
  const early = await stopping("rcpt");
  assert.equal(row(early), "queued 0");
  await place.restart();
  await owner.reaches(early, "accepted");
  assert.equal(taken.length, count + 1);
  const late = await stopping("content");
  assert.equal(row(late), "unknown 1");
  await place.restart();
  await place.quiet(count + 1);

  // Mail was turned off meanwhile. It waits, and leaves once there is mail again.
  const { arrived } = post.hold("connect");
  const waiting = await owner.invite(address());
  await arrived;
  await place.server().stop();
  await place.restart({});
  assert.equal((await owner.all()).email, "off");
  await owner.reaches(waiting, "queued");
  await place.server().stop();
  await place.restart();
  await owner.reaches(waiting, "accepted");
  await place.finish();
}

/** An invitation ends while its message waits or leaves, and two servers share the work. */
export async function checkMailRaces(database: Postgres) {
  const place = await mailing(database, "races");
  const { post, owner, north, preview, person, accept } = place;
  const { taken } = post;
  const guest = await person("guest");
  const team = JSON.parse(await expect(await north.list(), 200)) as Parameters<
    Place["change"]
  >[0][];
  const dev = team.find((m) => m.username === "dev")!;
  const admin = mailer(await (await person("dev")).enter("North"));
  let sent = 0;
  const secrets: string[] = [];
  const invite = async (who = owner) => {
    const secret = randomBytes(16).toString("hex");
    secrets.push(secret);
    const invitation = await who.invite(`race${++sent}@example.com`, { secret });
    return { invitation, secret };
  };
  type Made = Awaited<ReturnType<typeof invite>>;
  const leave = () =>
    database.sql(`DELETE FROM memberships USING accounts a
      WHERE a.id = account_id AND a.username = 'guest'`);
  /** Each way in which an invitation stops working, and what its link says then. */
  const endings: Record<string, [(made: Made) => Promise<unknown>, string]> = {
    revoke: [async ({ invitation }) => expect(await owner.revoke(invitation), 204), "revoked"],
    replace: [
      async ({ invitation }) => expect(await owner.replace(invitation, null), 200),
      "replaced",
    ],
    accept: [async ({ secret }) => expect(await accept(secret, guest), 200), "used"],
    expire: [
      async ({ invitation }) =>
        database.sql(`UPDATE invitations SET expires_at = now()
          WHERE id = '${invitation.invitation_id}'`),
      "expired",
    ],
    suspend: [async () => expect(await north.change(dev, "editor"), 204), "revoked"],
  };
  const restore = async (name: string) => {
    if (name === "accept") leave();
    if (name === "suspend")
      await expect(await north.change({ ...dev, role: "editor" }, "admin"), 204);
  };
  for (const [name, [end, says]] of Object.entries(endings)) {
    const who = name === "suspend" ? admin : owner;
    // While it waits for another attempt.
    let count = taken.length;
    post.plan("rcpt", "450 4.2.0 Later");
    const queued = await invite(who);
    await post.until(
      () =>
        database.sql(`SELECT problem FROM invitation_emails
          WHERE invitation_id = '${queued.invitation.invitation_id}'`) === "busy",
      "the first attempt",
    );
    await end(queued);
    place.hurry();
    await place.quiet(count);
    if (name === "suspend") {
      // It works again, so its message leaves after all.
      await restore(name);
      place.hurry();
      await owner.reaches(queued.invitation, "accepted");
      count++;
    } else await restore(name);

    // While the mail server is thinking, before the message is handed over.
    const before = post.hold("rcpt");
    const sending = await invite(who);
    await before.arrived;
    await end(sending);
    const { steps } = post;
    const data = steps.filter((step) => step === "data").length;
    before.release();
    await place.quiet(count);
    assert.equal(steps.filter((step) => step === "data").length, data, `${name}: it was sent`);
    if (name === "suspend") {
      await restore(name);
      place.hurry();
      await owner.reaches(sending.invitation, "accepted");
      count++;
    } else await restore(name);

    // After that it cannot be called back, and its link is worth what the invitation is.
    const after = post.hold("content");
    const leaving = await invite(who);
    await after.arrived;
    const started = performance.now();
    await end(leaving);
    assert(performance.now() - started < 1500, `${name} waited for the mail server`);
    after.release();
    const link = linkOf(await post.next(count));
    await expect(await preview(link), 410, refused(`invitation_${says}`));
    await post.until(
      () =>
        database.sql(`SELECT state FROM invitation_emails
          WHERE invitation_id = '${leaving.invitation.invitation_id}'`) === "accepted",
      "the outcome",
    );
    await restore(name);
  }
  assert.equal(
    database.sql(`SELECT count(*) FROM invitation_emails e JOIN invitations i
      ON i.id = e.invitation_id WHERE i.ended IS NOT NULL AND e.recipient IS NOT NULL`),
    "0",
  );

  // The answer comes so late that a manager was told nobody knows, and asks again in the
  // same moment. Only the newer one is tried from then on.
  database.sql(`CREATE FUNCTION hold() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(0.6); RETURN NULL; END $$;
    CREATE TRIGGER hold AFTER INSERT ON invitation_emails
    FOR EACH ROW EXECUTE FUNCTION hold()`);
  const late = post.hold("content");
  post.plan("content", "451 4.3.0 Later");
  const { invitation: overtaken } = await invite();
  await late.arrived;
  place.hurry();
  const lost = await owner.reaches(overtaken, "unknown");
  const before = taken.length;
  const asked = owner.again(lost);
  await post.until(
    () => database.sql("SELECT 1 FROM pg_stat_activity WHERE wait_event = 'PgSleep'") === "1",
    "the newer request",
  );
  late.release();
  await expect(await asked, 200);
  database.sql("DROP FUNCTION hold CASCADE");
  await owner.reaches(overtaken, "accepted");
  const states = () =>
    database.sql(`SELECT string_agg(state, ' ' ORDER BY turn) FROM invitation_emails
      WHERE invitation_id = '${overtaken.invitation_id}'`);
  await post.until(() => !states().includes("handed_over"), "the late answer");
  place.hurry();
  await place.quiet(before + 1);
  assert.equal(states(), "failed accepted");

  // Two servers on one database, and whatever is there to send leaves once.
  const peer = await launch(database, 0, undefined, 5173, place.settings);
  await ready(peer, post);
  database.sql("DELETE FROM invitation_emails");
  const count = taken.length;
  const many = await Promise.all(Array.from({ length: 20 }, () => invite()));
  for (const { invitation } of many) await owner.reaches(invitation, "accepted");
  await place.quiet(count + 20);
  // Neither of them began with one that the other had.
  assert.equal(database.sql("SELECT sum(attempts) FROM invitation_emails"), "20");
  const receivers = taken.slice(count).map(({ to }) => to[0]);
  assert.equal(new Set(receivers).size, 20);
  const wrote = (server: Running) => server.logs().match(/The mail server accepted/g)?.length ?? 0;
  assert(wrote(peer) > 0 && wrote(place.server()) > 0, "One server did all the work");
  await peer.stop();
  assert(!peer.logs().includes("@example.com"));
  await place.finish(
    secrets,
    Array.from({ length: sent }, (_, i) => `race${i + 1}@example.com`),
  );
}

/** A workspace changes hands or is deleted while it has emails to send, at each step of one. */
export async function checkMailDeletion(database: Postgres) {
  const place = await mailing(database, "mail-deletion");
  const { post, preview, person } = place;
  const alex = await person("alex");
  const secrets: string[] = [];
  const failed = (problem: string) =>
    post.until(
      () =>
        database.sql("SELECT problem FROM invitation_emails WHERE state = 'queued'") === problem,
      "the first attempt",
    );
  // An email for an Admin waits, and whoever asked for it is not the Owner any more.
  post.plan("rcpt", "450 4.2.0 Later");
  const offered = await place.owner.invite("offered@example.com", { role: "admin" });
  await failed("busy");
  const dev = await (await person("dev")).enter("North");
  const team = JSON.parse(await expect(await dev.list(), 200)) as {
    username: string;
    membership_id: string;
    role: string;
  }[];
  const { membership_id, role: from } = team.find(({ username }) => username === "dev")!;
  await expect(
    await place.north.send("transfer", {
      ...{ workspace: place.north.context, operation_id: crypto.randomUUID() },
      ...{ membership_id, from },
    }),
    204,
  );
  place.hurry();
  await place.quiet(0);
  const held = (await mailer(dev).all()).invitations.find(
    ({ invitation_id }) => invitation_id === offered.invitation_id,
  );
  assert.equal(held?.state, "suspended");
  await expect(await mailer(dev).replace(offered, "offered@example.com"), 200);
  assert.deepEqual((await post.next(0)).to, ["offered@example.com"]);

  /** A business with one email that was asked for, and what its Owner sends to delete it. */
  async function leaving(name: string) {
    const created = await postTo(
      place.url,
      "workspaces/create",
      { actor: alex.actor, name, creation_id: crypto.randomUUID(), first_setup: false },
      alex.cookie,
    );
    assert.equal(created.status, 200);
    const shop = await alex.enter(name);
    const secret = randomBytes(16).toString("hex");
    secrets.push(secret);
    await mailer(shop).invite(`${name.toLowerCase()}@example.com`, { secret });
    return {
      erase: async () => {
        const started = performance.now();
        const body = { workspace: shop.context, operation_id: crypto.randomUUID() };
        await expect(await shop.send("delete", body), 204);
        assert(performance.now() - started < 1500, "Deleting waited for the mail server");
        const { workspace_id } = shop.workspace;
        for (const table of ["invitations", "invitation_emails"])
          assert.equal(
            database.sql(`SELECT count(*) FROM ${table} WHERE workspace_id = '${workspace_id}'`),
            "0",
          );
        await expect(await preview(secret), 404, refused("invitation_unknown"));
      },
    };
  }
  // It waits for another attempt.
  post.plan("rcpt", "450 4.2.0 Later");
  const waiting = await leaving("Waiting");
  await failed("busy");
  await waiting.erase();
  place.hurry();
  await place.quiet(1);
  // The mail server knows for whom it is, and nothing else yet.
  const before = post.hold("rcpt");
  const preparing = await leaving("Preparing");
  await before.arrived;
  await preparing.erase();
  before.release();
  await place.quiet(1);
  // It was handed over, and nobody can call it back. Its link opens nothing.
  const after = post.hold("content");
  const gone = await leaving("Leaving");
  await after.arrived;
  await gone.erase();
  after.release();
  const message = await post.next(1);
  await expect(await preview(linkOf(message)), 404, refused("invitation_unknown"));
  // Whoever sends goes on with what is there for others.
  const other = await place.owner.invite("still@example.com");
  await place.owner.reaches(other, "accepted");
  assert.equal(post.taken.length, 3);
  await place.finish(secrets, ["still@example.com", "offered@example.com"]);
}

/** What an operator sets up wrong is said at the start, and everything else works. */
export async function checkMailSetup(database: Postgres) {
  const place = await mailing(database, "setup");
  const { post, owner, settings } = place;
  const { taken } = post;
  const file = (name: string, content: string | Buffer) => {
    const at = path.join(database.socket, name);
    writeFileSync(at, content);
    return at;
  };
  const logs: string[] = [];
  /** Start with other settings, see what is offered and what the log says. */
  async function start(hosting: Hosting, offered: string, says: string) {
    await place.server().stop();
    const running = await place.restart(hosting);
    await post
      .until(() => running.logs().includes(says), says)
      .catch((error: Error) => assert.fail(`${error.message} in ${running.logs()}`));
    assert.equal((await owner.all()).email, offered, says);
    logs.push(running.logs());
    return running;
  }
  const off = refused("email_off");
  await start({}, "off", "");
  await expect(await owner.send("off@example.com"), 409, off);
  await expect(await owner.send(null), 200);
  const { SNOWBLOCKS_SMTP_HOST: _host, ...hostless } = settings;
  const { SNOWBLOCKS_SMTP_FROM: _from, ...senderless } = settings;
  const { SNOWBLOCKS_SMTP_USERNAME: _name, ...nameless } = settings;
  const wrong: [Hosting, string][] = [
    [hostless, "SNOWBLOCKS_SMTP_HOST is missing"],
    [senderless, "SNOWBLOCKS_SMTP_FROM is missing"],
    [nameless, "belong together"],
    [{ ...settings, SNOWBLOCKS_SMTP_HOST: "smtp://mail.test" }, "without a port or scheme"],
    [{ ...settings, SNOWBLOCKS_SMTP_HOST: "localhost:587" }, "without a port or scheme"],
    [{ ...settings, SNOWBLOCKS_SMTP_HOST: "mail.example.test" }, "a mail server on this computer"],
    [{ ...settings, SNOWBLOCKS_SMTP_PORT: "0" }, "SNOWBLOCKS_SMTP_PORT must be"],
    [{ ...settings, SNOWBLOCKS_SMTP_TLS: "maybe" }, "SNOWBLOCKS_SMTP_TLS must be"],
    [{ ...settings, SNOWBLOCKS_SMTP_FROM: "Us <a@b.test>" }, "one plain address"],
    [{ ...settings, SNOWBLOCKS_SMTP_PASSWORD_FILE: "/missing" }, "cannot be read"],
    [
      { ...settings, SNOWBLOCKS_SMTP_PASSWORD_FILE: file("two", "first secret\nsecond\n") },
      "on one line",
    ],
    [{ ...settings, SNOWBLOCKS_SMTP_CA_FILE: file("ca", "no certificate") }, "PEM format"],
  ];
  for (const [hosting, says] of wrong) await start(hosting, "wrong", says);
  await expect(await owner.send("off@example.com"), 409, off);
  await expect(await owner.send(null), 200);
  assert.equal(taken.length, 0);

  // The settings are fine and the mail server is not there, or does not want them.
  await start(
    { ...settings, SNOWBLOCKS_SMTP_PASSWORD_FILE: file("other", "another secret") },
    ...(["on", 'problem="settings"'] as const),
  );
  const refusedMail = await owner.reaches(await owner.invite("later@example.com"), "failed");
  assert.equal(refusedMail.email?.problem, "settings");
  await start(settings, "on", "The mail server is ready");
  await expect(await owner.again(refusedMail), 200);
  assert.equal((await owner.reaches(refusedMail, "accepted")).state, "pending");

  // An IPv6 address has colons and no port. Nothing listens there.
  await start(
    { ...settings, SNOWBLOCKS_SMTP_HOST: "::1" },
    ...(["on", 'problem="unreachable"'] as const),
  );

  // Certificates count, whichever way the connection gets encrypted.
  const servers = [];
  for (const tls of ["starttls", "tls"] as const) {
    const other = await startMailServer({ tls });
    servers.push(other);
    const secure = {
      ...settings,
      SNOWBLOCKS_SMTP_PORT: String(other.port),
      SNOWBLOCKS_SMTP_TLS: tls,
    };
    // Nobody trusts it, so it gets neither the password nor a message.
    await start(secure, "on", 'problem="settings"');
    const { email } = await owner.reaches(await owner.invite("tls@example.com"), "failed");
    assert.equal(email?.problem, "settings");
    assert(!other.steps.includes("auth"));
    // The right certificate for another name is as bad.
    const trusted = { ...secure, SNOWBLOCKS_SMTP_CA_FILE: file(`${tls}.pem`, other.cert) };
    await start(
      { ...trusted, SNOWBLOCKS_SMTP_HOST: "127.0.0.1" },
      ...(["on", 'problem="settings"'] as const),
    );
    assert(!other.steps.includes("auth"));
    await start(trusted, "on", "The mail server is ready");
    await owner.reaches(await owner.invite("tls@example.com"), "accepted");
    assert.equal(other.taken.length, 1);
  }
  // Without STARTTLS on offer nothing goes on in plain text.
  const { steps } = post;
  const before = steps.filter((step) => step === "auth").length;
  await start({ ...settings, SNOWBLOCKS_SMTP_TLS: "starttls" }, "on", 'problem="settings"');
  assert.equal(steps.filter((step) => step === "auth").length, before);
  const nobody = await startMailServer();
  await nobody.close();
  await start(
    { ...settings, SNOWBLOCKS_SMTP_PORT: String(nobody.port) },
    ...(["on", 'problem="unreachable"'] as const),
  );
  for (const said of logs)
    for (const secret of ["another secret", "first secret", "/missing", mailAccount.username + '"'])
      assert(!said.includes(secret), "A log has a setting");
  for (const server of servers) await server.close();
  await place.finish([], ["later@example.com"]);
  await stopsWhileStarting(database);
}

/** A server that is still waiting for its database stops when it is told to. */
async function stopsWhileStarting(database: Postgres) {
  const [pid] = readFileSync(path.join(database.socket, "data/postmaster.pid"), "utf8").split("\n");
  const port = await freePort();
  // It lets everyone connect and answers nobody.
  process.kill(Number(pid), "SIGSTOP");
  const child = spawn(binary, [], {
    env: {
      ...{ PATH: process.env.PATH, SNOWBLOCKS_DATABASE_SOCKET: database.socket },
      ...{ SNOWBLOCKS_HOST: "127.0.0.1", SNOWBLOCKS_PORT: String(port) },
    },
    stdio: "ignore",
  });
  servers.add(child);
  try {
    let status = "";
    for (let i = 0; status !== "starting" && i < 100; i++) {
      await delay(50);
      const answer = await fetch(`http://127.0.0.1:${port}/api/readiness`).catch(() => undefined);
      status = answer ? ((await answer.json()) as { status: string }).status : "";
    }
    assert.equal(status, "starting");
    const started = performance.now();
    await stop(child);
    assert(performance.now() - started < 3000, "It waited for the database before it stopped");
  } finally {
    process.kill(Number(pid), "SIGCONT");
  }
}

/** A copy of the database does not send what was sent since, once the guide was followed. */
export async function checkMailRestore(database: Postgres) {
  const place = await mailing(database, "mail-restore");
  const { post, owner, preview } = place;
  const { arrived } = post.hold("connect");
  const invited = await owner.invite("copy@example.com");
  await arrived;
  await place.server().stop();
  database.backUp();
  await place.restart();
  await owner.reaches(invited, "accepted");
  assert.equal(post.taken.length, 1);
  await place.server().stop();
  database.restore();
  const guide = readFileSync("docs/restore.md", "utf8");
  database.sql(/```sql\n([^`]+)```/.exec(guide)![1]!);
  await place.restart();
  await place.quiet(1);
  assert.equal(database.sql("SELECT state, recipient FROM invitation_emails"), "dropped|");
  await expect(await preview(linkOf(post.taken[0]!)), 404, refused("invitation_unknown"));
  await place.finish();
}

/** Look at the invitations on a phone, where a finger has to hit every control. */
async function touchable(page: Page, shot: string) {
  await fits(page);
  const section = page.getByRole("region", { name: "Invitations" });
  await section.getByRole("form").scrollIntoViewIfNeeded();
  for (const control of await section
    .locator("button:visible, input:visible:not([aria-hidden=true])")
    .all()) {
    const box = await control.boundingBox();
    const name = await control.evaluate((e) => e.getAttribute("aria-label") ?? e.textContent);
    assert(box && box.height >= 44, `${shot}: ${String(name)} is too small`);
  }
  await capture(page, shot);
}

/** Someone sends an invitation from a page they close, and whoever gets it joins. */
export async function browserMail(database: Postgres, browser: Browser) {
  const post = await startMailServer();
  const { SNOWBLOCKS_PUBLIC_ORIGIN: _, ...hosting } = mailSettings(database, post);
  const { running, instance_id, origin, open, forgets, stored } = await visitors(
    ...([database, browser, "mail-browser", hosting] as const),
  );
  const north = await (await signIn(running.url, instance_id, "alex")).enter("North");
  const owner = mailer(north);
  const address = `${origin}/instances/${instance_id}/workspaces/${north.context.workspace_id}`;
  const enter = async (width: number, height: number, scheme?: "dark") => {
    const visitor = await open(width, height, scheme);
    await visitor.page.goto(address);
    await visitor.button("Sign in").tap();
    await visitor.signIn("alex");
    await visitor.titled("North");
    await visitor.settings();
    await visitor.page.getByRole("heading", { name: "Invitations" }).scrollIntoViewIfNeeded();
    return { ...visitor, email: visitor.page.getByLabel("Email address") };
  };
  const alex = await enter(1200, 860);
  await alex.says("Sending it by email doesn’t limit it to that address.");
  await alex.says(/Only this computer can open links to .*, also those sent by email/);
  await capture(alex.page, "mail-empty");

  // What is no address stays where it was typed, and the keyboard is there.
  await alex.email.pressSequentially("erin@example", { delay: 100 });
  await alex.email.press("Enter");
  await alex.says("Enter one email address, such as name@example.com.");
  await alex.page.locator("input[type=email][aria-invalid=true]:focus").waitFor();
  assert.equal(await alex.email.inputValue(), "erin@example");
  await capture(alex.page, "mail-invalid");
  await alex.email.pressSequentially(".com", { delay: 100 });

  // The reply is lost after it was saved. Trying again sends nothing twice.
  await alex.page.route(
    "**/invitations/create",
    async (route) => {
      assert.equal((await route.fetch()).status(), 200);
      await route.abort();
    },
    { times: 1 },
  );
  const sending = post.hold("content");
  await alex.email.press("Enter");
  await alex.says("Could not confirm the email. Try again. It won’t be sent twice.");
  await alex.button("Send email").press("Enter");
  await alex.says("Invitation for erin@example.com");
  await alex.button("Done").and(alex.page.locator(":focus")).waitFor();
  await sending.arrived;
  await alex.says("Sending…");
  // No picture shows a link that works.
  await alex.page.addStyleTag({ content: "input[readonly] { -webkit-text-security: disc }" });
  await capture(alex.page, "mail-sending");
  sending.release();
  await alex.says("Accepted by the mail server. That doesn’t mean it arrived.");
  await capture(alex.page, "mail-accepted");
  await delay(300);
  assert.equal(post.taken.length, 1);
  assert(!(await stored(alex.page)).includes("erin@example.com"), "The page kept an address");
  const copied = await alex.page.getByLabel("Link to send yourself").inputValue();
  await alex.button("Done").press("Enter");
  await alex.page
    .getByRole("heading", { name: "Invitations" })
    .and(alex.page.locator(":focus"))
    .waitFor();
  await alex.button(/^New email: Editor invitation for erin@example\.com/).waitFor();

  // Someone presses Send and closes the page before anything was sent.
  const phone = await enter(430, 800, "dark");
  await touchable(phone.page, "mail-form-430-dark");
  const before = post.hold("connect");
  await phone.email.fill("frank@example.com");
  const answered = phone.page.waitForResponse("**/invitations/create");
  await phone.button("Send email").tap();
  await answered;
  await phone.context.close();
  await before.arrived;
  before.release();
  const last = await post.next(1);
  assert.deepEqual(last.to, ["frank@example.com"]);
  await alex.button(/^New email: Editor invitation for frank@example\.com/).waitFor();
  await capture(alex.page, "mail-list");

  // Erin follows the link in the message and joins. Then nobody needs the address.
  const [message] = post.taken.map(({ data }) => readMessage(data));
  const { link, html, text } = message!;
  assert(link.startsWith(`${origin}/join#${instance_id}.`), link);
  assert.notEqual(secretIn(link), secretIn(copied));
  const erin = await open(320, 640, "dark");
  await erin.page.goto(link);
  await erin.titled("Join North");
  await erin.page.getByLabel("Username").fill("erin");
  await erin.page.getByLabel("Password", { exact: true }).fill(workspacePassword);
  await erin.button("Create account and join").tap();
  await erin.titled("Welcome to North, erin");
  await alex.says("Accepted by erin");
  assert.equal(await alex.page.getByText("erin@example.com").count(), 0);
  await forgets(secretIn(link), erin, alex);
  await forgets("erin@example.com", erin, alex);
  await erin.page.goto(copied);
  await erin.titled("You’re already in North");
  assert.equal((await owner.all()).invitations.length, 2);

  // The message is readable on its own, narrow and wide, in both themes.
  for (const [width, scheme] of [
    ...([
      [1200, "light"],
      [1200, "dark"],
      [430, "light"],
      [320, "light"],
      [320, "dark"],
    ] as const),
  ]) {
    const context = await browser.newContext({
      ...{ viewport: { width, height: 760 }, colorScheme: scheme, javaScriptEnabled: false },
    });
    const page = await context.newPage();
    const asked: string[] = [];
    page.on("request", (request) => asked.push(request.url()));
    await page.setContent(html.replaceAll(secretIn(link), "0".repeat(32)));
    await page
      .getByRole("heading", { name: "You’re invited to a workspace on Snowblocks" })
      .waitFor();
    await page.getByRole("link", { name: "See the invitation" }).waitFor();
    const size = await page.locator("html").boundingBox();
    assert(size && size.width <= width, "The message is wider than the screen");
    assert.deepEqual(asked, []);
    await capture(page, `message-${width}-${scheme}`);
    await context.close();
  }
  if (process.env.SNOWBLOCKS_SCREENSHOTS)
    writeFileSync(
      path.join(process.env.SNOWBLOCKS_SCREENSHOTS, "message.txt"),
      text.replaceAll(secretIn(link), "SECRET").replaceAll(instance_id, "INSTANCE"),
    );
  await post.close();
}

/** What a screen reader would say by itself from now on: each region that changed, whole. */
async function announced(page: Page) {
  await page.evaluate(() => {
    const said: string[] = [];
    Object.assign(window, { said });
    new MutationObserver((changes) => {
      const regions = new Set(
        changes.map(({ target }) =>
          (target instanceof Element ? target : target.parentElement)?.closest("[role=status]"),
        ),
      );
      // A region that is new with its text is not a change of it.
      for (const region of regions) if (region?.textContent) said.push(region.textContent);
    }).observe(document.body, { ...{ childList: true, subtree: true, characterData: true } });
  });
  return () => page.evaluate(() => (window as unknown as { said: string[] }).said);
}

/** What managers read about each delivery, and the one thing they do next. */
export async function browserMailTrouble(database: Postgres, browser: Browser) {
  const post = await startMailServer();
  const { SNOWBLOCKS_PUBLIC_ORIGIN: _, ...hosting } = mailSettings(database, post);
  const { running, instance_id, origin, open } = await visitors(
    ...([database, browser, "mail-trouble", hosting] as const),
  );
  await ready(running, post);
  const north = await (await signIn(running.url, instance_id, "alex")).enter("North");
  const owner = mailer(north);
  const address = `${origin}/instances/${instance_id}/workspaces/${north.context.workspace_id}`;
  const enter = async (name: string, width: number, height: number, scheme?: "dark") => {
    const visitor = await open(width, height, scheme);
    await visitor.page.goto(address);
    await visitor.button("Sign in").tap();
    await visitor.signIn(name);
    await visitor.titled("North");
    await visitor.settings();
    const item = (of: string) => visitor.page.getByRole("listitem").filter({ hasText: of });
    return { ...visitor, item };
  };
  const [alex, dev] = await Promise.all([
    ...[enter("alex", 1200, 1000), enter("dev", 320, 720, "dark")],
  ] as const);

  // An address with a mistake is corrected where it failed, with the keyboard alone.
  post.plan("rcpt", "550 5.1.1 No such user");
  await owner.invite("erni@example.com");
  for (const { item } of [alex, dev])
    await item("erni@example.com")
      .getByText("Not sent. The mail server refused this address.")
      .waitFor();
  assert.equal(await alex.button(/^Send again/).count(), 0);
  await alex.button(/^Change address/).press("Enter");
  const question = alex.page.getByRole("alertdialog", { name: "Send a new invitation?" });
  const field = question.getByLabel("Email address");
  assert.equal(await field.inputValue(), "erni@example.com");
  await field.fill("erin");
  await field.press("Enter");
  await question.getByText("Enter one email address").waitFor();
  await capture(alex.page, "mail-change");
  await field.fill("erin@example.com");
  await field.press("Enter");
  await question.waitFor({ state: "hidden" });
  await alex.button("Done").and(alex.page.locator(":focus")).waitFor();
  await alex.says("Accepted by the mail server. That doesn’t mean it arrived.");
  await alex.button("Done").press("Enter");
  await dev.item("erin@example.com").waitFor();
  assert.equal(await dev.item("erni@example.com").count(), 0);

  // Two managers want to send the same one again, and the answer to the first is lost.
  const heard = await announced(alex.page);
  post.plan("mail", "550 5.7.1 Not from you");
  await owner.invite("frank@example.com");
  const again = [alex, dev].map(({ item }) =>
    item("frank@example.com").getByRole("button", { name: /^Send again/ }),
  );
  for (const button of again) await button.waitFor();
  await dev.item("frank@example.com").scrollIntoViewIfNeeded();
  await touchable(dev.page, "mail-failed-320-dark");
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await dev.page.route("**/invitations/resend", async (route) => {
    await released;
    await route.continue();
  });
  const count = post.taken.length;
  await again[1]!.tap();
  await alex.page.route(
    "**/invitations/resend",
    async (route) => {
      assert.equal((await route.fetch()).status(), 200);
      await alex.item("frank@example.com").getByText("Accepted by the mail server.").waitFor();
      await route.abort();
    },
    { times: 1 },
  );
  // It was sent and nobody heard. The list settles that, so there is nothing to try again.
  const settled = alex.page.waitForResponse("**/invitations");
  await again[0]!.press("Enter");
  await alex.item("frank@example.com").getByText("Accepted by the mail server.").waitFor();
  await settled;
  await alex.button("Create link").and(alex.page.locator(":not([aria-disabled=true])")).waitFor();
  assert.equal(await alex.page.getByText(/Try again/).count(), 0);
  const focused = () => alex.page.evaluate(() => document.activeElement?.textContent ?? "");
  assert.match(await focused(), /^frank@example\.com/);
  release();
  await dev.says("This invitation was used or changed since you saw it. Check the list.");
  await delay(300);
  assert.equal(post.taken.length, count + 1);

  // Each step was announced once, with whose email it is and nothing else of the list.
  const steps = (await heard()).filter((text) => text.includes("frank@example.com"));
  assert.match(steps.at(-1)!, /^Email to frank@example\.com: Accepted by the mail server\./);
  assert.equal(steps.length, new Set(steps).size, steps.join("\n"));
  assert(steps.every((text) => !text.includes("erin@") && !text.includes("Works until")));

  // The rest of what can be known.
  post.plan("content", "vanish");
  await owner.invite("gail@example.com");
  await alex
    .item("gail@example.com")
    .getByText(/The connection broke while sending/)
    .waitFor();
  // The next one is refused. The one before it may still have arrived, and every message
  // about it says so.
  post.plan("rcpt", "550 5.1.1 No such user");
  const gail = alex.item("gail@example.com");
  await gail.getByRole("button", { name: /^Send again/ }).press("Enter");
  await gail
    .getByText(
      "The last email wasn’t sent. The mail server refused this address. An earlier one may",
    )
    .waitFor();
  await gail.getByRole("button", { name: /^Change address/ }).press("Enter");
  const ending = alex.page.getByRole("alertdialog");
  await ending.getByText("An email to gail@example.com may have arrived. Its link stops").waitFor();
  await capture(alex.page, "mail-ends");
  await alex.button("Cancel").press("Enter");
  await ending.waitFor({ state: "hidden" });
  await gail
    .getByRole("button", { name: /^Change address/ })
    .and(alex.page.locator(":focus"))
    .waitFor();
  post.plan("rcpt", "450 4.2.0 Later");
  const waiting = await owner.invite("hugo@example.com");
  await alex
    .item("hugo@example.com")
    .getByText(/The mail server is busy\. Trying again at/)
    .waitFor();
  await owner.reaches(waiting, "queued");
  await alex.page.getByRole("list", { name: "Invitations" }).scrollIntoViewIfNeeded();
  await capture(alex.page, "mail-states");
  await alex.page.emulateMedia({ colorScheme: "dark" });
  await capture(alex.page, "mail-states-dark");
  await alex.page.emulateMedia({ colorScheme: "light" });
  await fits(alex.page);
  await touchable(dev.page, "mail-states-320-dark");
  // The address has a mistake, and nobody has to wait until the server gives up on it.
  await alex
    .item("hugo@example.com")
    .getByRole("button", { name: /^Change address/ })
    .press("Enter");
  await ending.getByText("The email to hugo@example.com won’t be sent").waitFor();
  await ending.getByLabel("Email address").fill("hugh@example.com");
  const held = post.hold("content");
  await alex.page.keyboard.press("Enter");
  await ending.waitFor({ state: "hidden" });
  await alex.says("Invitation for hugh@example.com");
  await alex.item("hugh@example.com").getByText("Sending…").waitFor();
  held.release();
  await alex.item("hugh@example.com").getByText("Accepted by the mail server.").waitFor();
  // The panel shows the same and does not say it again.
  assert.deepEqual(
    (await heard()).filter((text) => text.startsWith("Accepted")),
    [],
  );
  // Another manager revokes it while the panel is open.
  const hugh = (await owner.all()).invitations.find(
    (i) => i.email?.recipient === "hugh@example.com",
  )!;
  await expect(await owner.revoke(hugh), 204);
  await alex.says("Your invitation: Revoked");
  assert.equal(await alex.button("Copy link").count(), 0);
  assert.equal(await alex.item("hugo@example.com").count(), 0);
  post.plan("rcpt", "450 4.2.0 Later");
  await owner.invite("ivan@example.com");
  await alex
    .item("ivan@example.com")
    .getByText(/Trying again at/)
    .waitFor();

  // Mail is turned off. Links still work, and who can change it hears how.
  const restart = async (settings: Hosting) => {
    for (const child of [...servers]) await stop(child);
    await launch(database, running.port, undefined, Number(new URL(origin).port), settings);
    // Pages read the list every half a minute, and when someone comes back to them.
    for (const { page } of [alex, dev])
      await page.evaluate(() =>
        document.dispatchEvent(new Event("visibilitychange", { bubbles: true })),
      );
  };
  await restart({});
  await alex.says(/This instance doesn’t send email\. Whoever runs it can turn that on/);
  await alex.item("ivan@example.com").getByText("Not sent yet.").waitFor();
  assert.equal(await alex.page.getByLabel("Email address").count(), 0);
  assert.equal(await alex.button(/^(Send|New email|Change)/).count(), 0);
  await dev.page.getByLabel("Email address").waitFor({ state: "detached" });
  assert.equal(await dev.page.getByText(/turn that on/).count(), 0);
  await capture(alex.page, "mail-off");
  await alex.button("Create link").press("Enter");
  await alex.page.getByRole("textbox", { name: /^New link for/ }).waitFor();
  await alex.button("Done").press("Enter");
  await restart({ ...hosting, SNOWBLOCKS_SMTP_TLS: "maybe" });
  await alex.says(/Email is set up wrong on this instance/);
  await restart(hosting);
  await alex.page.getByLabel("Email address").waitFor();
  await post.close();
}

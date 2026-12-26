// The short commands about someone's own account, and those of an instance administrator about the
// accounts of others, against a real instance. What they end is tried from a browser session.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

import { between, released, shell, type Problem } from "./shell.mts";
import { currentActor, post, sessionCookie, workspacePassword, type Session } from "./support.mts";
import { expect, seedTeam } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

type Account = {
  username: string;
  instance_admin: boolean;
  link_until: string | null;
  current: boolean;
};
type Happened = { what: string; times: number; by: { username: string } | null };
type Details = { username: string; name: string; email: string; events: Happened[] };
type Link = { account: { username: string }; link: string; replaced: boolean };
type Sessions = { username: string; sessions: Session[] };
type Where = { where?: { instance: { address: string } } };
type Kept = { sign_ins: { token: string }[] };

export async function checkAccountCommands(database: Postgres) {
  const { running, instance_id } = await seedTeam(database, "account-commands-code");
  const { url } = running;
  const { run, paste, inTerminal, secrets, own, elsewhere } = shell(database, url);
  const passwords = {
    first: "a quiet harbour at dawn",
    second: "lanterns over the meadow",
    third: "nine kettles, one stove",
    fourth: "what the tide left here",
  };
  secrets.push(...Object.values(passwords));

  type How = NonNullable<Parameters<typeof run>[1]>;
  /**
   * The answer without where it acted. Every one of these commands says that, unless nobody could
   * tell what it was.
   */
  function placed<Answer>(args: string[], how: How, output: string) {
    const { where, ...answer } = JSON.parse(output) as Answer & Where;
    if (["account", "admin"].includes(args[0]!) && !output.includes('"error": "usage"'))
      assert.equal(where?.instance.address, how.url ?? url, output);
    return answer as Answer;
  }
  async function done<Answer>(args: string[], how: How = {}) {
    const { code, output, notes } = await run(args, how);
    assert.deepEqual([code, notes], [0, ""], output);
    return placed<Answer>(args, how, output);
  }
  async function fails(code: 1 | 2, error: string, args: string[], how: How = {}) {
    const result = await run(args, how);
    const problem = placed<Problem>(args, how, result.output);
    assert.deepEqual([result.code, problem.error], [code, error], result.output);
    assert(problem.next.length > 10, "It does not say what to do next");
    return problem;
  }
  const as = (username: string, ...args: string[]) => [...args, "--as", username];
  async function signIn(username: string, address = url, password = workspacePassword) {
    const args = ["api", "signIn", "--username", username, "--password", "-"];
    const { code, output } = await run(args, { input: password + "\n", url: address });
    assert.equal(code, 0, output);
  }

  /** Someone's browser. */
  async function browser(username: string, password = workspacePassword) {
    const answer = await post(url, "sign-in", { instance_id, username, password });
    const cookie = sessionCookie(answer);
    const actor = await currentActor(url, cookie);
    return {
      ...{ cookie, actor },
      works: async () => (await post(url, "sessions", actor, cookie)).status === 200,
    };
  }
  const refusedSignIn = async (username: string, password: string) =>
    expect(await post(url, "sign-in", { instance_id, username, password }), 401);
  const lines = (...all: string[]) => ({ input: all.join("\n") + "\n" });

  // Cam signs in the program that people install, with a link that Cam's browser allows.
  const theirs = { program: released };
  const cam = await browser("cam");
  async function signInTerminal(who = cam) {
    const asked = await done<{ link: string }>(["login", url], theirs);
    const request = asked.link.split("/").pop();
    const answer = { actor: who.actor, request, allow: true };
    await expect(await post(url, "terminal-sign-in/answer", answer, who.cookie), 204);
    await done(["login", "--wait", url], theirs);
  }
  await signInTerminal();
  const file = path.join(elsewhere, "settings", "sign-ins.json");
  const kept = readFileSync(file, "utf8");
  secrets.push((JSON.parse(kept) as Kept).sign_ins[0]!.token);

  // A new password from standard input. Browsers are signed out, and this terminal goes on with
  // the session that it has.
  const phone = await browser("cam");
  assert(await phone.works());
  const changed = await done(["account", "password", "-"], {
    ...theirs,
    ...lines(workspacePassword, passwords.first),
  });
  assert.deepEqual(changed, {
    ...{ username: "cam", changed: "password", other_sessions: "ended" },
  });
  assert.deepEqual([await phone.works(), await cam.works()], [false, false]);
  await refusedSignIn("cam", workspacePassword);
  assert.equal(readFileSync(file, "utf8"), kept);
  const { sessions } = await done<Sessions>(["account", "sessions"], theirs);
  assert.deepEqual(
    sessions.map(({ current }) => current),
    [true],
  );
  await browser("cam", passwords.first);

  await signIn("dev");
  // Whatever is no pair of passwords is not sent, and one in the command is not repeated.
  const password = ["account", "password"];
  for (const input of ["", passwords.first, `${passwords.first}\n\n`, "one\ntwo\nthree\n"])
    await fails(2, "no_input", [...password, "-"], { ...theirs, input });
  const alone = await fails(2, "no_input", password, theirs);
  // The instance is only in this shell, so what is suggested names it.
  assert.equal(alone.next_command, `snowblocks account password - --on ${url}`);
  await fails(2, "usage", [...password, passwords.first], theirs);
  await fails(2, "usage", [...password, passwords.first, passwords.second], theirs);
  await fails(2, "usage", as("dev", ...password, passwords.first));

  // Each refusal says what it is about, and nothing changed.
  await signIn("bea");
  const change = (current: string, next: string) => ({ ...lines(current, next) });
  const bea = as("bea", ...password, "-");
  const weak = await fails(1, "invalid_password", bea, change(workspacePassword, "too short"));
  assert.match(weak.next, /15 to 256 characters/);
  const wrong = change(passwords.third, passwords.second);
  const no = await fails(1, "wrong_password", bea, wrong);
  assert.match(no.message, /not your current password/);
  for (let tries = 1; tries < 6; tries++) await fails(1, "wrong_password", bea, wrong);
  // Also with the right one, for a minute.
  const limited = await fails(1, "rate_limited", bea, change(workspacePassword, passwords.second));
  assert.match(`${limited.message} ${limited.next}`, /too many tries.*Wait a minute/);
  await browser("bea");

  // The address needs the password too.
  const email = (address: string) => as("dev", "account", "email", address, "-");
  const right = lines(workspacePassword);
  const { email: before } = await done<Details>(as("dev", "account", "show"));
  const bea_address = (await done<Details>(as("bea", "account", "show"))).email;
  const taken = await fails(1, "email_taken", email(bea_address), right);
  assert.match(taken.message, /Someone here has this email address already/);
  await fails(1, "invalid_email", email("dev"), right);
  await fails(1, "wrong_password", email("dev@new.test"), lines(passwords.first));
  const missing = await fails(2, "no_input", email("dev@new.test").toSpliced(3, 1));
  assert.match(missing.next_command!, /account email dev@new.test - --as dev$/);
  assert.partialDeepStrictEqual(await done(email("dev@new.test"), right), {
    ...{ email: "dev@new.test", was: { email: before } },
  });
  await refusedSignIn(before, workspacePassword);
  await browser("dev@new.test");
  const { events } = await done<Details>(as("dev", "account", "show"));
  assert.partialDeepStrictEqual(events, [{ what: "email_changed", times: 1 }]);

  // The name needs no password, and the instance keeps it without the spaces around it.
  const name = (to: string) => as("dev", "account", "name", to);
  assert.deepEqual(await done(name("  Nora Berg ")), {
    ...{ username: "dev", name: "Nora Berg", was: { name: "dev" } },
  });
  assert.partialDeepStrictEqual(await done(as("dev", "account", "show")), {
    ...{ username: "dev", name: "Nora Berg" },
  });
  for (const no of [" ", "n".repeat(101), "Nora\nBerg", "\u202egreB aroN", "\u200b"]) {
    const { message, next } = await fails(1, "invalid_name", name(no));
    assert.match(`${message} ${next}`, /nothing was changed.*1 to 100 characters/);
  }
  // Another device changes it between the look and the change, so the later one stays.
  const mine = await browser("dev");
  const busy = await between(url, async (address, text) => {
    if (!address.endsWith("/api/account") || !text.includes('"Nora Berg"')) return text;
    const body = { actor: mine.actor, from: "Nora Berg", name: "Nora" };
    await expect(await post(url, "account/name", body, mine.cookie), 204);
    return text;
  });
  await signIn("dev", busy.url);
  const overtaken = await fails(1, "name_changed", name("Dev"), { url: busy.url });
  await busy.close();
  assert.match(overtaken.next, /Look at your account again/);
  assert.equal((await done<Details>(as("dev", "account", "show"))).name, "Nora");

  // In a terminal it asks, shows nothing of what is typed, and wants the new one twice.
  const asks = ["the current password", "at least 15 characters", "once more"] as const;
  const types = (...all: string[]) => ({
    types: all.map((text, i): [string, string] => [asks[i]!, text]),
  });
  const terminal = as("dev", ...password);
  const differ = await inTerminal(
    terminal,
    types(workspacePassword, passwords.second, passwords.third),
  );
  assert.equal(differ.code, 2, differ.text);
  assert.match(differ.text, /✗ The new password was not the same both times/);
  const typed = await inTerminal(
    terminal,
    types(workspacePassword, passwords.second, passwords.second),
  );
  assert.equal(typed.code, 0, typed.text);
  assert.match(typed.text, /✓ Your password is changed\n[^]*signed out everywhere else/);
  for (const line of typed.text.split("\n")) assert(line.length <= 80, line);
  await refusedSignIn("dev", workspacePassword);

  // Whoever stops it with Ctrl-C there sees again what they type. The first line is the terminal
  // before, so that the second one means something.
  const echo = "stty -a | grep -Eo -- '-?echo ' | tr -d ' '";
  const plain = await inTerminal(["account", "--help"], { after: `echo "ended $?"; ${echo}` });
  assert.match(plain.text, /\nended 0\necho\n/);
  const stopped = await inTerminal(terminal, {
    types: [[asks[0], "half of it\u0003"]],
    after: `echo " ended $?"; ${echo}`,
  });
  assert.match(stopped.text, / ended 130\necho\n/);
  assert(!stopped.text.includes("half of it"), stopped.text);
  // A shell shows what is typed as soon as someone comes back from Ctrl-Z.
  const resumed = await inTerminal(terminal, {
    types: [
      [asks[0], "\u001a"],
      ["It is still not shown.", "typed after it"],
      [asks[1], passwords.second],
      [asks[2], passwords.third],
    ],
    after: `stty echo; fg; ${echo}`,
    jobs: true,
  });
  assert.match(resumed.text, /not the same both times[^]*\necho\n/);
  assert(!resumed.text.includes("typed after it"), resumed.text);

  // The answer is lost, and meanwhile nobody finds a password in the list of processes.
  let processes = "";
  const lossy = await between(url, (address, text) => {
    if (!address.endsWith("/account/password")) return text;
    processes = execFileSync("ps", ["-axww", "-o", "command"], { encoding: "utf8" });
    return undefined;
  });
  await signIn("dev", lossy.url, passwords.second);
  const lost = await fails(2, "no_answer", as("dev", ...password, "-"), {
    ...change(passwords.second, passwords.fourth),
    url: lossy.url,
  });
  await lossy.close();
  assert.equal(lost.outcome, "unknown");
  assert.match(processes, /account password - --as dev/);
  for (const secret of secrets) assert(!processes.includes(secret), "A process shows a password");
  await signIn("dev", url, passwords.fourth);
  const look = await paste(lost.next_command!.replace(lossy.url, url));
  const seen = (JSON.parse(look.output) as Details).events;
  assert.partialDeepStrictEqual(seen, [{ what: "password_changed", times: 2 }]);

  // Every session has the name that people see in Settings. Two with the same one are told apart.
  const newer = await browser("cam", passwords.first);
  const end = (session: string) => ["account", "end", session];
  const both = await fails(2, "ambiguous_name", end("Browser"), theirs);
  assert.equal(both.choices!.length, 2);
  for (const { about } of both.choices!) assert.match(about, /^Browser, since .* UTC$/);
  await done(end(both.choices![1]!.id), theirs);
  assert(await newer.works(), "It ended the other one");
  const left = await done<{ ended: Session }>(end("Browser"), theirs);
  assert.partialDeepStrictEqual(left.ended, { device: "Browser", current: false });
  assert.equal(await newer.works(), false);
  await fails(2, "unknown_name", end("Browser"), theirs);

  // Ending the session of this terminal forgets it here as well.
  const own_name = (await done<Sessions>(["account", "sessions"], theirs)).sessions[0]!.device;
  assert.match(own_name, /^CLI on /);
  const out = await done(end(own_name), theirs);
  assert.partialDeepStrictEqual(out, {
    ...{ ended: { current: true }, signed_out: { username: "cam", session: "ended" } },
  });
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { sign_ins: [], waiting: [] });
  await fails(2, "not_signed_in", ["account", "show"], theirs);
  const again = await browser("cam", passwords.first);
  const open = await expect(await post(url, "sessions", again.actor, again.cookie), 200);
  assert.equal((JSON.parse(open) as Session[]).length, 1);

  // An administrator sees every account and makes a link for someone.
  await signIn("alex");
  await signIn("guest");
  const { accounts } = await done<{ accounts: Account[] }>(as("alex", "admin", "list"));
  const account = (all: Account[], name: string) => all.find(({ username }) => username === name);
  assert.partialDeepStrictEqual(account(accounts, "alex"), { instance_admin: true, current: true });
  assert.partialDeepStrictEqual(account(accounts, "guest"), {
    ...{ instance_admin: false, link_until: null, current: false },
  });
  const link = (person: string) => as("alex", "admin", "link", person, "-");
  async function make() {
    const made = await done<Link>(link("GUEST"), right);
    const [, instance, secret] =
      /\/reset#([0-9a-f-]{36})\.([0-9a-f]{32})$/.exec(made.link) ?? assert.fail(made.link);
    assert.equal(instance, instance_id);
    return { ...made, secret: secret! };
  }
  const preview = (secret: string) => post(url, "password/link", { instance_id, secret });
  await fails(1, "wrong_password", link("guest"), lines(passwords.first));
  const first = await make();
  assert.deepEqual([first.account.username, first.replaced], ["guest", false]);
  await expect(await preview(first.secret), 200);
  // Nobody was signed out by the link itself.
  await done(as("guest", "account", "show"));
  const second = await make();
  assert.equal(second.replaced, true);
  await expect(await preview(first.secret), 410, { error: "reset_replaced" });
  const now = (await done<{ accounts: Account[] }>(as("alex", "admin", "list"))).accounts;
  assert(account(now, "guest")!.link_until);
  assert.partialDeepStrictEqual(await done(as("alex", "admin", "unlink", "guest")), {
    stopped: true,
  });
  await expect(await preview(second.secret), 410, { error: "reset_replaced" });
  assert.partialDeepStrictEqual(await done(as("alex", "admin", "unlink", "guest")), {
    stopped: false,
  });
  // What the page behind a link does is proven in passwords-browser.mts. It takes this link too.
  const third = await make();
  await expect(
    await post(url, "password/reset", {
      ...{ instance_id, secret: third.secret, password: passwords.third },
      form: third.secret.replace(/./g, "0"),
    }),
    204,
  );
  await fails(1, "unauthorized", as("guest", "account", "show"));
  await signIn("guest", url, passwords.third);

  // Nobody else may do any of it, and nobody is asked for a password in vain.
  await signIn("cam", url, passwords.first);
  for (const args of [
    ["admin", "list"],
    ["admin", "link", "guest", "-"],
    ["admin", "link", "guest"],
    ["admin", "unlink", "guest"],
    ["admin", "add", "cam", "-"],
    ["admin", "add", "cam"],
    ["admin", "remove", "alex", "-"],
  ]) {
    const { message } = await fails(1, "forbidden", as("cam", ...args), right);
    assert.match(message, /^Only an instance administrator/);
  }

  // Several administrators have the same powers, also over each other. Alex goes on alone.
  const administer = (by: string, what: "add" | "remove", person: string) =>
    as(by, "admin", what, person, "-");
  const people = async () =>
    (await done<{ accounts: Account[] }>(as("alex", "admin", "list"))).accounts;
  await done(administer("alex", "remove", "operator"), right);
  const alone_here = await fails(
    1,
    "last_administrator",
    administer("alex", "remove", "alex"),
    right,
  );
  assert.match(
    `${alone_here.message} ${alone_here.next}`,
    /only instance administrator.*Make someone else/,
  );
  await fails(1, "wrong_password", administer("alex", "add", "guest"), lines(passwords.first));
  assert.equal(account(await people(), "guest")!.instance_admin, false);
  const made = { account: { username: "guest" }, administrator: true };
  assert.partialDeepStrictEqual(await done(administer("alex", "add", "guest"), right), {
    ...{ ...made, changed: true },
  });
  // Nobody types a password for what is so already.
  assert.partialDeepStrictEqual(await done(as("alex", "admin", "add", "guest")), {
    ...{ ...made, changed: false },
  });
  // The other one sees all accounts at once, and no workspace that they do not belong to.
  assert.equal(account(await people(), "guest")!.instance_admin, true);
  await done(as("guest", "admin", "list"));
  const theirs_now = await done<{ workspaces: unknown[] }>(as("guest", "workspace", "list"));
  assert.deepEqual(theirs_now.workspaces, []);
  // What it suggests to them is for this instance.
  const none = await fails(2, "no_workspace", as("guest", "block", "list"));
  assert.match(none.next, / with just snowblocks workspace create NAME /);
  // Each makes a link for the other, but not for themselves.
  const own_link = await fails(2, "forbidden", link("alex"), right);
  assert.match(own_link.next_command!, /account password/);
  await done<Link>(link("guest"), right);
  const by_guest = as("guest", "admin", "link", "alex", "-");
  await done<Link>(by_guest, lines(passwords.third));
  const { events: told } = await done<Details>(as("alex", "account", "show"));
  assert.partialDeepStrictEqual(told, [{ what: "link_made", by: { username: "guest" } }]);
  // It ends with the powers of whoever made it.
  await done(administer("alex", "remove", "guest"), right);
  assert.equal(account(await people(), "alex")!.link_until, null);
  await fails(1, "forbidden", as("guest", "admin", "list"));
  await done(as("alex", "admin", "unlink", "guest"));

  // The same commands answer a person with text.
  const screens: [0 | 1 | 2, string[], RegExp][] = [
    [0, as("dev", "account", "show"), / {2}dev\n\n {2}Name +Nora\n/],
    [
      0,
      as("dev", "account", "name", "Nora Berg"),
      /✓ Your name is Nora Berg now\n[^]*still sign in as dev/,
    ],
    [0, as("alex", "admin", "list"), /dev +Nora Berg/],
    [0, as("dev", "account", "show"), /Email address {2}dev@new\.test\n[^]*You changed your pass/],
    [
      0,
      as("guest", "account", "sessions"),
      /guest {2}1 session\n\n {2}Browser +since .*, this one\n/,
    ],
    [0, as("alex", "admin", "list"), /alex +instance administrator, you\n/],
    [0, as("alex", "admin", "unlink", "guest"), /✓ There was no link for guest/],
    [0, as("alex", "admin", "remove", "guest"), /✓ guest is no instance administrator, as before/],
    [
      0,
      as("guest", "account", "show"),
      /alex removed you as an administrator\n[^]*alex made you an/,
    ],
    [
      2,
      as("dev", "account", "end", "Browser"),
      /✗ More than one[^]*\n {2}[0-9a-f]{8} {2}Browser, since .*\n/,
    ],
    [1, as("cam", "admin", "list"), /✗ Only an instance administrator can see all accounts/],
    [2, as("dev", "account", "end", "Brwser"), /✗ There is no session Brwser[^]*Browser/],
    [0, as("guest", "account", "end", "Browser"), /✓ Ended the session Browser/],
  ];
  for (const [code, args, text] of screens) {
    const shown = await inTerminal(args);
    assert.equal(shown.code, code, shown.text);
    assert.match(shown.text, text);
    for (const line of shown.text.split("\n")) assert(line.length <= 80, line);
  }
  const shown = await inTerminal(as("alex", "admin", "link", "guest"), {
    types: [["your own account", workspacePassword]],
  });
  const [, last] =
    /✓ Made a link for guest\n\n {2}http\S+\/reset#\S+\.([0-9a-f]{32})\n/.exec(shown.text) ??
    assert.fail(shown.text);

  const typing: { types: [string, string][] } = {
    types: [["your own account", workspacePassword]],
  };
  for (const [what, text] of [
    ["add", /✓ guest is an instance administrator now\n[^]*No workspace opens/],
    [
      "remove",
      /✓ guest is no instance administrator any more\n[^]*Their account and workspaces stay/,
    ],
  ] as const) {
    const answer = await inTerminal(as("alex", "admin", what, "guest"), typing);
    assert.equal(answer.code, 0, answer.text);
    assert.match(answer.text, text);
    for (const line of answer.text.split("\n")) assert(line.length <= 80, line);
  }

  const record = readFileSync(path.join(own, ".data/snowblocks/record.jsonl"), "utf8");
  assert(record.includes('"command":"account password"') && record.includes('"admin link"'));
  for (const secret of [...secrets, first.secret, second.secret, third.secret, last!, "too short"])
    assert(!record.includes(secret), "The record keeps a secret");
  await running.stop();
}

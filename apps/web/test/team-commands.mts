// The short commands about workspaces, members and invitations against a real instance, through the
// whole life of a team. Each step is seen by someone else than the person who took it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { between, released, shell, type Problem } from "./shell.mts";
import { workspacePassword } from "./support.mts";
import { seedTeam } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

type Workspace = { workspace_id: string; name: string; role: string };
type Workspaces = { can_create: boolean; workspaces: Workspace[] };
type Members = { members: (Person & { membership_id: string; role: string })[] };
type Person = { username: string; name: string };
type Invitation = { invitation_id: string; role: string; state: string; accepted_by?: Person };
type Invited = { workspace: Workspace; invitation: Invitation; link: string };
type Joined = { workspace: Workspace; joined: boolean };

export async function checkTeamCommands(database: Postgres) {
  const { running, instance_id } = await seedTeam(database, "team-commands-code");
  const { run, paste, inTerminal, own } = shell(database, running.url);

  async function done<Answer>(args: string[], input?: string) {
    const { code, output, notes } = await run(args, input === undefined ? {} : { input });
    assert.deepEqual([code, notes], [0, ""], output);
    return JSON.parse(output) as Answer;
  }
  async function fails(code: 1 | 2, error: string, args: string[], input?: string) {
    const result = await run(args, input === undefined ? {} : { input });
    const problem = JSON.parse(result.output) as Problem;
    assert.deepEqual([result.code, problem.error], [code, error], result.output);
    assert(problem.next.length > 10, "It does not say what to do next");
    return problem;
  }
  const as = (username: string, ...args: string[]) => [...args, "--as", username];
  const signIn = (username: string, url = running.url) =>
    run(["api", "signIn", "--username", username, "--password", "-"], {
      input: workspacePassword + "\n",
      url,
    });
  /** The workspaces of someone, as they see them. */
  async function places(username: string) {
    const { workspaces } = await done<Workspaces>(as(username, "workspace", "list"));
    return Object.fromEntries(workspaces.map(({ name, role }) => [name, role]));
  }
  async function team(username: string, workspace = "Annex") {
    const { members } = await done<Members>(as(username, "member", "list", "-w", workspace));
    return Object.fromEntries(members.map((member) => [member.username, member.role]));
  }
  /** Everything in the links that were made. The record may keep none of it. */
  const secrets: string[] = [];
  async function invite(username: string, role: string, workspace = "Annex") {
    const made = await done<Invited>(as(username, "invite", "create", role, "-w", workspace));
    const [, instance, secret] =
      /\/join#([0-9a-f-]{36})\.([0-9a-f]{32})$/.exec(made.link) ?? assert.fail(made.link);
    assert.equal(instance, instance_id);
    secrets.push(secret!);
    return made;
  }
  for (const username of ["alex", "bea", "cam", "dev", "guest", "operator"])
    assert.equal((await signIn(username)).code, 0);

  // Only an administrator of the instance creates a workspace, and everyone in it hears its name.
  const create = await fails(1, "forbidden", as("cam", "workspace", "create", "Mine"));
  assert.match(create.message, /Only an instance administrator/);
  const made = await done<{ workspace: Workspace }>(as("operator", "workspace", "create", "Shed"));
  assert.partialDeepStrictEqual(made.workspace, { name: "Shed", role: "owner" });
  // The command that confirms is for this workspace, also when another one has its name by then.
  const saved = await fails(2, "not_confirmed", as("operator", "workspace", "delete"));
  await done(as("operator", "workspace", "rename", "Annex", "-w", "Shed"));
  await done(as("operator", "workspace", "create", "Shed"));
  const late = await paste(saved.next_command!);
  assert.equal(late.code, 2, late.output);
  assert.match((JSON.parse(late.output) as Problem).message, /not the name Annex/);
  assert.deepEqual(await places("operator"), { Annex: "owner", Shed: "owner" });
  await done(as("operator", "workspace", "delete", "-w", "Shed", "--confirm", "Shed"));
  assert.deepEqual(await places("operator"), { Annex: "owner" });
  await fails(1, "invalid_name", as("operator", "workspace", "rename", " "));
  // The answer goes on with the new name, and says why it was this workspace.
  for (const name of ["Attic", "Annex"]) {
    const { where } = await done<{ where: { workspace: { name: string; because: string } } }>(
      as("operator", "workspace", "rename", name),
    );
    assert.partialDeepStrictEqual(where.workspace, { name, because: "only" });
  }

  // Someone with an account joins with a link, once. It can be inside a message.
  const editor = await invite("operator", "editor");
  const accept = (username: string) => as(username, "invite", "accept", "-");
  const joined = await done<Joined>(accept("cam"), `Hi Cam,\nplease join: ${editor.link}.\nBye\n`);
  assert.partialDeepStrictEqual(joined, { joined: true, workspace: { role: "editor" } });
  assert.deepEqual(await team("operator"), { operator: "owner", cam: "editor" });
  await fails(1, "invitation_used", accept("guest"), editor.link);
  assert.equal((await places("cam")).Annex, "editor");
  const { invitations } = await done<{ invitations: Invitation[] }>(
    as("operator", "invite", "list", "-w", "Annex"),
  );
  assert.partialDeepStrictEqual(invitations, [
    { state: "accepted", accepted_by: { username: "cam" } },
  ]);

  // A renewed or revoked link does not work any more. The start of its ID is enough to name it.
  const first = await invite("operator", "admin");
  const short = first.invitation.invitation_id.slice(0, 8);
  const second = await done<Invited>(as("operator", "invite", "renew", short));
  secrets.push(second.link.slice(-32));
  assert.notEqual(second.link, first.link);
  await fails(1, "invitation_replaced", accept("dev"), first.link);
  await done<Joined>(accept("dev"), second.link);
  assert.equal((await team("dev")).dev, "admin");
  const again = await invite("dev", "viewer");
  const member = await done<Joined>(accept("cam"), again.link);
  assert.partialDeepStrictEqual(member, { joined: false, workspace: { role: "editor" } });
  await done(as("dev", "invite", "revoke", again.invitation.invitation_id, "-w", "Annex"));
  await fails(1, "invitation_revoked", accept("guest"), again.link);
  assert.deepEqual(await places("guest"), {});
  await fails(
    1,
    "invitation_unknown",
    accept("guest"),
    again.link.replace(/.{32}$/, "0".repeat(32)),
  );

  // The link stays out of arguments, and nothing waits for it without a terminal.
  const typed = await run(as("guest", "invite", "accept", again.link));
  assert.equal(typed.code, 2);
  assert(!typed.output.includes(again.link.slice(-32)), "It repeats the link");
  const alone = await fails(2, "no_input", as("guest", "invite", "accept"));
  assert.match(alone.next_command!, /invite accept -/);
  await fails(2, "no_link", accept("guest"), "https://example.com/join\n");
  const elsewhere = again.link.replace(instance_id, crypto.randomUUID());
  await fails(2, "other_instance", accept("guest"), elsewhere);

  // In a terminal it is asked for, and typing it shows nothing.
  const last = await invite("dev", "viewer");
  const asked = await inTerminal(as("guest", "invite", "accept"), {
    types: [["  > ", last.link]],
  });
  assert.equal(asked.code, 0, asked.text);
  assert.match(asked.text, /✓ Joined Annex as a Viewer/);
  assert(!asked.text.includes(last.link.slice(-32)), "It shows the link");

  const nothing = await inTerminal(as("guest", "invite", "accept"));
  assert.equal(nothing.code, 2, nothing.text);
  assert.match(nothing.text, /✗ There was no invitation link/);

  // Everyone is refused what they may not do, and reads who may.
  const refusals: [string, string[], RegExp][] = [
    ["guest", ["invite", "create", "viewer"], /Admins[^]*You are a Viewer in Annex/],
    ["guest", ["invite", "list"], /Only the Owner and Admins[^]*You are a Viewer/],
    ["dev", ["invite", "create", "admin"], /only the Owner[^]*You are an Admin/i],
    ["dev", ["member", "role", "operator", "viewer"], /Owner[^]*You are an Admin/],
    ["cam", ["member", "role", "guest", "editor"], /Owner[^]*You are an Editor/],
    ["cam", ["member", "remove", "guest", "--confirm", "guest"], /Owner[^]*You are an Editor/],
    ["dev", ["member", "remove", "operator", "--confirm", "operator"], /Owner[^]*an Admin/],
    [
      "operator",
      ["member", "role", "operator", "admin"],
      /You are the Owner[^]*workspace transfer/,
    ],
    ["operator", ["member", "remove", "operator", "--confirm", "operator"], /Owner[^]*transfer/],
    ["cam", ["workspace", "rename", "Mine"], /Only the Owner and Admins[^]*an Editor/],
    ["dev", ["workspace", "delete", "--confirm", "Annex"], /Only the Owner[^]*an Admin/],
    ["cam", ["workspace", "transfer", "guest", "--confirm", "Annex"], /Only the Owner/],
    ["dev", ["workspace", "transfer", "cam", "--confirm", "Annex"], /Only the Owner/],
  ];
  const before = await team("operator");
  assert.deepEqual(before, { operator: "owner", dev: "admin", cam: "editor", guest: "viewer" });
  // Everyone sees who else is there.
  for (const username of ["cam", "guest"]) assert.deepEqual(await team(username), before);
  for (const [username, args, text] of refusals) {
    const { message, next } = await fails(1, "forbidden", as(username, ...args, "-w", "Annex"));
    assert.match(`${message}\n${next}`, text);
  }
  // Nobody is asked for a name first, only to be refused after it.
  const vain = as("dev", "workspace", "delete", "-w", "Annex");
  assert.match((await fails(2, "forbidden", vain)).next, /You are an Admin in Annex/);
  await fails(
    1,
    "owner_must_transfer",
    as("operator", "workspace", "leave", "--confirm", "Annex", "-w", "Annex"),
  );
  await fails(2, "owner_must_transfer", as("operator", "workspace", "leave", "-w", "Annex"));

  await done(as("operator", "member", "role", "GUEST", "editor", "-w", "Annex"));
  assert.equal((await places("guest")).Annex, "editor");

  /**
   * One of the four commands that cannot be taken back. It does nothing without the right name, and
   * the command in the answer then does it.
   */
  async function risky(username: string, args: string[], name: string, about: RegExp) {
    const command = as(username, ...args, "-w", "Annex");
    const people = await team("dev");
    const missing = await fails(2, "not_confirmed", command);
    assert.equal(missing.outcome, "not_run");
    assert.match(missing.next, about);
    const wrong = await fails(2, "not_confirmed", [...command, "--confirm", "North"]);
    assert.equal(wrong.next_command, missing.next_command);
    await fails(2, "not_confirmed", [...command, "--confirm", ""]);
    const none = await inTerminal(command);
    const other = await inTerminal(command, { types: [["  > ", "North"]] });
    const empty = await inTerminal(command, { types: [["  > ", ""]] });
    for (const { code, text } of [none, other, empty]) {
      assert.equal(code, 2, text);
      assert.match(text.replace(/\s+/g, " "), about);
      assert.match(text, /✗ Nothing was changed/);
      for (const line of text.split("\n")) assert(line.length <= 80, line);
    }
    // An agent in a terminal is not asked either.
    const json = await inTerminal([...command, "--json"], { types: [["  > ", name]] });
    assert.equal((JSON.parse(json.text) as Problem).error, "not_confirmed");
    assert.deepEqual(await team("dev"), people);
    return missing.next_command!;
  }
  const remove = ["member", "remove", "cam"];
  const gone = await paste(await risky("operator", remove, "cam", /cam loses access to Annex/));
  assert.equal(gone.code, 0, gone.output);
  assert.equal("Annex" in (await places("cam")), false);
  // Others are asked for IDs, but what they may read is no answer for someone who may not.
  const left = await fails(1, "forbidden", as("cam", "block", "list", "-w", "Annex"));
  assert.match(left.next, /workspace list/);

  const transfer = ["workspace", "transfer", "guest"];
  const about = /guest becomes the Owner of Annex, and you become an Admin/;
  await risky("operator", transfer, "Annex", about);
  const handed = await inTerminal(as("operator", ...transfer, "-w", "Annex"), {
    types: [["  > ", " Annex "]],
  });
  assert.equal(handed.code, 0, handed.text);
  assert.match(handed.text, /✓ guest is the Owner of Annex now, and you are an Admin/);
  assert.deepEqual(await team("guest"), { guest: "owner", dev: "admin", operator: "admin" });

  const leave = await risky(
    "operator",
    ["workspace", "leave"],
    "Annex",
    /You lose access to Annex/,
  );
  assert.equal((await paste(leave)).code, 0);
  assert.deepEqual(await places("operator"), {});
  assert.deepEqual(await team("guest"), { guest: "owner", dev: "admin" });

  // When an answer is lost nobody knows whether it was done. The command in `repeat` finds out.
  const risks = /\/(delete|leave|transfer)$/;
  let arrives = true;
  const lossy = await between(
    running.url,
    (url, text) => (risks.test(url) ? undefined : text),
    (url) => arrives || !risks.test(url),
  );
  for (const username of ["guest", "cam"]) await signIn(username, lossy.url);
  async function loses(username: string, ...args: string[]) {
    const { code, output } = await run(as(username, ...args), { url: lossy.url });
    const { outcome, message, next_command, repeat } = JSON.parse(output) as Problem;
    assert.deepEqual([code, outcome], [2, "unknown"], output);
    const here = (command = "") => command.replace(lossy.url, running.url);
    return { message, look: here(next_command), repeat: here(repeat) };
  }
  const settles = async (repeat: string) => {
    const { code, output } = await paste(repeat);
    assert.deepEqual([code, output], [0, "null\n"], repeat);
  };
  // The new Owner may have renamed it since, and the person is no Owner to confirm anything.
  const given = await loses("guest", ...["workspace", "transfer", "dev"], "--confirm", "Annex");
  await done(as("dev", "workspace", "rename", "Yard", "-w", "Annex"));
  await settles(given.repeat);
  assert.deepEqual(await team("dev", "Yard"), { dev: "owner", guest: "admin" });
  await done(as("dev", "workspace", "rename", "Annex", "-w", "Yard"));
  await done(as("dev", ...transfer, "-w", "Annex", "--confirm", "Annex"));

  // It is no way around the confirmation as long as there is something to lose.
  const deleting = ["workspace", "delete"];
  const command = await risky("guest", deleting, "Annex", /deletes Annex[^]*You and dev lose it/);
  arrives = false;
  const never = await loses("guest", ...deleting, "--confirm", "Annex");
  assert.match(never.repeat, / --confirm=Annex /);
  const bare = JSON.parse((await paste(never.repeat.replace(" --confirm=Annex", ""))).output);
  assert.equal((bare as Problem).error, "not_confirmed");
  await done(as("dev", "workspace", "rename", "Yard", "-w", "Annex"));
  const renamed = JSON.parse((await paste(never.repeat)).output) as Problem;
  assert.equal(renamed.error, "not_confirmed");
  assert.match(renamed.next, /--confirm Yard\b/);
  await done(as("dev", "workspace", "rename", "Annex", "-w", "Yard"));
  assert.equal((await places("guest")).Annex, "owner");

  arrives = true;
  const unknown = await loses("guest", ...deleting, "--confirm", "Annex");
  assert.match(unknown.message, /Nobody knows/);
  await settles(unknown.repeat);
  const look = await paste(unknown.look);
  assert.deepEqual((JSON.parse(look.output) as Workspaces).workspaces, []);
  assert.deepEqual(await places("dev"), { North: "admin" });
  // Whoever runs the command from before is told that the workspace is not there.
  assert.equal((await paste(command)).code, 2);

  // By its operation it needs the same name, also from who has only one workspace, and when what
  // was given says nothing about which one.
  const leaving = as("dev", "api", "leaveWorkspace");
  for (const more of [[], ["-w", "North"], ["-w", "{}"], ["-w", "North", "--confirm", "South"]]) {
    const { next } = await fails(2, "not_confirmed", [...leaving, ...more]);
    assert.match(next, /--confirm North\b.*workspace leave/);
  }
  const removing = as("alex", "api", "removeMember", "-w", "North", "--member", "dev");
  const whom = await fails(2, "not_confirmed", [...removing, "--confirm", "North"]);
  assert.match(whom.next, /--confirm dev\b/);
  assert.deepEqual(await places("dev"), { North: "admin" });

  // The same commands answer a person with text.
  const north = (username: string, ...args: string[]) => as(username, ...args, "-w", "North");
  const screens: [0 | 1 | 2, string[], RegExp][] = [
    [0, as("cam", "workspace", "list"), /North +Editor, UTC, EUR\n +South +Editor, UTC, EUR\n/],
    [
      0,
      north("alex", "member", "list"),
      /alex +alex@\S+, Owner, you\n +dev +dev@\S+, Admin\n +cam +cam@\S+, Editor\n/,
    ],
    [0, north("alex", "member", "role", "cam", "viewer"), /✓ cam is a Viewer in North now/],
    [0, north("alex", "invite", "list"), /North {2}no invitations/],
    [0, north("alex", "workspace", "rename", "North"), /✓ Renamed North/],
    [1, north("cam", "invite", "list"), /✗ Only the Owner and Admins[^]*You are a Viewer in North/],
    [2, north("alex", "member", "remove", "cma"), /✗ There is no member cma[^]*cam/],
    [2, north("alex", "member", "role", "cam", "boss"), /✗[^]*admin, editor, viewer/],
  ];
  for (const [code, args, text] of screens) {
    const shown = await inTerminal(args);
    assert.equal(shown.code, code, shown.text);
    assert.match(shown.text, text);
    for (const line of shown.text.split("\n")) assert(line.length <= 80, line);
  }
  const link = await inTerminal(north("alex", "invite", "create", "editor"));
  assert.match(link.text, /✓ Invited an Editor to North[^]*\n {2}http\S+\/join#\S+\n/);
  secrets.push(/\.([0-9a-f]{32})\n/.exec(link.text)![1]!);

  // Two people with the same name. A name says who the username is, and never stands for one.
  for (const username of ["cam", "dev"]) await done(as(username, "account", "name", "Sam Reed"));
  const { members } = await done<Members>(north("alex", "member", "list"));
  assert.partialDeepStrictEqual(
    members.map(({ username, name }) => [username, name]),
    [
      ["alex", "alex"],
      ["dev", "Sam Reed"],
      ["cam", "Sam Reed"],
    ],
  );
  const either = await fails(2, "unknown_name", north("alex", "member", "remove", "Sam Reed"));
  assert.deepEqual(
    either.choices!.map(({ name, about }) => [name, about]),
    [
      ["dev", "Sam Reed, admin"],
      ["cam", "Sam Reed, viewer"],
    ],
  );
  // Whoever may change nobody is offered no command for it.
  const read = await inTerminal(north("cam", "member", "list"));
  assert.match(read.text, /dev +Sam Reed, dev@\S+, Admin\n/);
  assert(!read.text.includes("Next:"), read.text);
  const both = await inTerminal(north("alex", "member", "list"));
  assert.match(both.text, /dev +Sam Reed, dev@\S+, Admin\n +cam +Sam Reed, cam@\S+, Viewer\n/);
  const asks = await fails(2, "not_confirmed", north("alex", "member", "remove", "cam"));
  assert.match(asks.next, /Sam Reed \(cam\) loses access to North/);
  const promoted = await inTerminal(north("alex", "member", "role", "CAM", "editor"));
  assert.match(promoted.text, /✓ Sam Reed \(cam\) is an Editor in North now/);

  // Others still have the workspace that someone left.
  const leaves = ["api", "leaveWorkspace", "-w", "South", "--confirm", "South"];
  const departed = await loses("cam", ...leaves);
  await done(as("alex", "workspace", "rename", "Coast", "-w", "South"));
  await settles(departed.repeat);
  assert.deepEqual(Object.keys(await places("cam")), ["North"]);
  await lossy.close();

  // The program that people install has the same commands. Nobody signed in with it here.
  const unsigned = await run(["workspace", "list"], { program: released });
  assert.equal((JSON.parse(unsigned.output) as Problem).error, "not_signed_in");

  const record = readFileSync(path.join(own, ".data/snowblocks/record.jsonl"), "utf8");
  assert(record.includes('"command":"invite create"'));
  for (const secret of secrets) assert(!record.includes(secret), "The record keeps a link");
  await running.stop();
}

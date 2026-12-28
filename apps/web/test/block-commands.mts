// The short commands about blocks against a real instance, as several people use them side by side.
// Each other group of short commands gets a file like this one.
import assert from "node:assert/strict";

import type { Block, Renamed } from "./blocks.mts";
import { between, released, shell, type Problem } from "./shell.mts";
import { launch, workspacePassword } from "./support.mts";
import { seedTeam } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

type Listed = {
  workspace: { name: string; role: string };
  position: number;
  blocks: (Block & { folder: { name: string } | null })[];
  off_rail: Block[];
};
type Offered = { apps: { id: string; name: string; job: string; logo: string }[] };
type Changed = { position: number; block: Block };
type Told = { change: string; block?: Block; was?: { name: string }; workspace?: { name: string } };
/** Every character that shows nothing by itself, other than the end of a line. */
const control = /[^\P{C}\n]/u;
type Ended = { ended: string; changes: number; position: number };

export async function checkBlockCommands(database: Postgres) {
  const { running } = await seedTeam(database, "block-commands-code");
  const { run, paste, inTerminal } = shell(database, running.url);

  /** What one person types, here in North if they do not say otherwise. */
  const as = (username: string, args: string[], workspace: string | null = "North") => [
    ...["block", ...args, "--as", username],
    ...(workspace === null ? [] : ["-w", workspace]),
  ];
  async function done<Answer>(args: string[], url = running.url) {
    const { code, output, notes } = await run(args, { url });
    assert.deepEqual([code, notes], [0, ""], output);
    return JSON.parse(output) as Answer;
  }
  async function fails(code: 1 | 2, expected: Partial<Problem>, args: string[], url = running.url) {
    const result = await run(args, { url });
    assert.equal(result.code, code, result.output);
    const problem = JSON.parse(result.output) as Problem;
    for (const [field, value] of Object.entries(expected))
      assert.deepEqual(problem[field as keyof Problem], value, result.output);
    assert(problem.next.length > 10, "It does not say what to do next");
    return problem;
  }
  const signIn = (username: string, url?: string) =>
    run(["api", "signIn", "--username", username, "--password", "-"], {
      input: workspacePassword + "\n",
      ...(url && { url }),
    });
  /** Names in the order of someone's rail, with the folder in front. */
  async function rail(username: string, workspace = "North") {
    const { blocks } = await done<Listed>(as(username, ["list"], workspace));
    return blocks.map(({ name, folder }) => (folder ? `${folder.name}/${name}` : name));
  }
  /** Apps that are ready-made, by their names alone. */
  async function addApps() {
    const added = async (...args: string[]) =>
      (await done<Changed>(as("alex", ["add", ...args]))).block;
    const notion = { app: "notion", glyph: "logo", destination: "https://app.notion.com/" };
    const blocks = [await added("Notion"), await added("notion", "--name", "Client wiki")];
    assert.partialDeepStrictEqual(blocks, [
      { name: "Notion", ...notion },
      { name: "Client wiki", ...notion },
    ]);
    // Each customer of Salesforce has another address, and only their part of it is asked for.
    const salesforce = {
      ...{ name: "Salesforce", app: "salesforce", glyph: "logo" },
      destination: "https://acme.my.salesforce.com/",
    };
    blocks.push(await added("Salesforce", "--part", "acme"));
    assert.partialDeepStrictEqual(blocks[2]!, salesforce);
    const typed = await inTerminal(as("alex", ["add", "Salesforce"]), {
      types: [["such as acme in", "acme"]],
    });
    assert.equal(typed.code, 0, typed.text);
    assert.match(typed.text, /such as acme in acme\.my\.salesforce\.com/);
    // People run this one on servers of their own too.
    const own = await added("n8n", "--part", "https://n8n.acme.example/home");
    assert.partialDeepStrictEqual(own, {
      app: "n8n",
      destination: "https://n8n.acme.example/home",
    });

    // The logo is a choice like any other, for as long as the block stands for the app.
    const edited = async (...args: string[]) =>
      (await done<Changed>(as("alex", ["edit", "Client wiki", ...args]))).block;
    for (const [icon, glyph] of [
      ["none", null],
      ["book", "book"],
      ["logo", "logo"],
    ] as const)
      assert.partialDeepStrictEqual(await edited("--icon", icon), { app: "notion", glyph });
    const no = { outcome: "refused", error: "no_logo", status: 422 } as const;
    await fails(1, no, as("alex", ["edit", "Sales", "--icon", "logo"]));

    // Nothing is added as long as something is missing or wrong.
    const before = await rail("alex");
    const stopped = async (error: string, ...args: string[]) =>
      fails(2, { outcome: "not_run", error }, as("alex", ["add", ...args]));
    // Someone names two apps at once, and the second one is no address.
    const two = await stopped("no_address_of_app", "Slack", "Gmail");
    assert.match(two.next, /crm\.example\.com[^]*one app at a time/);
    const missing = await stopped("part_missing", "Salesforce");
    assert.match(missing.next, /--part[^]*acme\.my\.salesforce\.com/);
    await stopped("wrong_part", "Salesforce", "--part", "https://acme.example");
    await stopped("usage", "Notion", "--part", "acme");
    const other = await stopped("unknown_name", "GoHighLevel");
    assert.deepEqual(
      other.choices?.map(({ id }) => id),
      ["highlevel"],
    );
    assert.match((await stopped("unknown_name", "Timesheets")).next, /ADDRESS/);
    assert.deepEqual(await rail("alex"), before);

    // The list needs no workspace, and finds an app by its other names and its job.
    const found = async (...words: string[]) =>
      (await done<Offered>(as("cam", ["apps", ...words], null))).apps;
    const [highlevel, ...rest] = await found("GoHighLevel");
    assert.partialDeepStrictEqual(highlevel, { id: "highlevel", logo: "highlevel.png" });
    assert.equal(rest.length, 0);
    const crms = await found("CRM");
    assert.deepEqual(crms.map(({ id }) => id).sort(), [
      ...["attio", "highlevel", "hubspot", "pipedrive", "salesforce", "twenty"],
    ]);
    assert((await found()).length > crms.length);
    assert.deepEqual(await found("nothing", "like", "this"), []);

    for (const [args, text] of [
      [["apps", "CRM"], /Ready-made apps {2}6 for CRM\n\n {2}CRM\n[^]* HighLevel +Agency suite/],
      [["apps", "zzz"], /none for zzz[^]*block add NAME ADDRESS/],
      [["add", "Notion"], /✓ Added Notion for everyone in North/],
      [["add", "GoHighLevel"], /✗[^]*Did you mean this\?[^]*HighLevel/],
    ] as const) {
      const shown = await inTerminal(as("alex", [...args]));
      assert.match(shown.text, text);
      for (const line of shown.text.split("\n")) assert(line.length <= 80, line);
    }
    // Two of the same name cannot be told apart by it.
    for (const { app, block_id } of (await done<Listed>(as("alex", ["list"]))).blocks)
      if (app) await done(as("alex", ["remove", block_id]));
  }
  /** Someone's own blocks, which are nobody else's business. */
  async function addOwn() {
    // Cam watches on another device, and Alex in the same workspace.
    const ready = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const [cams, alexs] = ["cam", "alex"].map((username, i) =>
      run(as(username, ["watch", "--seconds", username === "cam" ? "30" : "4", "--changes", "3"]), {
        onNote: () => ready[i]!.resolve(),
      }),
    );
    await Promise.all(ready.map(({ promise }) => promise));
    const mine = await done<Changed>(
      as("cam", ["add", "Gmail", "--name", "My Gmail", "--personal"]),
    );
    assert.partialDeepStrictEqual(mine.block, { name: "My Gmail", app: "gmail", personal: true });
    await done(as("cam", ["edit", "My Gmail", "--name", "Letters", "--colour", "pink"]));
    const { blocks } = await done<Listed>(as("cam", ["list"]));
    assert.partialDeepStrictEqual(blocks.at(-1), { name: "Letters", personal: true });
    assert(blocks.slice(0, -1).every(({ personal }) => !personal));
    await done(as("cam", ["remove", "Letters"]));
    const told = (output: string) =>
      output
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as Told & Ended)
        .map(({ change, ended, block }) => [change ?? ended, block?.name, block?.personal]);
    assert.deepEqual(told((await cams!).output), [
      ["added", "My Gmail", true],
      ["edited", "Letters", true],
      ["removed", "Letters", true],
      ["changes", undefined, undefined],
    ]);
    assert.deepEqual(told((await alexs!).output), [["time", undefined, undefined]]);

    // A Viewer can too, also where only a part of the address is asked for. Nobody else can name it.
    const viewer = (...args: string[]) => as("bea", args, "South");
    const own = await done<Changed>(viewer("add", "Salesforce", "--part", "bea", "--personal"));
    assert.deepEqual(await rail("alex", "South"), ["Shop"]);
    for (const args of [
      ["edit", own.block.block_id, "--name", "Ours"],
      ["remove", "Salesforce"],
    ])
      await fails(2, { error: "unknown_name" }, as("alex", args, "South"));
    // It is removed and never taken off the rail.
    const off = await fails(2, { error: "wrong_place" }, viewer("arrange", "Salesforce", "--off"));
    assert.match(off.next, /block remove/);
    await done(viewer("arrange", "Salesforce", "--first"));
    assert.deepEqual(await rail("bea", "South"), ["Salesforce", "Shop"]);
    await done(viewer("arrange", "--reset"));
    assert.deepEqual(await rail("bea", "South"), ["Shop", "Salesforce"]);
    // The Owner can have the same app for everyone and for themselves, and the text tells which.
    await done(as("alex", ["add", "Gmail"], "South"));
    for (const [args, text] of [
      [as("alex", ["add", "Gmail", "--personal"], "South"), /✓ Added Gmail for yourself in South/],
      [as("alex", ["list"], "South"), /Gmail {12}https:[^]*Gmail, personal {2}https:/],
      [as("alex", ["remove", "Gmail"], "South"), /mail\.google\.com\S*, personal/],
      [viewer("list"), /Salesforce, personal {2}https:[^]*Gmail {17}https:/],
      [
        viewer("edit", "Salesforce", "--name", "Mine"),
        /✓ Changed Salesforce for yourself in South/,
      ],
      [viewer("remove", "Mine"), /✓ Removed Mine for yourself in South/],
      [viewer("add", "Notion"), /✗ Only the Owner and Admins[^]*--personal/],
    ] as const) {
      const shown = await inTerminal(args);
      assert.match(shown.text, text);
      for (const line of shown.text.split("\n")) assert(line.length <= 80, line);
    }
  }
  /** Someone gives everyone a block of theirs, which stays where it is on their own rail. */
  async function shareOwn() {
    // Dev is an Admin and has two of their own, one in the middle and one in a folder.
    const add = async (name: string, app = "Gmail") =>
      (await done<Changed>(as("dev", ["add", app, "--name", name, "--personal"]))).block;
    const [mail, wiki] = [await add("Dev draft"), await add("Handbook", "Notion")];
    await done(as("dev", ["edit", "Dev draft", "--name", "Team mail"]));
    await done(as("dev", ["arrange", "Handbook", "Docs", "--folder", "Reading"]));
    const before = await rail("dev");
    assert.equal(before.at(-1), "Reading/Docs");
    const [others, camsRail] = [await rail("alex"), await rail("cam")];
    const own = async (username: string) =>
      (await done<Listed>(as(username, ["list"]))).blocks
        .filter(({ personal }) => personal)
        .map(({ name }) => name);

    // Nobody shares by accident. The command that goes ahead names the block, the instance and the
    // workspace, and works in any other shell.
    const share = (name: string, ...more: string[]) => as("dev", ["share", name, ...more]);
    const stop = await fails(2, { outcome: "not_run", error: "not_confirmed" }, share("Team mail"));
    assert.match(stop.next, /gets Team mail at the end of their rail[^]*cannot make it personal/);
    assert.match(stop.next_command!, /block share 'Team mail' [^]*--confirm 'Team mail'/);
    await fails(2, { error: "not_confirmed" }, share("Team mail", "--confirm", "Mail"));
    assert.deepEqual(await own("dev"), ["Team mail", "Handbook"]);

    // Everyone watching hears of it as a new block with the name it has now.
    const ready = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const watching = ["cam", "dev"].map((username, i) =>
      run(as(username, ["watch", "--changes", "1", "--seconds", "30"]), {
        onNote: () => ready[i]!.resolve(),
      }),
    );
    const ended = watching.map(async (one) => assert.fail(`It ended early: ${(await one).output}`));
    await Promise.race([Promise.all(ready.map(({ promise }) => promise)), ...ended]);
    const shared = await paste(stop.next_command!);
    assert.equal(shared.code, 0, shared.output);
    const answer = JSON.parse(shared.output) as Changed;
    const now = { block_id: mail.block_id, name: "Team mail", personal: false };
    assert.partialDeepStrictEqual(answer, {
      block: { ...now, version: answer.position },
      workspace: { name: "North" },
    });
    const [cams, devs] = (await Promise.all(watching)).map(
      ({ output }) => JSON.parse(output.split("\n")[0]!) as Told,
    );
    assert.partialDeepStrictEqual(cams, { change: "added", block: now });
    assert(!JSON.stringify(cams).includes("draft"));
    assert.partialDeepStrictEqual(devs, { change: "shared", block: now });

    // In a terminal it asks for the name. What is in a folder stays there.
    const typed = await inTerminal(share("Handbook"), {
      types: [["Type Handbook to go ahead.", "Handbook"]],
    });
    assert.equal(typed.code, 0, typed.text);
    assert.match(typed.text, /Everyone in North gets Handbook at the end of their rail/);
    assert.match(typed.text, /✓ Shared Handbook with everyone in North/);
    for (const line of typed.text.split("\n")) assert(line.length <= 80, line);
    assert.deepEqual(await rail("dev"), before);
    assert.deepEqual(await rail("alex"), [...others, "Team mail", "Handbook"]);

    // There is no way back, and nothing to share twice.
    const twice = await fails(
      2,
      { error: "not_personal" },
      share("Handbook", "--confirm", "Handbook"),
    );
    assert.match(twice.message, /Everyone in North has Handbook already/);
    // As an operation it asks for the name too, and nobody else's can be shared.
    const letters = (
      await done<Changed>(as("cam", ["add", "Gmail", "--name", "Letters", "--personal"]))
    ).block;
    const operation = (username: string) => [
      ...["api", "shareBlock", "--as", username, "--workspace", "North"],
      ...["--block-id", letters.block_id, "--version", String(letters.version)],
    ];
    await fails(2, { error: "not_confirmed" }, operation("cam"));
    const refused = { outcome: "refused", error: "forbidden", status: 403 } as const;
    await fails(1, refused, [...operation("cam"), "--confirm", "Letters"]);
    await fails(1, { error: "block_unavailable", status: 404 }, operation("alex"));

    // An Editor is told who may, with or without the name.
    await fails(1, refused, as("cam", ["share", "Letters", "--confirm", "Letters"]));
    const editor = await fails(2, { error: "forbidden" }, as("cam", ["share", "Letters"]));
    assert.match(editor.message, /Only the Owner and Admins[^]*share/);
    assert.match(editor.next, /You are an Editor in North/);
    const shown = await inTerminal(as("cam", ["share", "Letters"]));
    assert.match(shown.text, /✗ Only the Owner and Admins[^]*You are an Editor in North/);
    assert.deepEqual(await own("cam"), ["Letters"]);
    await done(as("cam", ["remove", "Letters"]));

    // From here on it is like any other. Dev can take it off, and Alex can remove it for everyone.
    await done(as("dev", ["arrange", "Team mail", "--off"]));
    assert.deepEqual(await rail("alex"), [...others, "Team mail", "Handbook"]);
    await done(as("alex", ["remove", "Team mail"]));
    await done(as("alex", ["remove", wiki.block_id]));
    assert.deepEqual(await rail("cam"), camsRail);
  }
  for (const username of ["alex", "bea", "cam", "dev", "guest"])
    assert.equal((await signIn(username)).code, 0);

  // Whoever has one workspace does not have to name it.
  assert.deepEqual((await done<Listed>(as("bea", ["list"], null))).workspace.name, "South");

  // Cam watches while Alex adds, changes and removes blocks by name, and hears of each before the
  // next one is made.
  let heard = "";
  let ready = () => {};
  const watching = run(as("cam", ["watch", "--changes", "4", "--seconds", "35"]), {
    onNote: () => ready(),
    onOutput(output) {
      heard = output;
      ready();
    },
  });
  /** Waits until `lines` were told. It ends with the watch at the latest. */
  async function told(lines: number) {
    const enough = () => heard.split("\n").length > lines;
    while (!enough()) {
      const next = new Promise<"told">((resolve) => (ready = () => resolve("told")));
      const ended = watching.then(({ output }) => Promise.reject(new Error(output)));
      await Promise.race([next, ended]);
    }
    return JSON.parse(heard.split("\n")[lines - 1]!) as Told;
  }
  await new Promise<void>((resolve, reject) => {
    ready = resolve;
    watching.then(({ output }) => reject(new Error("It ended early: " + output)), reject);
  });
  const wiki = await done<Changed>(as("alex", ["add", "Wiki", "wiki.example", "--icon", "book"]));
  assert.partialDeepStrictEqual(wiki.block, {
    ...{ name: "Wiki", destination: "https://wiki.example/", paint: "blue", glyph: "book" },
  });
  assert.partialDeepStrictEqual(await told(1), { change: "added", block: { name: "Wiki" } });
  const guide = ["--name", "Guide", "--colour", "red", "--icon", "none"];
  await done(as("alex", ["edit", "Wiki", ...guide]));
  assert.partialDeepStrictEqual(await told(2), {
    change: "edited",
    was: { name: "Wiki" },
    block: { name: "Guide", destination: "https://wiki.example/", paint: "red", glyph: null },
  });
  await done(as("alex", ["remove", "Guide"]));
  assert.partialDeepStrictEqual(await told(3), { change: "removed", block: { name: "Guide" } });
  const sales = await done<Changed>(as("alex", ["add", "Sales", "https://sales.example/"]));
  const watched = await watching;
  assert.equal(watched.code, 0, watched.output);
  const end = JSON.parse(watched.output.trim().split("\n").at(-1)!) as Ended;
  assert.partialDeepStrictEqual(end, {
    ...{ ended: "changes", changes: 4, position: sales.position },
    where: { workspace: { name: "North", because: "option" } },
  });

  // It ends without a change too, and can start before what already happened.
  const lines = async (args: string[]) => {
    const { code, output } = await run(as("cam", ["watch", "--seconds", "1", ...args]));
    assert.equal(code, 0, output);
    return output
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Told & Ended);
  };
  const [quiet, ...more] = await lines([]);
  assert.partialDeepStrictEqual(quiet, { ended: "time", changes: 0, position: sales.position });
  assert.equal(more.length, 0);
  const missed = await lines(["--after", String(sales.position - 2)]);
  assert.deepEqual(
    missed.map(({ change, ended }) => change ?? ended),
    ["removed", "saved", "time"],
  );
  // It ends right after the last one that someone wants, so that they can go on from there.
  const [one, first] = await lines(["--after", String(sales.position - 2), "--changes", "1"]);
  assert.equal(one!.change, "removed");
  const position = sales.position - 1;
  assert.partialDeepStrictEqual(first, { ended: "changes", changes: 1, position });

  // Everyone arranges their own rail, and nobody else's.
  for (const name of ["Mail", "Chat", "Docs"])
    await done(as("alex", ["add", name, `${name.toLowerCase()}.example`]));
  await done(as("cam", ["arrange", "Docs", "Mail", "--folder", "Daily"]));
  await done(as("cam", ["arrange", "Daily", "--first"]));
  await done(as("cam", ["arrange", "Chat", "--before", "Sales"]));
  assert.deepEqual(await rail("cam"), ["Daily/Docs", "Daily/Mail", "Chat", "Sales"]);
  assert.deepEqual(await rail("alex"), ["Sales", "Mail", "Chat", "Docs"]);
  // What Cam takes off stays off, also after Alex edits it, and only on Cam's own rail.
  const off = async (username: string) =>
    (await done<Listed>(as(username, ["list"]))).off_rail.map(({ name }) => name);
  await done(as("cam", ["arrange", "Mail", "Chat", "--off"]));
  await done(as("alex", ["edit", "Chat", "--name", "Talk"]));
  assert.deepEqual(await rail("cam"), ["Daily/Docs", "Sales"]);
  assert.deepEqual(await off("cam"), ["Mail", "Talk"]);
  assert.deepEqual(await rail("alex"), ["Sales", "Mail", "Talk", "Docs"]);
  assert.deepEqual(await off("alex"), []);
  await done(as("alex", ["edit", "Talk", "--name", "Chat"]));
  const { text: apart } = await inTerminal(as("cam", ["list"]));
  assert.match(
    apart,
    /4 blocks, 2 off your rail\n[^]*Sales[^]*Off your rail:\n\n {2}Mail {2}[^]*Chat/,
  );
  await fails(2, { error: "wrong_place" }, as("cam", ["arrange", "Daily", "--off"]));
  await fails(2, { error: "wrong_place" }, as("cam", ["arrange", "Sales", "--after", "Mail"]));
  await fails(2, { error: "usage" }, as("cam", ["arrange", "Mail", "--off", "--first"]));
  // Brought back it stands at the end, or where someone puts it.
  const { blocks: back, off_rail } = await done<Listed>(as("cam", ["arrange", "Mail", "--back"]));
  assert.deepEqual([back.at(-1)!.name, off_rail.map(({ name }) => name)], ["Mail", ["Chat"]]);
  await done(as("cam", ["arrange", "Chat", "--first"]));
  assert.deepEqual(await rail("cam"), ["Chat", "Daily/Docs", "Sales", "Mail"]);
  // Removed from the workspace and added again, it is a new block.
  await done(as("cam", ["arrange", "Chat", "Sales", "--off"]));
  await done(as("alex", ["remove", "Chat"]));
  await done(as("alex", ["add", "Chat", "chat.example"]));
  assert.deepEqual(await rail("cam"), ["Daily/Docs", "Mail", "Chat"]);
  await done(as("cam", ["arrange", "--reset"]));
  assert.deepEqual(await off("cam"), []);
  assert.deepEqual(await rail("cam"), await rail("alex"));

  // A Viewer is refused and reads who may do it. So is everyone else who may not.
  await done(as("alex", ["add", "Shop", "shop.example"], "South"));
  const refused = { outcome: "refused", error: "forbidden", status: 403 } as const;
  for (const args of [
    ["add", "Mine", "mine.example"],
    ["edit", "Shop", "--name", "Mine"],
    ["remove", "Shop"],
  ]) {
    const { message, next } = await fails(1, refused, as("bea", args, "South"));
    assert.match(message, /Only the Owner and Admins/);
    assert.match(next, /You are a Viewer in South/);
  }
  assert.deepEqual(await rail("bea", "South"), ["Shop"]);
  await fails(1, refused, as("cam", ["remove", "Sales"]));
  await fails(1, refused, as("guest", ["watch"]));

  // The same command answers a person with text, and says the same with the same exit code.
  const screens: [0 | 1 | 2, string[], RegExp][] = [
    [0, as("cam", ["list"]), /North {2}4 blocks\n\n {2}Sales {2}https:\/\/sales\.example\/\n/],
    [0, as("alex", ["edit", "Docs", "--colour", "pink"]), /✓ Changed Docs for everyone in North/],
    [0, as("cam", ["arrange", "Docs", "--first"]), /✓ Arranged your own rail in North/],
    [0, as("cam", ["watch", "--seconds", "1"]), /Watching North[^]*Nothing changed/],
    [1, as("bea", ["remove", "Shop"], null), /✗ Only the Owner and Admins[^]*You are a Viewer/],
    [2, as("alex", ["remove", "Nothing"]), /✗ There is no block/],
    [2, as("cam", ["list"], null), /✗[^]*-w[^]*North +editor\n[^]*South +editor\n/],
    [2, as("alex", ["add", "Alone"]), /✗[^]*ADDRESS/],
  ];
  for (const [code, args, text] of screens) {
    const [piped, plain] = [await run(args), await inTerminal(args)];
    assert.deepEqual([piped.code, plain.code], [code, code], piped.output + plain.text);
    for (const line of piped.output.trim().startsWith("{\n") ? [piped.output] : [])
      assert.equal("error" in (JSON.parse(line) as object), code !== 0);
    assert.match(plain.text, text);
    assert(!plain.text.includes("\x1b"), "It has colour without being asked");
    for (const line of plain.text.split("\n")) assert(line.length <= 80, line);
  }
  const list = as("cam", ["list"]);
  assert((await inTerminal(list, { colour: true })).text.includes("\x1b["));
  // An agent in a terminal can ask for JSON.
  const asked = await inTerminal([...list, "--json"]);
  assert.deepEqual(JSON.parse(asked.text), await done(list));

  await addApps();
  await addOwn();
  await shareOwn();

  // A name that fits two blocks or two workspaces stops the command, and both are listed.
  const twin = await done<Changed>(as("alex", ["add", "Sales", "other.example"]));
  const notRun = { outcome: "not_run", error: "ambiguous_name" } as const;
  const both = await fails(2, notRun, as("alex", ["remove", "Sales"]));
  assert.deepEqual(both.choices, [
    { id: sales.block.block_id, name: "Sales", about: "https://sales.example/" },
    { id: twin.block.block_id, name: "Sales", about: "https://other.example/" },
  ]);
  await done(as("alex", ["remove", twin.block.block_id]));
  const several = await fails(2, { error: "unclear_workspace" }, as("cam", ["list"], null));
  assert.deepEqual(several.choices?.map(({ name }) => name).sort(), ["North", "South"]);

  // A change whose answer is lost says how to look, and running it again does it once.
  let lose = true;
  const lossy = await between(running.url, (url, text) =>
    lose && url.endsWith("/blocks/add") ? undefined : text,
  );
  await signIn("alex", lossy.url);
  const lost = await fails(
    2,
    { outcome: "unknown", error: "no_answer" },
    as("alex", ["add", "Once", "once.example"]),
    lossy.url,
  );
  lose = false;
  const look = await paste(lost.next_command!.replace(lossy.url, running.url));
  const once = ({ output }: { output: string }) =>
    (JSON.parse(output) as Listed).blocks.filter(({ name }) => name === "Once").length;
  assert.equal(once(look), 1, look.output);
  const again = await paste(lost.repeat!);
  assert.equal(again.code, 0, again.output);
  assert.equal(once(await run(as("alex", ["list"]))), 1);
  await lossy.close();
  await done(as("alex", ["remove", "Once"]));

  // Its place is saved before it is shared, and the answer to that can be lost.
  const placing = await between(running.url, (url, text) =>
    url.endsWith("/layout") ? undefined : text,
  );
  await signIn("alex", placing.url);
  await done(as("alex", ["add", "Diary", "diary.example", "--personal"]));
  const share = as("alex", ["share", "Diary", "--confirm", "Diary"]);
  const unshared = await fails(2, { outcome: "not_run", error: "not_shared" }, share, placing.url);
  assert.match(unshared.message, /still personal/);
  assert.doesNotMatch(unshared.message, /Nothing was changed/);
  await placing.close();
  const { block: diary } = await done<Changed>(share);
  assert.equal(diary.personal, false);
  await done(as("alex", ["remove", "Diary"]));

  // A name from a careless or hostile instance cannot steer the terminal, wherever it is shown.
  const evil = "\x1b]0;owned\x07\x1b[2JSales\u009b31m\r\u202etxt";
  const hostile = await between(running.url, (_, text) =>
    text.replaceAll('"name":"Sales"', `"name":${JSON.stringify(evil)}`),
  );
  await signIn("alex", hostile.url);
  for (const args of [as("alex", ["list"]), as("alex", ["remove", "Mai"])]) {
    const { text } = await inTerminal(args, { url: hostile.url });
    assert.doesNotMatch(text, control);
  }
  const { text } = await inTerminal(as("alex", ["list"]), { url: hostile.url });
  assert.match(text, /Sales[^\n]*https:\/\/sales\.example\//);
  const { output } = await run(as("alex", ["list"]), { url: hostile.url });
  assert.doesNotMatch(output, control);
  assert((JSON.parse(output) as Listed).blocks.some(({ name }) => name === evil));
  await hostile.close();

  // The program that people install has the same commands. Nobody signed in with it here.
  const unsigned = await run(["block", "list"], { program: released });
  assert.equal(unsigned.code, 2, unsigned.output);
  assert.equal((JSON.parse(unsigned.output) as Problem).error, "not_signed_in");

  // Whoever watches carries on after a restart.
  let restarted: Awaited<ReturnType<typeof launch>> | undefined;
  let start = () => {};
  const following = new Promise<void>((resolve) => (start = resolve));
  const patient = run(as("cam", ["watch", "--changes", "1", "--seconds", "35"]), {
    onNote: () => start(),
  });
  await following;
  await running.stop();
  restarted = await launch(database, running.port);
  await done(as("alex", ["edit", "Mail", "--name", "Post"]));
  const [change] = (await patient).output.split("\n");
  assert.partialDeepStrictEqual(JSON.parse(change!), { change: "edited", block: { name: "Post" } });

  // Two workspaces with one name are listed by their IDs.
  const south = await done<Renamed>([
    ...["api", "renameWorkspace", "--as", "alex", "--workspace", "South", "--name", "North"],
  ]);
  assert.equal(south.workspace.name, "North");
  const { choices } = await fails(2, notRun, as("cam", ["list"]));
  assert.equal(new Set(choices?.map(({ id }) => id)).size, 2);

  // Once a session ended, the instance says so.
  const sessions = await done<{ id: string; current: boolean }[]>([
    "api",
    "listSessions",
    "--as",
    "bea",
  ]);
  const { id } = sessions.find(({ current }) => current)!;
  await done(["api", "revokeSession", "--as", "bea", "--session-id", id]);
  await fails(1, { outcome: "refused", error: "unauthorized" }, as("bea", ["list"], null));
  await restarted.stop();
}

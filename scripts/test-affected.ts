import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { ruleOf, rules, shared, withEverything } from "./affected.ts";
import { first, macOnly, onDemand, servers } from "./suites.ts";

// Proves which checks a change runs, in a small checkout whose suites only write down that they ran,
// and that no suite or journey was forgotten in the rules.

const root = process.cwd();
const temp = realpathSync(mkdtempSync("/tmp/snowblocks-affected-"));
const ran = path.join(temp, "ran");
const git = (...args: string[]) =>
  execFileSync(
    "git",
    [
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.test",
      "-c",
      "commit.gpgsign=false",
    ].concat(args),
    { cwd: temp, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );

function change(file: string, text = "changed\n") {
  mkdirSync(path.dirname(path.join(temp, file)), { recursive: true });
  appendFileSync(path.join(temp, file), text);
}
/** Back to the base, without any change. */
function startOver() {
  git("checkout", "--quiet", "--force", "-B", "work", "main");
  git("clean", "--quiet", "--force", "-d");
  rmSync(ran, { force: true });
}
/** What it says, how it ends and which suites ran, with their journeys. */
function affected(...args: string[]) {
  const env: NodeJS.ProcessEnv = { ...process.env, SNOWBLOCKS_QUEUE: path.join(temp, "queue") };
  delete env.SNOWBLOCKS_PLACE;
  const { stdout, stderr, status } = spawnSync(
    "bun",
    [path.join(root, "scripts/affected.ts"), ...args],
    { cwd: temp, env, encoding: "utf8" },
  );
  const suites = existsSync(ran) ? readFileSync(ran, "utf8").trim().split("\n").toSorted() : [];
  return { output: stdout + stderr, status, suites };
}

const all = [...first, ...Object.keys(servers)].toSorted();

/** A feature runs its journeys and the quick checks, and says so before anything starts. */
function oneFeature() {
  startOver();
  change("apps/web/src/features/team/invite.tsx");
  const { output, status, suites } = affected();
  assert.equal(status, 0, output);
  const browser = suites.find((suite) => suite.startsWith("test-instance-browser ")) ?? "";
  assert(browser.includes(" invitations-browser"), output);
  assert(!browser.includes(" arrange-browser"), output);
  assert(suites.includes("verify") && !suites.includes("test-database"), output);
  assert.match(
    output,
    /invitations-browser[^]*features\/team\/invite\.tsx|features\/team\/invite\.tsx[^]*invitations-browser/,
  );
  assert(output.indexOf("invitations-browser") < output.indexOf("passed verify"), output);
  assert.match(output, /just test-all/, "It has to say that the complete run is still to come");
}

/** Committed, staged and new files all count, and so does the place a file was moved from. */
function whereChangesAre() {
  startOver();
  change("docs/restore.md");
  git("add", ".");
  git("commit", "--quiet", "--message=Documents");
  let { output, status, suites } = affected();
  assert.equal(status, 0, output);
  assert.deepEqual(suites, ["verify"], output);

  change("apps/web/src/features/team/new.tsx");
  assert.match(affected("--list").output, /features\/team\/new\.tsx/);

  startOver();
  mkdirSync(path.join(temp, "docs"), { recursive: true });
  renameSync(path.join(temp, "apps/server/src/lib.rs"), path.join(temp, "docs/lib.md"));
  git("add", ".");
  ({ output } = affected("--list"));
  assert.match(output, /apps\/server\/src\/lib\.rs/, "It forgot where the file was");

  startOver();
  ({ output, status, suites } = affected());
  assert.equal(status, 0, output);
  assert.deepEqual(suites, [], "Nothing changed, but something ran");
  assert.match(output, /Nothing changed/);

  ({ output, status } = affected("--base", "no-such-branch"));
  assert.notEqual(status, 0, "It compared with a base that does not exist");
  assert.match(output, /no-such-branch/);
}

/** The start and the stop of a local instance go through the command line too. */
function commandLine() {
  for (const file of ["apps/cli/src/app.rs", "apps/cli-dev/src/checkout.rs"]) {
    startOver();
    change(file);
    const { output } = affected("--list");
    assert.match(output, /test-snowblocks[^]*test-launcher/, file);
    assert.doesNotMatch(output, /everything/i, file);
  }
}

/** Everything runs when a path is shared, unknown or new. */
function unsure() {
  startOver();
  change("apps/server/src/platform/access.rs");
  const { output, status, suites } = affected();
  assert.equal(status, 0, output);
  assert.deepEqual(suites, all, output);
  for (const file of [
    "apps/web/src/sync/queue.ts",
    "apps/web/src/lib/api.ts",
    "apps/web/src/features/leads/leads.tsx",
    "apps/phone/main.rs",
    "unknown.txt",
  ]) {
    startOver();
    change("docs/restore.md");
    change(file);
    const { output, suites } = affected("--list");
    assert.match(output, /everything/i, `${file} did not run everything\n${output}`);
    assert(output.includes(file), output);
    assert.deepEqual(suites, [], "--list ran something");
  }
}

function failure() {
  startOver();
  change("docs/restore.md");
  writeFileSync(path.join(temp, "fails"), "");
  const { output, status } = affected();
  rmSync(path.join(temp, "fails"));
  assert.equal(status, 1, output);
  assert.match(output, /FAILED verify/);
}

/** A new suite or journey needs a rule, and a rule needs something to be about. */
function nothingForgotten() {
  const fix = "Correct the rules in scripts/affected.ts.";
  const lines = (program: string, ...args: string[]) =>
    execFileSync(program, args, { encoding: "utf8" }).trim().split("\n");
  const journeys = ["--browser", "--webkit"].flatMap((mode) =>
    lines("node", "apps/web/test/instance.mts", mode, "--list"),
  );
  // The browser suite runs what these two run.
  const included = ["test-instance", "test-rename"];
  const known = new Set([...journeys, ...all, ...macOnly, ...Object.keys(onDemand)]);
  const named = new Set([...rules.flatMap(({ run }) => run), ...withEverything, ...included]);
  // These start with everything, whatever the rules say.
  for (const name of ["verify", "test-instance-browser"]) named.add(name);
  for (const name of known) assert(named.has(name), `No rule runs ${name}. ${fix}`);
  for (const name of named) assert(known.has(name), `There is no ${name} to run. ${fix}`);

  const files = lines("git", "ls-files", "--cached", "--others", "--exclude-standard").filter(
    (file) => existsSync(file),
  );
  for (const pattern of [...shared, ...rules.flatMap(({ paths }) => paths)])
    assert(
      files.some((file) => new Bun.Glob(pattern).match(file)),
      `Nothing is at ${pattern}. ${fix}`,
    );
  // A check that others import could break them too.
  const checks = files.filter((file) => /^(scripts|apps\/web\/test)\/.*\.m?ts$/.test(file));
  for (const file of checks) {
    const rule = ruleOf(file);
    if (!rule) continue;
    const imported = new RegExp(`from "[./a-z]*/${path.parse(file).name}(\\.m?ts)?"`);
    for (const other of checks)
      assert(
        // It only names the journeys.
        other.endsWith("/instance.mts") ||
          // Whatever the other one is part of runs too.
          ruleOf(other)?.run.every((suite) => rule.run.includes(suite)) ||
          !imported.test(readFileSync(other, "utf8")),
        `${other} uses ${file}, but the rule "${rule.name}" does not run it. ${fix}`,
      );
  }
}

try {
  const recipes = [
    ...all,
    ...Object.keys(onDemand),
    "build-rust",
    "web-build",
    "build-database-tests",
    "release-files-here",
    "release-files-newer",
  ];
  writeFileSync(
    path.join(temp, "justfile"),
    [...new Set(recipes)]
      .map((name) => {
        const note = /^build-|^web-|^release-/.test(name)
          ? "true"
          : `echo ${name} {{journeys}} >> ran`;
        return `${name} *journeys:\n    @test ! -e fails\n    ${note}\n`;
      })
      .join(""),
  );
  writeFileSync(path.join(temp, ".gitignore"), "/ran\n/queue*\n/target\n/fails\n");
  git("init", "--quiet", "--initial-branch=main");
  change("apps/server/src/lib.rs", "one\ntwo\nthree\n");
  git("add", ".");
  git("commit", "--quiet", "--message=Base");
  nothingForgotten();
  oneFeature();
  whereChangesAre();
  commandLine();
  unsure();
  failure();
  console.log(
    "Checks of the affected suites passed. Features, documents, unknown paths and the rules verified.",
  );
} finally {
  rmSync(temp, { recursive: true, force: true });
}

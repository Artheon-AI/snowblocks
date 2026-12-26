import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";

import { first, macOnly, onDemand, servers } from "./suites.ts";

// Runs the checks that could notice a mistake in what changed since the base, and says why. These
// rules are the only place that says which those are. A path that no rule names runs everything, and
// so does what many features share: the server, sync, lib, components, tabs, the helpers of the
// journeys and most scripts.

type Rule = {
  name: string;
  /** Globs. A file belongs to the first rule that names it. */
  paths: string[];
  /** Suites, and journeys of test-instance-browser. The quick checks of just verify always run. */
  run: string[];
};
const web = "apps/web/src/features";
/** The desktop app and a phone show the screens of every feature. */
const everywhere = ["test-desktop", "test-remote"];

/** Who is signed in, what they may open and how it is saved. Everything depends on these. */
export const shared = [
  `${web}/account/session.ts`,
  `${web}/blocks/use-*.ts`,
  `${web}/connections/elsewhere.ts`,
  `${web}/instance/queries.ts`,
  `${web}/workspace/queries.ts`,
];

// The journeys of a feature are those that open its screens. Leave out one that only passes by when
// another one here would fail as well.
// prettier-ignore
const features: Rule[] = [
  {
    name: "Accounts",
    paths: [`${web}/account/**`, "apps/web/test/{passwords,administrators}-browser.mts"],
    run: ["names-browser", "sign-in-browser", "terminals-browser", "agents-browser", "your-agents-browser", "cookies", "recovery", "passwords-browser", "reset-browser", "helper-browser", "administrators-browser", "updating-browser", "founder-browser", "teammate-browser", "invitations-browser", "joining-browser", "workspace-name-browser", "workspaces-browser", "test-browser", ...everywhere],
  },
  {
    name: "Agents",
    paths: [`${web}/agents/**`, "apps/web/test/your-agents.mts"],
    run: ["your-agents-browser", "founder-browser", "domain-browser", "test-browser", ...everywhere],
  },
  {
    name: "Address",
    paths: [`${web}/address/**`, "apps/web/test/domain.mts"],
    run: ["domain-browser", "founder-browser", "your-agents-browser", "test-browser", ...everywhere],
  },
  {
    name: "Setting up an instance",
    paths: [`${web}/instance/**`],
    run: ["sign-in-browser", "terminals-browser", "agents-browser", "cookies", "recovery", "updating-browser", "founder-browser", "reconnect-browser", "reopen-browser", "test-browser", ...everywhere],
  },
  {
    name: "Connections",
    paths: [`${web}/connections/**`],
    run: ["sign-in-browser", "recovery", "reconnect-browser", "reopen-browser", "workspaces-browser", "test-machine-desktop", ...everywhere],
  },
  {
    name: "Versions and updates",
    paths: [`${web}/version/**`],
    run: ["updating-browser", "test-machine-desktop", ...everywhere],
  },
  {
    name: "This machine",
    paths: [`${web}/machine/**`],
    run: ["test-machine-desktop"],
  },
  {
    name: "Workspaces",
    paths: [`${web}/workspace/**`],
    run: ["workspaces-browser", "workspace-name-browser", "names-browser", "founder-browser", "sign-in-browser", "team-browser", "departure-browser", "transfer-browser", "find-browser", "reconnect-browser", "reopen-browser", ...everywhere],
  },
  {
    name: "Team",
    paths: [`${web}/team/**`],
    run: ["team-browser", "names-browser", "invitations-browser", "transfer-browser", "departure-browser", "founder-browser", "teammate-browser", "passwords-browser", "workspace-name-browser", "workspaces-browser", ...everywhere],
  },
  {
    name: "Joining",
    paths: [`${web}/join/**`],
    run: ["joining-browser", "invitations-browser", "teammate-browser", "workspace-name-browser", ...everywhere],
  },
  {
    name: "Blocks",
    paths: [`${web}/blocks/**`],
    run: ["adding-browser", "logos-browser", "blocks-browser", "block-edits-browser", "personal-browser", "share-browser", "block-recovery-browser", "pending-browser", "live-browser", "rename", "restarts-browser", "restore-browser", "reconnect-browser", "reopen-browser", "reopen-restored", "departure-browser", "founder-browser", "arrange-browser", "find-browser", ...everywhere],
  },
  {
    name: "Rail",
    paths: [`${web}/rail/**`, "apps/web/test/arrange.mts", "apps/web/test/share.mts"],
    run: ["adding-browser", "logos-browser", "arrange-browser", "find-browser", "blocks-browser", "block-edits-browser", "personal-browser", "share-browser", "reopen-browser", "founder-browser", "teammate-browser", "workspaces-browser", ...everywhere],
  },
];
// prettier-ignore
export const rules: Rule[] = [
  ...features,
  {
    name: "Shell, around every screen",
    paths: [`${web}/shell/**`],
    run: [...new Set(["converge-browser", "apart-browser", "stores-browser", ...features.flatMap(({ run }) => run)])],
  },
  { name: "How the desktop app is built", paths: ["apps/desktop/{build.rs,Cargo.toml,tauri.conf.json,icons/**}"], run: ["desktop-check", "test-desktop", "test-machine-desktop", "test-app-update", "test-release"] },
  { name: "Desktop app", paths: ["apps/desktop/**", "scripts/desktop*.sh"], run: ["desktop-check", "test-desktop", "test-machine-desktop", "test-app-update"] },
  { name: "snowblocks, the command line", paths: ["apps/cli/**", "apps/cli-dev/**", "apps/web/test/{snowblocks,shell,seed,levels,agent-tools,*-commands}.mts"], run: ["test-snowblocks", "test-launcher", "test-release"] },
  { name: "Actions of the command line and the server", paths: ["crates/actions/**"], run: ["test-snowblocks", "test-launcher", "test-database", "test-release"] },
  { name: "The signature and the versions for tests", paths: ["scripts/release/{sign,version}.ts"], run: ["test-release", "test-app-update", "test-desktop", "test-machine-desktop", "updating-browser", "test-snowblocks", "test-launcher"] },
  { name: "Release files", paths: ["scripts/release/**", "crates/release/**"], run: ["test-release", "test-app-update", "test-desktop", "test-machine-desktop"] },
  { name: "Setting up a server", paths: ["crates/setup/**"], run: ["test-release", "test-machine-desktop"] },
  { name: "Ready-made apps", paths: ["catalog/*.json", "catalog/logos/**", "crates/local/src/catalog.rs", "apps/web/test/logos.mts"], run: ["adding-browser", "logos-browser", "blocks", "block-edits", "test-snowblocks", "test-launcher", "desktop-check"] },
  { name: "Local instance", paths: ["scripts/{dev,local,test-postgres}.ts"], run: ["test-launcher", "test-snowblocks"] },

  // Checks that nothing else uses.
  { name: "Updating while people work", paths: ["apps/web/test/being-updated.mts"], run: ["updating-browser"] },
  { name: "Updates that are made up", paths: ["apps/web/test/updates.mts"], run: ["updating-browser", "test-snowblocks", "test-launcher", "test-release"] },
  { name: "Unit tests", paths: ["apps/web/test/*[a-z].test.{ts,tsx}", "apps/web/test/viewport.ts"], run: ["test-browser"] },
  { name: "Database tests", paths: ["apps/server/src/database_tests/**", "scripts/database.ts"], run: ["test-database", "check-queries"] },
  { name: "Desktop journeys", paths: ["apps/web/test/{desktop,connections,elsewhere,entering,this-machine,too-old}.mts"], run: ["test-desktop", "test-machine-desktop"] },
  { name: "Phone journey", paths: ["apps/web/test/remote.mts"], run: ["test-remote", "test-remote-webkit"] },
  { name: "Adding apps", paths: ["apps/web/test/adding.mts"], run: ["adding-browser"] },
  { name: "Search journey", paths: ["apps/web/test/find.mts"], run: ["find-browser"] },
  { name: "Names and photos of people", paths: ["apps/web/test/names.mts"], run: ["names-browser"] },
  { name: "First steps", paths: ["apps/web/test/start.mts"], run: ["founder-browser", "teammate-browser"] },
  { name: "Tabs and page list", paths: ["apps/web/test/station.mts"], run: ["workspaces-browser"] },
  { name: "Opening again", paths: ["apps/web/test/reopen.mts"], run: ["reopen-browser", "stores-browser", "reopen-restored", "test-instance-webkit"] },
  { name: "Separate businesses", paths: ["apps/web/test/apart.mts"], run: ["apart-browser"] },
  { name: "Email addresses", paths: ["apps/web/test/addresses.mts"], run: ["addresses"] },
  { name: "Sign-in of a terminal", paths: ["apps/web/test/{terminals,login,app-sign-in}.mts"], run: ["terminals", "app-sign-in", "terminals-browser", "test-snowblocks"] },
  { name: "Access of an agent", paths: ["apps/web/test/agents.mts"], run: ["agents-browser"] },
  { name: "Late database", paths: ["apps/web/test/waiting.mts"], run: ["late-database"] },
  { name: "Password limits", paths: ["apps/web/test/password-limits.mts"], run: ["password-flood", "password-attempts", "password-tidying"] },
  { name: "Interrupted runs", paths: ["apps/web/test/runner.mts"], run: ["test-runner", "test-runner-desktop"] },
  { name: "Quick checks", paths: ["scripts/{check,ci}-*", "scripts/{lint-rules,refuse-kills,test-ports,test-queue,affected,test-affected}.ts", "scripts/verify.sh", ".github/**", ".ox*rc.json"], run: [] },

  // Read by people and agents. just verify checks what can be checked in them.
  { name: "Documents", paths: ["**/*.md", "docs/**", "research/**", ".agents/**", ".claude/**", "skills-lock.json", "LICENSE"], run: [] },
];

/** Journeys that prove what everything shares, such as the server. They only run with everything. */
// prettier-ignore
export const withEverything = [
  "sign-in", "app-sign-in", "terminals", "stops-while-starting", "late-database", "memberships", "team", "invitations",
  "invitations-interrupted", "live-people", "ownership", "ownership-interrupted", "live-endings",
  "passwords", "passwords-interrupted", "passwords-restored", "blocks", "block-edits", "live",
  "layout", "personal-blocks", "workspace-name", "histories",
];

const matches = (paths: string[], file: string) =>
  paths.some((pattern) => new Bun.Glob(pattern).match(file));
/** Nothing for a file that may affect everything. */
export const ruleOf = (file: string) =>
  matches(shared, file) ? undefined : rules.find(({ paths }) => matches(paths, file));

const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

/** What the branch and the uncommitted work change. A moved file counts at both places. */
function changedSince(base: string) {
  const names = (...args: string[]) =>
    git(...args, "-z")
      .split("\0")
      .filter(Boolean);
  return [
    ...new Set([
      ...names("diff", "--name-only", "--no-renames", base),
      ...names("ls-files", "--others", "--exclude-standard"),
    ]),
  ].toSorted();
}

/** The point where this branch left the base. Main as GitHub has it, if nobody names one. */
function whereItLeft(base?: string) {
  const known = (ref: string) => {
    try {
      return git("rev-parse", "--verify", "--quiet", `${ref}^{commit}`).trim();
    } catch {
      return "";
    }
  };
  const ref = base ?? (known("origin/main") ? "origin/main" : "main");
  if (!known(ref)) throw new Error(`There is no commit ${ref} to compare with. Use --base REF.`);
  const commit = git("merge-base", ref, "HEAD").trim();
  return { commit, text: `${ref} (${commit.slice(0, 7)})` };
}

const some = (files: string[]) =>
  files.slice(0, 3).join(", ") + (files.length > 3 ? ` and ${String(files.length - 3)} more` : "");

const isSuite = (name: string) =>
  [...first, ...macOnly].includes(name) || name in servers || name in onDemand;

/** Say which checks the files need and why, and return what test-all has to run for them. */
function choose(files: string[]) {
  const suites = new Set(["verify"]);
  const journeys = new Set<string>();
  console.log("  verify, the quick checks: always");
  const unsure = files.filter((file) => !ruleOf(file));
  if (unsure.length) {
    console.log(`  Everything: shared or without a rule, ${some(unsure)}`);
    for (const name of [...first, ...Object.keys(servers)]) suites.add(name);
  }
  for (const rule of rules) {
    const changed = files.filter((file) => ruleOf(file) === rule);
    // Name each check once, with the first reason for it.
    const more = rule.run.filter(
      (name) => !suites.has(isSuite(name) ? name : "test-instance-browser") && !journeys.has(name),
    );
    if (!changed.length || (unsure.length && !more.length)) continue;
    console.log(`  ${more.join(", ") || "Nothing more"}: ${rule.name}, ${some(changed)}`);
    for (const name of more)
      if (macOnly.includes(name) && process.platform !== "darwin")
        console.log(`    ${name} needs a Mac, so it does not run here.`);
      else (isSuite(name) ? suites : journeys).add(name);
  }
  if (journeys.size) suites.add(`test-instance-browser=${[...journeys].join(",")}`);
  return [...suites];
}

function options() {
  try {
    return parseArgs({ options: { list: { type: "boolean" }, base: { type: "string" } } }).values;
  } catch (error) {
    throw new Error(`${(error as Error).message}\nUse --list or --base REF.`, { cause: error });
  }
}

if (import.meta.main)
  try {
    const { list, base } = options();
    const { commit, text } = whereItLeft(base);
    const files = changedSince(commit);
    if (!files.length) {
      console.log(`Nothing changed since ${text}.`);
      process.exit();
    }
    console.log(`Changed files since ${text}: ${String(files.length)}. This runs:`);
    const suites = choose(files);
    console.log(
      "This is for while you build. Before the handoff, run just test-all for all of it.",
    );
    if (!list) {
      process.argv.splice(2, Infinity, ...suites);
      await import("./test-all.ts");
    }
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }

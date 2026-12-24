import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

// Nothing here may kill by name or pattern. The first example once ended browsers, apps and agents
// on a whole computer, because macOS reads options after the pattern as more patterns. The examples
// are only given to the hook as text. Nothing here runs them.

const refused = [
  'pkill -KILL -f "^just --no-deps test-instance$" -P 1',
  `cat > test.ts <<'EOF'\n// It's quick.\nexecFileSync("pkill", ["-KILL", "-f", name, "-P", "1"]);\nEOF\nbun test.ts`,
  "cd app; pkill -f vite",
  "just stop && killall node",
  "ls | xargs -n 1 pkill",
  "for name in a b; do pkill -f $name; done",
  "if true; then\n  sudo -n /usr/bin/pkill vite\nfi",
  "echo $(pkill vite)",
  'echo "$(pkill vite)"',
  "docker exec box bash -c 'pkill -INT -f dev.ts; sleep 2'",
  `node -e "execSync('pkill vite')"`,
  'git commit -m "Say\nmore" && git status; pkill -f "vite"',
];
const allowed = [
  "just verify",
  "kill 4711",
  'grep -rnE "pkill|killall" scripts',
  "git grep -c 'pkill' && man pkill",
  "command -v pkill",
  'git commit -m "Refuse pkill; killall too"',
  "cat > notes.md <<'EOF'\nIt never runs `pkill -f` or killall.\nEOF",
  "ls # pkill would be wrong",
  "./pkill-notes.sh",
];

/** Run the hook as the settings name it, so that a wrong path or matcher shows. */
const settings = JSON.parse(readFileSync(".claude/settings.json", "utf8")) as {
  hooks: { PreToolUse: { matcher: string; hooks: { command: string }[] }[] };
};
const [hook] = settings.hooks.PreToolUse.find(({ matcher }) => matcher === "Bash")!.hooks;
const answer = (input: string) =>
  spawnSync("sh", ["-c", hook!.command], {
    encoding: "utf8",
    env: { ...process.env, CLAUDE_PROJECT_DIR: process.cwd() },
    input,
  });
const ask = (command: string) => answer(JSON.stringify({ tool_input: { command } }));

for (const command of refused) {
  const { status, stderr } = ask(command);
  assert.equal(status, 2, `The hook lets this through:\n${command}\n${stderr}`);
  assert.match(stderr, /Signal the process ID you recorded/);
}
for (const command of allowed) assert.equal(ask(command).status, 0, `Refused:\n${command}`);
for (const input of ["", "{}", "no JSON"])
  assert.equal(answer(input).status, 0, `Refused: ${input}`);

const own = ["refuse", "check"].map((name) => `:!scripts/${name}-kills.ts`);
const files = spawnSync(
  "git",
  ["grep", "--untracked", "-nwE", "pkill|killall", "--", ":!*.md", ...own],
  { encoding: "utf8" },
);
// 1 says that nothing was found.
assert(files.status === 0 || files.status === 1, files.stderr);
if (files.status === 0) {
  console.error(
    `These lines name a program that kills by name or pattern. Signal the process ID you recorded instead:\n${files.stdout}`,
  );
  process.exit(1);
}
console.log("No file kills by name or pattern, and the hook refuses it in the shell.");

import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseEnv } from "node:util";

// Sets up checkouts of a throwaway repository, and starts just dev on ports that are taken.

const root = process.cwd();
const temp = mkdtempSync(path.join(tmpdir(), "snowblocks-ports-"));
const main = path.join(temp, "main");
// Git sets variables like GIT_DIR for its hooks. They would point at the real repository.
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/.test(key)));

async function run(script: string, cwd: string, extra: NodeJS.ProcessEnv = {}) {
  const child = spawn("bun", [path.join(root, script)], {
    cwd,
    env: { ...env, ...extra },
    timeout: 30_000,
  });
  let output = "";
  for (const stream of [child.stdout, child.stderr])
    stream.setEncoding("utf8").on("data", (text: string) => (output += text));
  const [code] = (await once(child, "close")) as [number | null];
  return { code, output };
}
const git = (...args: string[]) => execFileSync("git", args, { cwd: main, env, stdio: "pipe" });
function worktree(name: string) {
  const dir = path.join(temp, name);
  git("worktree", "add", "--quiet", "--detach", dir);
  return dir;
}
async function setUp(dir: string) {
  const { code, output } = await run("scripts/local-settings.ts", dir);
  assert.equal(code, 0, output);
  return output;
}
const settings = (dir: string) => readFileSync(path.join(dir, ".env"), "utf8");
function ports(dir: string) {
  const { SNOWBLOCKS_PORT, SNOWBLOCKS_WEB_PORT } = parseEnv(settings(dir));
  return [Number(SNOWBLOCKS_PORT), Number(SNOWBLOCKS_WEB_PORT)];
}
async function listen(port: number, host?: string) {
  const server = createServer().listen({ port, host });
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  return { port: address.port, close: () => server.close() };
}

try {
  execFileSync("git", ["init", "--quiet", main], { env });
  cpSync(path.join(root, ".env.example"), path.join(main, ".env.example"));
  git("add", ".");
  const author = ["-c", "user.name=Test", "-c", "user.email=test@example.com"];
  git(...author, "-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "Start");

  // The main checkout keeps the usual address, and every setting has its explanation.
  await setUp(main);
  assert.deepEqual(ports(main), [3001, 5173]);
  assert.equal(settings(main), readFileSync(path.join(root, ".env.example"), "utf8"));

  // Worktrees that are set up at the same time all get ports of their own.
  const dirs = Array.from({ length: 8 }, (_, index) => worktree(`tree ${String(index)}`));
  await Promise.all(dirs.map(setUp));
  const given = dirs.flatMap(ports);
  assert.equal(new Set([...given, 3001, 5173]).size, 18, `Ports given twice: ${given.join(", ")}`);

  // A settings file stays as it is, and its ports are not given to anyone else.
  const mine = "# mine\nSNOWBLOCKS_PORT=3001\n";
  const old = worktree("old");
  writeFileSync(path.join(old, ".env"), mine);
  assert.match(await setUp(old), /Kept/);
  assert.equal(settings(old), mine);
  const removed = dirs.pop()!;
  const [freed] = ports(removed);
  git("worktree", "remove", "--force", removed);
  writeFileSync(path.join(old, ".env"), `SNOWBLOCKS_WEB_PORT=${String(freed)}\n`);
  const next = worktree("next");
  await setUp(next);
  assert(
    !ports(next).includes(freed!),
    "A port in the settings of another worktree was given away",
  );
  git("worktree", "remove", "--force", next);

  // Ports that a program uses are passed over, whichever way it listens.
  writeFileSync(path.join(old, ".env"), mine);
  for (const host of ["127.0.0.1", undefined]) {
    const taken = await listen(freed!, host);
    const other = worktree("other");
    await setUp(other);
    assert(!ports(other).includes(taken.port), "A port in use was given away");
    taken.close();
    git("worktree", "remove", "--force", other);
  }

  // Starting on a port that was taken names the setting to change.
  for (const host of ["127.0.0.1", undefined])
    for (const key of ["SNOWBLOCKS_PORT", "SNOWBLOCKS_WEB_PORT"]) {
      const taken = await listen(0, host);
      const free = await listen(0, "127.0.0.1");
      free.close();
      const { code, output } = await run("scripts/dev.ts", root, {
        SNOWBLOCKS_HOST: "127.0.0.1",
        SNOWBLOCKS_PORT: String(free.port),
        SNOWBLOCKS_WEB_PORT: String(free.port + 1),
        [key]: String(taken.port),
        // Where the check misses the port, this ends the run before it builds or starts anything.
        PATH: path.dirname(process.execPath),
      });
      taken.close();
      assert.equal(code, 1, output);
      assert.match(output, new RegExp(`port ${String(taken.port)} is already in use.*${key}`));
    }
  console.log("Every checkout gets ports of its own, and a port in use is named.");
} finally {
  rmSync(temp, { recursive: true, force: true });
}

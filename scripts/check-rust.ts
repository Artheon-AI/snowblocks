import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

import { linesOfCode, needless, tooLong } from "./file-length.ts";
import { blockProblems, recordProblems, sizeOf } from "./rust-rules.ts";

// What the compiler does not see in the Rust code: who names a native block, whether the records
// name a kind, and how long a file is. With --lengths it only lists every file that is too long.

const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { encoding: "utf8" })
  .split("\n")
  .filter((file) => /^(apps|crates|packages|scripts)\/.*\.(rs|[cm]?tsx?)$/.test(file))
  .filter((file) => !/\/generated\/|\/routeTree\.gen\.ts$/.test(file) && existsSync(file))
  .map((file) => ({ file, text: readFileSync(file, "utf8") }));
const rust = files.filter(({ file }) => file.endsWith(".rs"));
const sizes = files.map(({ file, text }) =>
  file.endsWith(".rs") ? sizeOf({ file, text }) : { file, all: linesOfCode(text) },
);
const long = sizes.flatMap((size) => tooLong(size) ?? []);

if (process.argv.includes("--lengths")) {
  for (const message of long) console.log(message);
  console.log(`${long.length} of ${files.length} files are too long.`);
  process.exit();
}
// Those that are too long do not fail yet. Oxlint refuses them in the web client.
const problems = [...blockProblems(rust), ...recordProblems(rust), ...needless(sizes)];
for (const problem of problems) console.error(problem);
if (problems.length) process.exit(1);
console.log("The Rust code follows the rules.");

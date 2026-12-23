import { Glob } from "bun";
import { readFileSync } from "node:fs";
import path from "node:path";

// What neither the compiler nor Clippy sees in the SQL of the server.

const server = "apps/server";
const problems: string[] = [];

// SQLx looks only at the table of a column, so it often calls one from an outer join never
// empty. That compiles, and fails when the row is missing. So the query has to say it.
type Saved = {
  query: string;
  describe: { columns: { name: string }[]; nullable: (boolean | null)[] };
};
for (const file of new Glob(".sqlx/query-*.json").scanSync({ cwd: server, dot: true })) {
  const { query, describe } = JSON.parse(readFileSync(path.join(server, file), "utf8")) as Saved;
  if (!/\b(left|right|full)\s+(outer\s+)?join\b/i.test(query)) continue;
  const unmarked = describe.columns
    .filter(({ name }, at) => describe.nullable[at] === false && !/[!?](:.*)?$/s.test(name))
    .map(({ name }) => name);
  if (unmarked.length)
    problems.push(
      `Say whether ${unmarked.join(", ")} can be empty, as in AS "${unmarked[0]!}?" or AS "${unmarked[0]!}!", ` +
        `because this query has an outer join:\n${query}`,
    );
}

// Positions follow the order of commits only because a turn gives them out under its lock.
const turn = "src/platform/turn.rs";
const table = String.raw`(?:only\s+)?(?:public\.)?"?changes\b`;
const writesHistory = new RegExp(
  String.raw`\b(?:insert\s+into|update|delete\s+from|merge\s+into|truncate(?:\s+table)?|copy)\s+${table}` +
    String.raw`|\bset\b[^;]*?\bsync_position\s*=`,
  "i",
);
for (const file of new Glob("src/**/*.{rs,sql}").scanSync({ cwd: server })) {
  if (path.normalize(file) === path.normalize(turn)) continue;
  const text = readFileSync(path.join(server, file), "utf8").replace(/(?:(?<!:)\/\/|--).*$/gm, "");
  if (writesHistory.test(text))
    problems.push(`${server}/${file} writes to the history. Only ${turn} does, see Turn::record.`);
}

for (const problem of problems) console.error(problem);
if (problems.length) process.exit(1);
console.log("The SQL of the server follows the rules.");

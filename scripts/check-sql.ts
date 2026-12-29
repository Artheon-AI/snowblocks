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

// Positions follow the order of commits only because a turn gives them out under its lock, and
// revisions of records only because a save does.
type Writer = {
  only: string;
  beside?: string;
  tests: string;
  see: string;
  tables: string;
  counter?: string;
};
const writers: Writer[] = [
  {
    only: "src/platform/turn.rs",
    tests: "",
    see: "Turn::record",
    tables: "changes",
    counter: "sync_position",
  },
  {
    only: "src/records/save.rs",
    beside: "src/records/save/erase.rs",
    // They need a history that is old or long.
    tests: "src/database_tests/records.rs",
    see: "record",
    tables: "(?:record_revisions|record_counts|record_changes|changed_records)",
  },
];
const histories = writers.map(({ only, beside = "", tests, see, tables, counter }) => {
  const table = String.raw`(?:only\s+)?(?:public\.)?"?${tables}\b`;
  const writes = String.raw`\b(?:insert\s+into|update|delete\s+from|merge\s+into|truncate(?:\s+table)?|copy)\s+${table}`;
  const counts = counter ? String.raw`|\bset\b[^;]*?\b${counter}\s*=` : "";
  const allowed = [only, beside, tests].map((file) => path.normalize(file));
  return { only, see, allowed, writes: new RegExp(writes + counts, "i") };
});
for (const file of new Glob("src/**/*.{rs,sql}").scanSync({ cwd: server })) {
  const text = readFileSync(path.join(server, file), "utf8").replace(/(?:(?<!:)\/\/|--).*$/gm, "");
  for (const { only, see, allowed, writes } of histories)
    if (!allowed.includes(path.normalize(file)) && writes.test(text))
      problems.push(`${server}/${file} writes to the history. Only ${only} does, see ${see}.`);
}

// Every kind of record is saved by the same code, so that code asks a kind and never knows one.
const kinds = [...new Glob("src/native_blocks/**/*.rs").scanSync({ cwd: server })].flatMap(
  (file) => {
    const text = readFileSync(path.join(server, file), "utf8");
    const names = [...text.matchAll(/fn name\(&self\) -> &'static str \{\s*"(\w+)"/g)];
    // The file is called like its table.
    return names.flatMap((name) => [name[1]!, path.basename(file, ".rs")]);
  },
);
if (!kinds.length)
  problems.push("No kind of record was found in src/native_blocks, so nothing was checked.");
const namesKind = new RegExp(
  String.raw`\bnative_blocks\b|(?:\b|_)(?:${kinds.join("|")})(?:\b|_)`,
  "i",
);
for (const file of new Glob("src/**/*.rs").scanSync({ cwd: server })) {
  if (!/^src[\\/]records(\.rs$|[\\/])/.test(file)) continue;
  const text = readFileSync(path.join(server, file), "utf8").replace(/(?<!:)\/\/.*$/gm, "");
  const found = namesKind.exec(text);
  if (found)
    problems.push(
      `${server}/${file} says ${found[0]}. A kind brings what it needs through the trait Kind.`,
    );
}

// Migrations run when an operator updates, on data that nobody can type in again.
for (const file of new Glob("migrations/*.sql").scanSync({ cwd: server })) {
  const text = readFileSync(path.join(server, file), "utf8");
  const refuse = (what: string) => problems.push(`${server}/${file} ${what}`);
  if (/^--\s*no-transaction/im.test(text))
    refuse("runs without a transaction, so a start that is cut off would leave half of it.");
  const statements = text.replace(/--.*$/gm, "").split(";");
  for (const statement of statements) {
    if (/\btruncate\b/i.test(statement)) refuse("empties a table with TRUNCATE.");
    const changesRows = /\bdelete\s+from\b|\bupdate\s+(?!set\b)[^;]*?\bset\b/i;
    if (changesRows.test(statement) && !/\bwhere\b/i.test(statement))
      refuse(`changes every row. Say which with WHERE, if only WHERE true:\n${statement.trim()}`);
  }
  const writes = (name: string) =>
    new RegExp(
      String.raw`\b(?:insert\s+into|update|delete\s+from|merge\s+into)\s+(?:only\s+)?(?:public\.)?"?${name}\b`,
      "i",
    );
  const renames =
    /\bupdate\s+(?:only\s+)?(?:public\.)?"?workspaces\b[^;]*?\bset\b[^;]*?\bname\s*=/i;
  const shared = [writes("blocks"), writes("layouts"), renames].some((write) =>
    statements.some((statement) => write.test(statement)),
  );
  const told = [writes("changes"), /\bsync_position\s*=/i].every((write) =>
    statements.some((statement) => write.test(statement)),
  );
  if (shared && !told)
    refuse(
      "writes blocks, layouts or names without their history. Lock the workspace, take positions and " +
        "write to changes as well, or no open page learns of it.",
    );
}

for (const problem of problems) console.error(problem);
if (problems.length) process.exit(1);
console.log("The SQL of the server follows the rules.");

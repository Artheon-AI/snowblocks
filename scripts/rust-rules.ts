/**
 * What the compiler does not see in the Rust code. Each rule takes files and gives problems, and
 * each problem says what to do instead. `check-rust.ts` runs them on the repository.
 */
import { linesOfCode, type Size } from "./file-length.ts";

export type Source = { file: string; text: string };

type Token = { text: string; at: number };
/** A comment, a text in quotes, a word, `::`, or any other sign. Block comments are read by hand. */
const piece =
  /(?<comment>\/\/.*)|(?<open>\/\*)|(?<string>(?:b|c)?r(#*)"[\s\S]*?"\4|[bc]?"(?:\\[\s\S]|[^"\\])*"|b?'(?:\\(?:u\{\w+\}|x\w\w|.)|[^\\'\n])')|(?:r#)?(?<word>[\p{L}_][\p{L}\p{N}_]*)|(?<sign>::|\S)|\s+/uy;
/** The code in pieces, and the same text with blanks for comments. */
function read(text: string) {
  const tokens: Token[] = [];
  let bare = "";
  piece.lastIndex = 0;
  for (let at = 0; at < text.length; at = piece.lastIndex) {
    const { comment, open, string, word, sign } = piece.exec(text)!.groups!;
    if (open) {
      let depth = 1;
      const edge = /\/\*|\*\//g;
      edge.lastIndex = at + 2;
      while (depth) {
        const found = edge.exec(text);
        depth += !found ? -depth : found[0] === "/*" ? 1 : -1;
        piece.lastIndex = found ? edge.lastIndex : text.length;
      }
    }
    const all = text.slice(at, piece.lastIndex);
    bare += open || comment ? all.replace(/\S/g, " ") : all;
    if (string !== undefined) tokens.push({ text: '"', at });
    else if (word ?? sign) tokens.push({ text: (word ?? sign)!, at });
  }
  return { tokens, bare };
}
const isWord = (text = "") => /^[\p{L}_]/u.test(text);
const lineOf = (text: string, at: number) => text.slice(0, at).split("\n").length;

/** Something that code names, such as `crate::records::Kind`, and the modules around it in its file. */
type Path = { parts: string[]; at: number; inside: string[] };
/** All paths of a file, those of a group one by one. A group and a star are the last part of one. */
function pathsIn(tokens: Token[]) {
  const paths: Path[] = [];
  const modules: { name: string; depth: number }[] = [];
  let depth = 0;
  let next = 0;
  const is = (text: string, ahead = 0) => tokens[next + ahead]?.text === text;
  function path(before: string[]) {
    const { at } = tokens[next]!;
    const parts = [...before];
    const add = () => paths.push({ parts, at, inside: modules.map(({ name }) => name) });
    while (isWord(tokens[next]?.text)) {
      parts.push(tokens[next++]!.text);
      if (!is("::")) return void add();
      next++;
    }
    if (is("*") || is("{")) parts.push(tokens[next]!.text);
    add();
    if (!is("{")) return;
    next++;
    while (next < tokens.length && !is("}")) {
      if (is("::")) next++;
      if (is("as")) next += 2;
      else if (isWord(tokens[next]?.text)) path(parts.slice(0, -1));
      else next++;
    }
    next++;
  }
  while (next < tokens.length) {
    if (is("mod") && is("{", 2)) {
      modules.push({ name: tokens[next + 1]!.text, depth: depth++ });
      next += 3;
    } else if (is("pub") && is("(", 1) && (is("in", 2) || is(")", 3))) {
      // Who may see something is no use of it.
      while (next < tokens.length && !is(")")) next++;
    } else if (isWord(tokens[next]!.text)) path([]);
    else {
      if (is("{")) depth++;
      if (is("}") && modules.at(-1)?.depth === --depth) modules.pop();
      next++;
    }
  }
  return paths;
}
/** Where a path starts, how many steps it goes up from there, and what it names then. */
function start({ parts }: Path) {
  let first = parts[0] === "self" ? 1 : 0;
  const own = first;
  while (parts[first] === "super") first++;
  const isCrate = /^(crate|snowblocks_\w+)$/.test(parts[0]!);
  return { up: first - own, isCrate, rest: parts.slice(isCrate ? 1 : first) };
}

/** The block that a file belongs to, and the modules in it that lead there. */
function placeOf(file: string) {
  const inside = /(?:^|\/)native_blocks\/(.+)\.rs$/.exec(file)?.[1]?.split("/");
  if (inside && inside.length > 1 && inside.at(-1) === "mod") inside.pop();
  return inside?.[0] === "mod" ? undefined : inside;
}
const blocksIn = (sources: Source[]) =>
  new Set(sources.flatMap(({ file }) => placeOf(file)?.[0] ?? []));

/** The block that all others build on. */
const base = "crm";
const hidden =
  "hides which block it uses. Write each one out, as in crate::native_blocks::crm, without a group, a star or another name for native_blocks.";
/** A native block names no other one but the CRM, and the CRM names none. */
export function blockProblems(sources: Source[]) {
  const blocks = blocksIn(sources);
  if (!blocks.size)
    return ["No native block was found in a folder native_blocks, so nothing was checked."];
  return sources.flatMap(({ file, text }) => {
    const place = placeOf(file);
    if (!place) return [];
    const [own] = place;
    const isOther = (name: string | undefined) =>
      name !== undefined && name !== own && name !== base && blocks.has(name);
    const problems = new Set<string>();
    const { tokens } = read(text);
    const says = (at: number, what: string) => problems.add(`${file}:${lineOf(text, at)} ${what}`);
    for (const path of pathsIn(tokens)) {
      const { up, isCrate, rest } = start(path);
      const modules = place.length + path.inside.length;
      // What stands right in `native_blocks`, however the path got there.
      const named = path.parts.flatMap((part, at) =>
        part === "native_blocks" ? [path.parts[at + 1]] : [],
      );
      if (up && up === modules) named.push(rest[0]);
      const wrong =
        named.find(isOther) ?? ((isCrate || up > modules) && isOther(rest[0]) && rest[0]);
      if (wrong)
        says(
          path.at,
          `names the block ${wrong}. ${own === base ? "The CRM uses no other block, because every block builds on it." : "A native block uses the records, the platform and the CRM, and no other block."} Let code outside of native_blocks bring the two together.`,
        );
      else if (named.some((name) => name !== own && name !== base)) says(path.at, hidden);
    }
    tokens.forEach(({ at }, first) => {
      const next = (...wanted: string[]) =>
        wanted.every((sign, ahead) => tokens[first + ahead]?.text === sign);
      if (next("#", "[", "path", "=") || next("include", "!")) says(at, hidden);
    });
    return [...problems];
  });
}

/** What all kinds of records say that they and their tables are called. */
function kindsIn(sources: Source[]) {
  const names: string[] = [];
  const problems: string[] = [];
  for (const { file, text } of sources) {
    if (!placeOf(file)) continue;
    const { bare } = read(text);
    const all = (pattern: RegExp) => [...bare.matchAll(pattern)].map(([, name]) => name!);
    const own = all(/\bfn\s+name\s*\(\s*&self\s*\)\s*->\s*&'static\s+str\s*\{\s*"(\w+)"\s*\}/g);
    const tables = all(/\bTable\s*\{(?:[^{}]|\{[^{}]*\})*?\bname:\s*"(\w+)"/g);
    names.push(...own, ...tables);
    if (all(/\bKind\s+for\s/g).length > Math.min(own.length, tables.length))
      problems.push(
        `${file} has a kind without its name in quotes in fn name(&self), or without that of its table in Table. Write it there, because this check looks for both in the records.`,
      );
  }
  if (!names.length && !problems.length)
    problems.push("No kind of record was found in a folder native_blocks, so nothing was checked.");
  return { names, problems };
}
/** Every kind of record is saved by the same code, so that code asks a kind and never knows one, and no block either. */
export function recordProblems(sources: Source[]) {
  const { names, problems } = kindsIn(sources);
  const blocks = blocksIn(sources);
  const records = sources.filter(({ file }) => /^apps\/server\/src\/records(\.rs$|\/)/.test(file));
  if (!records.length)
    problems.push("No file of the records was found in apps/server/src, so nothing was checked.");
  // The name of a block alone can be an ordinary word, and before `_` it is that of a table.
  const words = [...names, "native_blocks", ...[...blocks].map((block) => `${block}_\\w+`)];
  const named = new RegExp(`(?<![a-z0-9])(?:${words.join("|")})(?![a-z0-9])`, "gi");
  for (const { file, text } of records) {
    const { bare, tokens } = read(text);
    const found = new Map<string, number>();
    const add = (name: string, line: number) => found.has(name) || found.set(name, line);
    // `MeetingRow` has the word meeting in it too.
    const apart = bare.replace(/(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/g, " ");
    for (const { 0: name, index } of apart.matchAll(named))
      add(name.toLowerCase(), lineOf(apart, index));
    const depth = file.replace(/^.*\/src\/|(\/mod)?\.rs$/g, "").split("/").length;
    for (const path of pathsIn(tokens)) {
      const { up, isCrate, rest } = start(path);
      // Below the root it is a module of the records.
      const isOutside = isCrate || up >= depth + path.inside.length;
      if (isOutside && blocks.has(rest[0]!)) add(rest[0]!, lineOf(text, path.at));
    }
    for (const [name, line] of found)
      problems.push(
        `${file}:${line} says ${name}. The records know no kind and no block. A kind brings what it needs through the trait Kind.`,
      );
  }
  return problems;
}

/** Where the tests at the end of a file begin, or the end of the file. */
function testsAt(text: string) {
  const { tokens } = read(text);
  const is = (at: number, ...wanted: string[]) =>
    wanted.every((sign, ahead) => tokens[at + ahead]?.text === sign);
  /** The place behind the bracket that closes the one here. */
  function behind(at: number) {
    let depth = 0;
    do {
      const sign = tokens[at++]!.text;
      depth += "([{".includes(sign) ? 1 : ")]}".includes(sign) ? -1 : 0;
    } while (depth && at < tokens.length);
    return at;
  }
  let found: number | undefined;
  for (let at = 0; at < tokens.length;) {
    const gate = is(at, "#", "[", "cfg", "(") ? tokens.slice(at, behind(at + 1)) : [];
    const says = (word: string) => gate.some(({ text }) => text === word);
    const isGate = says("test") && !says("not") && !says("any");
    let next = at;
    while (isGate && is(next, "#", "[")) next = behind(next + 1);
    if (is(next, "pub")) next = is(next + 1, "(") ? behind(next + 1) : next + 1;
    if (isGate && is(next, "mod") && is(next + 2, "{")) {
      found ??= tokens[at]!.at;
      at = behind(next + 2);
    } else {
      found = undefined;
      at = behind(at);
    }
  }
  return found ?? text.length;
}
/** How long a Rust file is, with and without the tests at its end. */
export const sizeOf = ({ file, text }: Source): Size => ({
  file,
  all: linesOfCode(text),
  source: linesOfCode(text.slice(0, testsAt(text))),
});

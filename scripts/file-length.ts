/**
 * How long a file of code may be: the numbers, the way of counting, the exceptions and what is said
 * about one that is too long. `lint-rules.ts` asks for TypeScript. `check-rust.ts` asks for Rust, and
 * whether each exception is still needed.
 */

/** Files that may be longer, each with why it is one thing. `lines` is at most `room` above its length. */
type Exceptions = Record<string, { lines: number; why: string }>;
const exceptions: Exceptions = {
  "apps/web/test/converge.mts": {
    lines: 1436,
    why: "The run is one function. The people, their pages, the events and the comparison at the end share the same state, and parts would only hand it back and forth.",
  },
};
const room = 50;

/** The length of a file. `source` is that of Rust without the tests at its end. */
export type Size = { file: string; all: number; source?: number };

const isTest = (file: string) =>
  file.endsWith(".rs")
    ? /(^|\/)(tests|database_tests)(\/|\.rs$)/.test(file)
    : /^scripts\/|^(apps|packages)\/[^/]+\/test\//.test(file);

/** Counts the lines that are neither blank nor only a comment. */
export function linesOfCode(text: string) {
  let count = 0;
  let isOpen = false;
  let after = text;
  for (const line of text.split("\n")) {
    after = after.slice(line.length + 1);
    let rest = line.trim();
    while (rest && !rest.startsWith("//")) {
      if (isOpen) {
        const end = rest.indexOf("*/");
        isOpen = end < 0;
        rest = isOpen
          ? ""
          : rest
              .slice(end + 2)
              .replace(/^\s*\}/, "")
              .trim();
        continue;
      }
      const opens = /^\{?\/\*/.exec(rest)?.[0];
      // Without its end it is something in quotes, such as a pattern for files.
      const ahead = opens && /\*\/|\/\*/.exec(`${rest.slice(opens.length)}\n${after}`)?.[0];
      if (ahead !== "*/") {
        count++;
        break;
      }
      isOpen = true;
      rest = rest.slice(opens!.length);
    }
  }
  return count;
}

/** How a file is over a limit that has no exception. */
function over({ file, all, source }: Size) {
  if (source !== undefined && source > 600 && !isTest(file))
    return { lines: source, most: 600, which: " without the tests at its end" };
  const whole = isTest(file) || source !== undefined ? 1000 : 500;
  return all > whole ? { lines: all, most: whole, which: "" } : undefined;
}
/** Why this file may not be so long, and what to do. */
export function tooLong(size: Size, known = exceptions) {
  const { file, all } = size;
  const found = over(size);
  const own = known[file];
  if (!found || (own && all <= own.lines)) return undefined;
  const { lines, most, which } = own ? { lines: all, most: own.lines, which: "" } : found;
  return `${file} has ${lines} lines of code and may have ${most}${which}. Split it where its parts are separate things, each with a name that says what it is. If it is one thing, write it into the exceptions in scripts/file-length.ts and say why.`;
}
/** What is wrong with the exceptions, among the lengths of all files. */
export function needless(sizes: Size[], known = exceptions) {
  return Object.entries(known).flatMap(([file, { lines, why }]) => {
    const size = sizes.find((one) => one.file === file);
    const wrong = !size
      ? "There is no such file, so take it out."
      : !over(size)
        ? "The file fits the limit, so take it out."
        : lines - size.all > room
          ? `The file has ${size.all} lines of code, so allow at most ${size.all + room} and not ${lines}.`
          : !why.trim() && "Say why the file is one thing.";
    return wrong ? [`The exception for ${file} in scripts/file-length.ts: ${wrong}`] : [];
  });
}

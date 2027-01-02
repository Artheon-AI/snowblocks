import { read } from "@/features/native-blocks/notes/read";
import { write } from "@/features/native-blocks/notes/write";

const key = (line: string) => line.replace(/^\d{1,2}\.(?= |$)/, "1.");
const linesOf = (text: string) => (text ? text.split("\n") : []);

/** What one side made of each line, counted as `merge.rs` counts it. The longest common part is found another way there. */
function changes(base: string[], other: string[]) {
  const same = (i: number, j: number) => key(base[i]!) === key(other[j]!);
  const best = Array.from({ length: base.length + 1 }, () =>
    Array<number>(other.length + 1).fill(0),
  );
  for (let i = base.length - 1; i >= 0; i--)
    for (let j = other.length - 1; j >= 0; j--)
      best[i]![j] = same(i, j)
        ? best[i + 1]![j + 1]! + 1
        : Math.max(best[i + 1]![j]!, best[i]![j + 1]!);
  const all = [
    ...base.map((says) => ({ says, added: [] as string[] })),
    { added: [] as string[] },
  ] as {
    says?: string | undefined;
    added: string[];
  }[];
  let [i, j] = [0, 0];
  while (i < base.length || j < other.length) {
    if (i < base.length && j < other.length && same(i, j)) {
      i++;
      j++;
      continue;
    }
    const [from, fromOther] = [i, j];
    while (
      (i < base.length || j < other.length) &&
      !(i < base.length && j < other.length && same(i, j))
    )
      if (j >= other.length || (i < base.length && best[i + 1]![j]! >= best[i]![j + 1]!)) i++;
      else j++;
    const lines = other.slice(fromOther, j);
    for (let at = from; at < i; at++) all[at]!.says = lines.shift();
    all[i]!.added = lines;
  }
  return all;
}

/** Puts texts together as the server does, for tests that need no server. */
export function mergeThere(saw: string, saved: string, want: string) {
  const conflicts: {
    line: number;
    want_line: number;
    saw: string;
    saved?: string;
    want?: string;
  }[] = [];
  if (saved === saw || saved === want) return { text: want, conflicts };
  if (want === saw) return { text: saved, conflicts };
  const base = linesOf(saw);
  const [theirs, ours] = [changes(base, linesOf(saved)), changes(base, linesOf(want))];
  const result: string[] = [];
  let wantLine = 0;
  const count = () => result.filter(Boolean).length;
  for (const [at, a] of theirs.entries()) {
    const b = ours[at]!;
    result.push(...a.added);
    if (
      a.added.map(key).join("\n") !== b.added.map(key).join("\n") ||
      a.added.length !== b.added.length
    )
      result.push(...b.added);
    wantLine += b.added.filter(Boolean).length;
    const was = base[at];
    if (was === undefined) break;
    const keyOf = (one?: string) => (one === undefined ? undefined : key(one));
    if (a.says !== was && b.says !== was && keyOf(a.says) !== keyOf(b.says))
      conflicts.push({
        ...{ line: count(), want_line: wantLine, saw: was },
        ...(a.says !== undefined && { saved: a.says }),
        ...(b.says !== undefined && { want: b.says }),
      });
    if (b.says) wantLine++;
    const chosen = a.says === was ? b.says : a.says;
    if (chosen !== undefined) result.push(chosen);
  }
  return { text: write(read(result.join("\n"))), conflicts };
}

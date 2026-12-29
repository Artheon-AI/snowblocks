import { offered } from "@/sync/records/columns";
import type { Column, FieldType } from "@/sync/records/types";

/** The kind of text on the clipboard that keeps what a value is, for a paste in Snowblocks. */
export const OWN = "application/x-snowblocks-value";

type Copied = { type: FieldType["type"]; kind?: string | undefined; text: string };
/** What goes on the clipboard: words for everywhere, and the value itself for a paste here. */
export function copied(is: FieldType, text: string, words: string) {
  const own: Copied = { type: is.type, ...(is.type === "link" && { kind: is.kind }), text };
  // Another program reads a number or a day best without the look that it has here.
  const isPlain = is.type === "number" || is.type === "date";
  return { "text/plain": isPlain ? text : words, [OWN]: JSON.stringify(own) };
}

type Named = {
  id: string;
  name: string;
  /** The same with what tells them from another one of that name. */
  called?: string;
};
/** A text to write, a name to look for among all records of a kind, or why it cannot be. */
export type Pasted = { text: string } | { find: string } | { problem: string } | undefined;

const isCalled = (name: string) => (one: Named) =>
  [one.name, one.called].some((called) => called?.toLowerCase() === name.toLowerCase());

/** Which one of these is called so. */
export function theOne(found: Named[], name: string, nobody: string): Pasted {
  const all = found.filter(isCalled(name));
  if (all.length > 1) return { problem: `Several are called “${name}”. Choose one.` };
  return all[0] ? { text: all[0].id } : { problem: nobody };
}

/** What a paste in a cell of this column does. */
export function pasted(
  { is, label }: Pick<Column, "is" | "label">,
  { words, own }: { words: string; own: string },
  members: Named[],
): Pasted {
  const text = words.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  const hasLines = is.type === "text" && is.lines;
  if (text.includes("\t") || (!hasLines && text.trim().includes("\n")))
    return { problem: "Only one cell can be pasted." };
  const name = text.trim();
  if (!name) return undefined;
  const same = readOwn(own);
  if (is.type === "choice") {
    const options = offered(is.options);
    const id = same?.type === "choice" && options.find((one) => one.id === same.text)?.id;
    return id ? { text: id } : theOne(options, name, `${label} has no option “${name}”.`);
  }
  if (is.type === "person") {
    const id = same?.type === "person" && members.find((one) => one.id === same.text)?.id;
    if (id) return { text: id };
    return theOne(members, name, `Nobody in this workspace is called “${name}”.`);
  }
  if (is.type === "link")
    return same?.type === "link" && same.kind === is.kind ? { text: same.text } : { find: name };
  return { text };
}

/** Another program can have written anything there. */
function readOwn(text: string): Copied | undefined {
  try {
    const value = JSON.parse(text) as Partial<Copied> | null;
    return typeof value?.text === "string" && value.text ? (value as Copied) : undefined;
  } catch {
    return undefined;
  }
}

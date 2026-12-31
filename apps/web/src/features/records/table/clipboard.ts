import type { ClipboardEvent } from "react";

import { invalid } from "@/features/records/refused";
import { readMoney, totalOf } from "@/lib/amounts";
import { addDays, isWithin, readDay, wholeDay, type Day, type Days } from "@/lib/days";
import { kindsOf, linesOf, offered } from "@/sync/records/columns";
import type { Column, FieldType } from "@/sync/records/types";

/** The kind of text on the clipboard that keeps what a value is, for a paste in Snowblocks. */
export const OWN = "application/x-snowblocks-value";

type Copied = { type: FieldType["type"]; kind?: string | undefined; text: string };
/** What goes on the clipboard: words for everywhere, and the value itself for a paste here. */
export function copied(is: FieldType, text: string, words: string) {
  const own: Copied = { type: is.type, ...(is.type === "link" && { kind: is.kind }), text };
  // Another program reads a number or a day best without the look that it has here.
  const money = is.type === "money" ? readMoney(text) : "not_an_amount";
  const isPlain = is.type === "number" || is.type === "date";
  const plain = typeof money !== "string" ? totalOf(money) : isPlain ? text : words;
  return { "text/plain": plain, [OWN]: JSON.stringify(own) };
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
  { is, label, isAll }: Pick<Column, "is" | "label" | "isAll">,
  { words, own }: { words: string; own: string },
  members: Named[],
  /** Which day it is, and which ones the cell can say. */
  { today, days }: { today: Day; days: Days },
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
  if (is.type === "link") {
    if (same?.type !== "link" || ![is.kind, ...kindsOf(is)].includes(same.kind ?? ""))
      return { find: name };
    return isAll || linesOf(same.text).length === 1
      ? { text: same.text }
      : { problem: `Only one ${is.kind} fits here.` };
  }
  if (is.type === "money") {
    const value = same?.type === "money" ? same.text : name;
    const read = readMoney(value);
    const fits =
      typeof read !== "string" && (!read.currency || is.currencies.includes(read.currency));
    return fits ? { text: value } : { problem: `“${name}”: ${invalid(is, value)}` };
  }
  if (is.type === "date") {
    const day = same?.type === "date" ? same.text : readDay(name, today, !!days.last);
    if (!day) return { problem: `“${name}” is not a day.` };
    if (isWithin(day, days)) return { text: day };
    return {
      problem: days.last
        ? `${label} cannot be a day that lies ahead.`
        : `Choose a day from ${days.first === addDays(today, 1) ? "tomorrow" : wholeDay(days.first!)} on.`,
    };
  }
  return { text };
}

/**
 * The whole value that was copied here and is pasted over everything in this field. Another program
 * gets only what it comes to. Nothing if it is no value, or goes in between other text.
 */
export function pastedValue(event: ClipboardEvent<HTMLInputElement>): string | undefined {
  const { value, selectionStart, selectionEnd } = event.currentTarget;
  const own = readOwn(event.clipboardData.getData(OWN));
  if (own?.type !== "money" || (selectionEnd ?? 0) - (selectionStart ?? 0) < value.length)
    return undefined;
  event.preventDefault();
  return own.text;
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

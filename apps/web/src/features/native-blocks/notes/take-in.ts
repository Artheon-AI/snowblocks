import type { Node } from "prosemirror-model";
import type { EditorState, Transaction } from "prosemirror-state";

import { alike, most, pair } from "./pairs";
import { read } from "./read";
import { nodeOf, nodes, writtenOf } from "./schema";
import { writeBlock } from "./write";

type Here = { node: Node; at: number; texts: string[] };

/** Each letter of a part of a block, with what it looks like. */
function lettersOf(node: Node, from: number, to: number) {
  const letters: string[] = [];
  node.nodesBetween(from, to, (child, at) => {
    const looks = JSON.stringify(child.isText ? child.marks : child);
    const text = child.isText ? child.text!.slice(Math.max(0, from - at), to - at) : " ";
    for (let i = 0; i < text.length; i++) letters.push(text[i]! + looks);
  });
  return letters;
}
/** Change only what differs inside of a block, so that a cursor in it stays between its letters. */
function change(tr: Transaction, { node, at }: Here, wanted: Node) {
  if (!node.hasMarkup(wanted.type, wanted.attrs)) tr.setNodeMarkup(at, wanted.type, wanted.attrs);
  const from = node.content.findDiffStart(wanted.content);
  const to = node.content.findDiffEnd(wanted.content);
  if (from === null || !to) return;
  // The same letter twice can count for the start and for the end.
  const twice = Math.max(0, from - Math.min(to.a, to.b));
  const [old, news] = [lettersOf(node, from, to.a + twice), lettersOf(wanted, from, to.b + twice)];
  const kept =
    old.length * news.length > most
      ? []
      : pair(old.length, news.length, (i, j) => (old[i] === news[j] ? 1 : 0));
  let [end, endWanted] = [old.length, news.length];
  for (const [i, j] of [[-1, -1] as const, ...kept].reverse()) {
    if (end > i + 1 || endWanted > j + 1)
      tr.replace(
        at + 1 + from + i + 1,
        at + 1 + from + end,
        wanted.slice(from + j + 1, from + endWanted),
      );
    [end, endWanted] = [i, j];
  }
}

/** Which line of the editor becomes which one of the text. All others go, or are new. */
function match(here: Here[], wanted: string[]): Map<number, number> {
  const isSame = (i: number, j: number) =>
    here[i]!.texts.length === 1 && here[i]!.texts[0] === wanted[j];
  const matches = new Map<number, number>();
  /** Pair what is in both between two places, and look at what is left between those pairs. */
  const between = (
    [from, fromWanted]: [number, number],
    [to, toWanted]: [number, number],
    worth: (i: number, j: number) => number,
    then?: typeof worth,
  ) => {
    const [many, others] = [to - from, toWanted - fromWanted];
    const pairs =
      many * others > most ? [] : pair(many, others, (i, j) => worth(from + i, fromWanted + j));
    for (const [i, j] of pairs) matches.set(from + i, fromWanted + j);
    if (!then) return;
    let last: [number, number] = [from, fromWanted];
    for (const [i, j] of [...pairs, [many, others] as const]) {
      between(last, [from + i, fromWanted + j], then);
      last = [from + i + 1, fromWanted + j + 1];
    }
  };
  let start = 0;
  while (start < here.length && isSame(start, start)) matches.set(start, start++);
  let [end, endWanted] = [here.length, wanted.length];
  while (end > start && endWanted > start && isSame(end - 1, endWanted - 1))
    matches.set(--end, --endWanted);
  // Lines that differ a little are changed in their place.
  const near = (i: number, j: number) => {
    const worth = alike(here[i]!.texts.join("\n\n"), wanted[j]!);
    return worth > 0.3 ? worth : 0;
  };
  between([start, start], [end, endWanted], (i, j) => (isSame(i, j) ? 1 : 0), near);
  return matches;
}

/**
 * Make the editor say this text and touch only the lines that differ. The cursor stays in its line,
 * and undoing takes back only what was written here.
 */
export function takeIn(state: EditorState, text: string): Transaction | undefined {
  const blocks = read(text);
  const wanted = blocks.map((block) => writeBlock(block, 1));
  const here: Here[] = [];
  state.doc.forEach((node, at) => {
    const texts = writtenOf(node).map((written) => written.text);
    // An empty paragraph is saved nowhere. It is where somebody is about to write.
    if (texts.length) here.push({ node, at, texts });
  });
  const now = here.flatMap(({ texts }) => texts);
  if (now.length === wanted.length && now.every((one, at) => one === wanted[at])) return undefined;

  const { tr } = state;
  const { size } = state.doc.content;
  const matches = match(here, wanted);
  // From the end to the start, so that the places before stay right.
  let next = blocks.length;
  let before = here.length ? size : 0;
  for (const [i, line] of [...here.entries()].reverse()) {
    const j = matches.get(i);
    if (j === undefined) continue;
    const added = blocks.slice(j + 1, next).map(nodeOf);
    if (added.length) tr.insert(before, added);
    if (line.texts.length > 1 || line.texts[0] !== wanted[j]) change(tr, line, nodeOf(blocks[j]!));
    [next, before] = [j, line.at];
  }
  if (next) tr.insert(before, blocks.slice(0, next).map(nodeOf));
  // New lines are there by now, so something is always left, unless nothing is wanted.
  if (!blocks.length && here.length === state.doc.childCount)
    tr.insert(size, nodes.paragraph.create());
  for (const [i, { node, at }] of here.entries()) {
    if (matches.has(i)) continue;
    const from = tr.mapping.map(at, 1);
    tr.delete(from, from + node.nodeSize);
  }
  return tr.setStoredMarks(state.storedMarks).setMeta("addToHistory", false);
}

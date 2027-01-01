/** The words that somebody chose for a link while they type its address elsewhere. */
import { closeHistory } from "prosemirror-history";
import type { Node } from "prosemirror-model";
import { Plugin, PluginKey, Selection, TextSelection, type EditorState } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";

import { typedAddress } from "./format";
import { marks, nodes, schema } from "./schema";
import { withSpare } from "./spare-space";

/** `words` is what was chosen. It is empty where the cursor only stood somewhere. */
type Chosen = { from: number; to: number; words: string; isGone?: boolean };
/** Why there is no link. */
export type NoLink = "address" | "changed";

const wordsIn = (doc: Node, from: number, to: number) =>
  doc.textBetween(from, to, "\n", ({ type }) => (type === nodes.break ? "\n" : "\ufffc"));
/** In sight while the form has the keyboard, because then the browser shows no selection. */
const shown = { class: "note-chosen" };

export const linking: Plugin<Chosen | undefined> = new Plugin<Chosen | undefined>({
  key: new PluginKey("linking"),
  state: {
    init: () => undefined,
    apply(tr, now, _, { doc, selection: { from, to } }) {
      const asked = tr.getMeta(linking) as "begin" | "end" | undefined;
      if (asked) return asked === "begin" ? { from, to, words: wordsIn(doc, from, to) } : undefined;
      if (!now || !tr.docChanged) return now;
      if (now.from === now.to) {
        const { pos, deletedAcross } = tr.mapping.mapResult(now.from);
        return { from: pos, to: pos, words: "", isGone: !!now.isGone || deletedAcross };
      }
      const start = tr.mapping.map(now.from, 1);
      const end = Math.max(start, tr.mapping.map(now.to, -1));
      // Where somebody else changed them, they are not the words that were chosen.
      const isGone = !!now.isGone || wordsIn(doc, start, end) !== now.words;
      return { from: start, to: end, words: now.words, isGone };
    },
  },
  props: {
    decorations(state) {
      const now = linking.getState(state);
      if (!now || now.from === now.to || now.isGone) return null;
      return DecorationSet.create(state.doc, [Decoration.inline(now.from, now.to, shown)]);
    },
  },
});

/** Make a link of what was chosen, or of the address itself where nothing was. */
export function link(state: EditorState, typed: string) {
  const now = linking.getState(state);
  const words = typed.trim();
  const address = typedAddress(words);
  if (!address) return "address" satisfies NoLink;
  if (!now || now.isGone) return "changed" satisfies NoLink;
  const mark = marks.link.create({ link: address });
  const { from, to } = now;
  const tr = closeHistory(state.tr.setMeta(linking, "end"));
  if (from < to) {
    // Whoever is mentioned leads to their own page.
    state.doc.nodesBetween(from, to, (node, at) => {
      if (node.isText) tr.addMark(Math.max(from, at), Math.min(to, at + node.nodeSize), mark);
    });
    // Behind them, so that what they type next does not take the place of their words.
    return tr.setSelection(Selection.near(tr.doc.resolve(to), -1)).scrollIntoView();
  }
  const $from = state.doc.resolve(from);
  const looks = $from.marks().filter(({ type }) => type !== marks.link);
  const isSpaced = $from.nodeAfter?.text?.startsWith(" ");
  tr.replaceWith(from, from, [
    schema.text(words, mark.addToSet(looks)),
    ...(isSpaced ? [] : [schema.text(" ", looks)]),
  ]);
  tr.setSelection(TextSelection.create(tr.doc, from + words.length + 1));
  return withSpare(tr.ensureMarks(looks).scrollIntoView());
}

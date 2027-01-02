/** What the keys and the tools of the editor do. */
import { baseKeymap, toggleMark } from "prosemirror-commands";
import { closeHistory, redo, undo } from "prosemirror-history";
import { InputRule, inputRules } from "prosemirror-inputrules";
import { keymap } from "prosemirror-keymap";
import type { Node, NodeType } from "prosemirror-model";
import { Plugin, TextSelection, type Command, type EditorState } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";

import { putDown } from "@/lib/focus";
import type { Kind } from "./format";
import { marks, nodes } from "./schema";

/** What the cursor stands in, for the tools. */
export type Standing = { kind: Kind; bold: boolean; italic: boolean };
export function standing({ selection, storedMarks, doc }: EditorState): Standing {
  const { $anchor, from, to, empty } = selection;
  const has = (mark: "bold" | "italic") => {
    if (empty) return !!marks[mark].isInSet(storedMarks ?? $anchor.marks());
    let all = true;
    doc.nodesBetween(from, to, (node) => {
      if (node.isInline && node.type !== nodes.break && !marks[mark].isInSet(node.marks))
        all = false;
    });
    return all;
  };
  // With everything chosen, the cursor stands around the lines and not in one.
  const line = $anchor.depth ? $anchor.parent : doc.firstChild!;
  return { kind: line.type.name as Kind, bold: has("bold"), italic: has("italic") };
}

export const look = (mark: "bold" | "italic"): Command =>
  toggleMark(marks[mark], undefined, { removeWhenPresent: false });

/** Turn all chosen lines into this kind, or back into paragraphs when all of them are it. */
export const turn =
  (kind: Kind): Command =>
  ({ selection, doc, tr }, dispatch) => {
    const chosen: { node: Node; at: number }[] = [];
    doc.nodesBetween(selection.from, selection.to, (node, at) => {
      if (node.isTextblock) chosen.push({ node, at });
      return false;
    });
    const isBack = chosen.every(({ node }) => node.type === nodes[kind]);
    for (const { node, at } of chosen)
      if (isBack || node.type !== nodes[kind])
        tr.setNodeMarkup(at, isBack ? nodes.paragraph : nodes[kind]);
    dispatch?.(closeHistory(tr).scrollIntoView());
    return true;
  };

/** Somebody chose this, so it is saved at once. */
export const atOnce = "at once";
/** Tick or untick the line at this place. */
export const tick =
  (at?: number): Command =>
  ({ selection, doc, tr }, dispatch) => {
    const place = at ?? selection.$head.before(1);
    const node = doc.nodeAt(place);
    if (node?.type !== nodes.tick) return false;
    dispatch?.(
      closeHistory(tr).setNodeMarkup(place, null, { done: !node.attrs.done }).setMeta(atOnce, true),
    );
    return true;
  };

const isHeading = (type: NodeType) => type === nodes.heading || type === nodes.subheading;
const enter: Command = ({ selection, storedMarks, tr }, dispatch) => {
  tr.deleteSelection();
  const { $from } = tr.selection;
  const { type, content } = $from.parent;
  if (!content.size && type !== nodes.paragraph) tr.setNodeMarkup($from.before(), nodes.paragraph);
  else {
    const next = isHeading(type) ? nodes.paragraph : type;
    const looks = storedMarks ?? selection.$from.marks();
    tr.split($from.pos, 1, [{ type: next, attrs: next === nodes.tick ? { done: false } : null }]);
    tr.ensureMarks(isHeading(type) ? [] : looks);
  }
  dispatch?.(tr.scrollIntoView());
  return true;
};
const breakLine: Command = (state, dispatch) => {
  if (isHeading(state.selection.$from.parent.type)) return enter(state, dispatch);
  const looks = state.storedMarks ?? state.selection.$from.marks();
  const tr = state.tr.replaceSelectionWith(nodes.break.create(), false);
  dispatch?.(tr.ensureMarks(looks).scrollIntoView());
  return true;
};
/** At the start of an item or heading: its words stay, as a paragraph. */
const plain: Command = ({ selection, tr }, dispatch) => {
  const { $from, empty } = selection;
  if (!empty || $from.parentOffset || $from.parent.type === nodes.paragraph) return false;
  dispatch?.(closeHistory(tr).setNodeMarkup($from.before(), nodes.paragraph).scrollIntoView());
  return true;
};
const leave: Command = (_, __, view) => {
  if (view) putDown(view.dom);
  return true;
};

/** What typed signs at the start of a paragraph begin. */
const starts: [RegExp, Kind][] = [
  [/^[-*]\s$/, "bullet"],
  [/^1[.)]\s$/, "number"],
  [/^\[\s?\]\s$/, "tick"],
  [/^##?\s$/, "heading"],
  [/^###\s$/, "subheading"],
];
const rules = starts.map(
  ([typed, kind]) =>
    new InputRule(typed, ({ doc, tr }, _, from, to) => {
      const $from = doc.resolve(from);
      if ($from.parent.type !== nodes.paragraph) return null;
      return closeHistory(tr.delete(from, to).setNodeMarkup($from.before(), nodes[kind]));
    }),
);

/** What stands before the cursor in its line. A mention counts as one letter. */
function lineBefore({ selection: { $from } }: EditorState) {
  const before = $from.parent.textBetween(0, $from.parentOffset, null, (leaf) =>
    leaf.type === nodes.break ? "\n" : "\ufffc",
  );
  return before.slice(before.lastIndexOf("\n") + 1);
}
/** "**word**", with no space inside at its ends. One star is a letter, as in "2 * 3 * 4". */
const inStars = /(?<!\*)\*\*((?![\s*])(?:[^*]|\*(?!\*))*(?<![\s*]))\*\*$/;
function embolden({ state, dispatch }: EditorView) {
  const [all, words] = inStars.exec(lineBefore(state)) ?? [];
  if (!all || !words || !state.selection.empty) return;
  const to = state.selection.from;
  const from = to - all.length;
  // What comes next looks as the stars did.
  const looks = state.storedMarks ?? state.selection.$from.marks();
  const tr = closeHistory(state.tr).addMark(from, to, marks.bold.create());
  dispatch(
    tr
      .delete(to - 2, to)
      .delete(from, from + 2)
      .setStoredMarks(looks),
  );
}
/** The last star is typed first, so that one undo brings all the letters back. */
const typedBold = new Plugin({
  props: {
    handleTextInput(view, from, to, text) {
      if (view.composing || !text.endsWith("*")) return false;
      view.dispatch(view.state.tr.insertText(text, from, to).scrollIntoView());
      embolden(view);
      return true;
    },
    handleDOMEvents: {
      // A keyboard on the screen may write the star as a part of a word.
      compositionend: (view, { data }) => {
        if (data.endsWith("*"))
          setTimeout(() => {
            if (!view.isDestroyed && !view.composing) embolden(view);
          });
      },
    },
  },
});

/** Take in what was typed a moment ago. The editor looks at it only a little later. */
export const flush = (view: EditorView) =>
  (view as unknown as { domObserver: { forceFlush: () => void } }).domObserver.forceFlush();
/** Know what was typed and where the cursor went, which the browser says only a moment later. */
export function catchUp(view: EditorView) {
  flush(view);
  document.dispatchEvent(new Event("selectionchange"));
}

/**
 * On an iPhone the editor lets the page do Enter, and reads afterwards what became of it. An empty
 * item and what was just switched off get lost that way, so it is done here before the page does it.
 */
function phoneEnter(takes: (view: EditorView) => boolean) {
  let done = 0;
  let shift = false;
  let shiftEnter = false;
  return new Plugin({
    props: {
      handleDOMEvents: {
        // Mobile WebKit can say insertParagraph even for Shift+Enter on a keyboard. The one on the
        // screen says Shift of an Enter whenever the next letter would be a capital, without the key.
        keydown(_, { key, shiftKey }) {
          if (key === "Shift") shift = true;
          shiftEnter = key === "Enter" && shiftKey && shift;
          return false;
        },
        keyup(_, { key }) {
          if (key === "Shift") shift = false;
          shiftEnter = false;
          return false;
        },
        blur() {
          shift = false;
          return false;
        },
        beforeinput(view, event) {
          const command = {
            insertParagraph: shiftEnter ? breakLine : enter,
            insertLineBreak: breakLine,
          }[event.inputType];
          if (!command || !event.cancelable || view.composing) return false;
          event.preventDefault();
          done = Date.now();
          catchUp(view);
          const isTaken = command === enter && takes(view);
          if (!isTaken) command(view.state, (tr) => view.dispatch(tr));
          return true;
        },
      },
      // The editor does Enter itself when it sees no change for a while.
      handleKeyDown: (_, { key, isTrusted }) =>
        key === "Enter" && !isTrusted && Date.now() - done < 1_000,
    },
  });
}

/** A heading has one line. What else gets into it, by joining or turning, goes below it. */
const oneLine = new Plugin({
  appendTransaction(changes, _, { doc, tr }) {
    if (!changes.some((change) => change.docChanged)) return null;
    doc.forEach((node, at) => {
      if (!isHeading(node.type)) return;
      let found: number | undefined;
      node.forEach((child, inside) => {
        if (child.type === nodes.break) found ??= at + 1 + inside;
      });
      if (found === undefined) return;
      const from = tr.mapping.map(found);
      tr.delete(from, from + 1).split(from, 1, [{ type: nodes.paragraph }]);
    });
    return tr.docChanged ? tr : null;
  },
});

const { "Mod-Enter": _, ...others } = baseKeymap;
/** `takes` is for what is open over the text and has a use of its own for Enter. */
export const editing = (takes: (view: EditorView) => boolean) => [
  phoneEnter(takes),
  inputRules({ rules }),
  typedBold,
  keymap({
    Enter: enter,
    "Shift-Enter": breakLine,
    "Mod-Enter": (...given) => tick()(...given) || true,
    Backspace: plain,
    "Mod-Backspace": plain,
    "Mod-b": look("bold"),
    "Mod-i": look("italic"),
    "Mod-z": (...given) => undo(...given) || true,
    "Shift-Mod-z": (...given) => redo(...given) || true,
    "Mod-y": (...given) => redo(...given) || true,
    Escape: leave,
  }),
  keymap(others),
  oneLine,
];

/** Put the cursor behind the last letter. */
export const atEnd = ({ doc, tr }: EditorState) => tr.setSelection(TextSelection.atEnd(doc));

/** What somebody types behind an "@", and the mention that comes into its place. */
import { closeHistory, isHistoryTransaction } from "prosemirror-history";
import { Plugin, PluginKey, TextSelection, type EditorState } from "prosemirror-state";

import type { Mention } from "./format";
import { marks, nodes, schema } from "./schema";
import { withSpare } from "./spare-space";

/** Where the "@" stands, and what follows it up to the cursor. */
export type Naming = { from: number; to: number; text: string };

/** So many characters can follow it. */
const LONGEST = 28;
/** A mention counts as one letter, and a break as the start of a line. */
const leafText = (type: { name: string }) => (type === nodes.break ? "\n" : "\ufffc");
const typed = new RegExp(String.raw`(?:^|[\s(\ufffc])@([^@\n\ufffc]{0,${LONGEST}})$`, "u");

/** An "@" inside of a word, such as in an address, is a letter like any other. */
function namingAt({ selection: { $from, empty } }: EditorState): Naming | undefined {
  if (!empty || !$from.parent.isTextblock) return undefined;
  // So much that what stands before the "@" is always among it.
  const start = Math.max(0, $from.parentOffset - 2 * LONGEST - 3);
  const before = $from.parent.textBetween(start, $from.parentOffset, null, ({ type }) =>
    leafText(type),
  );
  const [, text] = typed.exec(before) ?? [];
  if (text === undefined) return undefined;
  return { from: $from.pos - text.length - 1, to: $from.pos, text };
}

const close = "close";
export const naming: Plugin<Naming | undefined> = new Plugin<Naming | undefined>({
  key: new PluginKey("naming"),
  state: {
    init: () => undefined,
    apply(tr, now, _, next) {
      const first = (tr.getMeta("appendedTransaction") as typeof tr | undefined) ?? tr;
      if (first.getMeta(naming) === close) return undefined;
      const isTheirs = first.getMeta("addToHistory") === false;
      if (tr.docChanged && !isTheirs) {
        // What they take back, paste or drop is not typed behind it.
        const how = first.getMeta("uiEvent") as string | undefined;
        if (isHistoryTransaction(first) || first.getMeta("paste") || (how && how !== "input"))
          return undefined;
        const isTyped = tr.steps.some((step) => "slice" in step && !("gapFrom" in step));
        return now || isTyped ? namingAt(next) : undefined;
      }
      if (!now) return undefined;
      // Somebody else wrote, and it stays at its own "@" wherever that is now.
      const from = tr.mapping.map(now.from, 1);
      const to = tr.mapping.map(now.to, -1);
      const { empty, from: cursor } = next.selection;
      if (!empty || cursor !== to) return undefined;
      const here = namingAt(next);
      return here?.from === from && here.text === now.text ? here : undefined;
    },
  },
});

export const closeNaming = (state: EditorState) => state.tr.setMeta(naming, close);

/** Put the mention in the place of exactly what was typed, with a space behind it. */
export function name(state: EditorState, { mention, id }: Mention) {
  const now = naming.getState(state);
  if (!now) return undefined;
  const { from, to } = now;
  const looks = state.selection.$from.marks().filter(({ type }) => type !== marks.link);
  const isSpaced = state.doc.resolve(to).nodeAfter?.text?.startsWith(" ");
  const tr = closeNaming(state).replaceWith(from, to, [
    nodes.mention.create({ mention, id }, null, looks),
    ...(isSpaced ? [] : [schema.text(" ", looks)]),
  ]);
  tr.setSelection(TextSelection.create(tr.doc, from + 2));
  return withSpare(closeHistory(tr.ensureMarks(looks)).scrollIntoView());
}

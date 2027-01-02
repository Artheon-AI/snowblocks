import type { Node } from "prosemirror-model";
import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";

import { writtenOf } from "./schema";

/** Something to choose about a line, counted without the empty ones. `hasLine` if it is there. */
export type Choices = { line: number; hasLine: boolean; place: HTMLElement }[];

/** The blocks with the first line that they do not have any more. */
function endsOf(doc: Node) {
  let lines = 0;
  const ends: { node: Node; at: number; until: number }[] = [];
  doc.forEach((node, at) => {
    for (const { text } of writtenOf(node)) lines += text.split("\n").filter(Boolean).length;
    ends.push({ node, at, until: lines });
  });
  return ends;
}
function draw(doc: Node, all: Choices) {
  const ends = endsOf(doc);
  return DecorationSet.create(
    doc,
    all.flatMap(({ line, hasLine, place }, at) => {
      // Where a line is missing, it stands below the one before.
      const block = ends.find(({ until }) => until > (hasLine ? line : line - 1));
      const after =
        !hasLine && !line ? 0 : block ? block.at + block.node.nodeSize : doc.content.size;
      const widget = Decoration.widget(after, place, {
        ...{ key: `choice ${String(at)}`, side: -1, ignoreSelection: true },
        // Whatever somebody does in there is no writing.
        stopEvent: () => true,
      });
      if (!hasLine || !block) return [widget];
      const looks = { "data-asked": "" };
      return [Decoration.node(block.at, block.at + block.node.nodeSize, looks), widget];
    }),
  );
}

/** Shows what there is to choose below the lines, in elements of the page. */
export const choices: Plugin<DecorationSet> = new Plugin({
  key: new PluginKey<DecorationSet>("choices"),
  state: {
    init: () => DecorationSet.empty,
    apply(tr, now) {
      const all = tr.getMeta(choices) as Choices | undefined;
      return all ? draw(tr.doc, all) : now.map(tr.mapping, tr.doc);
    },
  },
  props: { decorations: (state) => choices.getState(state) },
});

/** A note as the editor holds it. A line of a list is a block like a paragraph, one below the other. */
import { Schema, type DOMOutputSpec, type Mark, type Node, type NodeSpec } from "prosemirror-model";

import {
  addressOf,
  isMention,
  type Block,
  type Kind,
  type Line,
  type Mention,
  type Piece,
} from "./format";
import { tidy } from "./tidy";
import { joinBlocks, writeBlock } from "./write";

const block = (spec: NodeSpec): NodeSpec => ({
  content: "inline*",
  group: "block",
  // Text that replaces all of its words does not change what it is.
  defining: true,
  ...spec,
});
const listOf = (item: HTMLElement) => item.closest("ul, ol");
const isIn = (item: HTMLElement, list: string) => (listOf(item)?.matches(list) ? {} : false);

export const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: block({ defining: false, parseDOM: [{ tag: "p" }], toDOM: () => ["p", 0] }),
    heading: block({ parseDOM: [{ tag: "h2" }], toDOM: () => ["h2", 0] }),
    subheading: block({ parseDOM: [{ tag: "h3" }], toDOM: () => ["h3", 0] }),
    bullet: block({
      parseDOM: [{ tag: "li", getAttrs: (item) => isIn(item, "ul:not([data-ticks])") }],
      toDOM: () => ["ul", ["li", 0]],
    }),
    number: block({
      parseDOM: [{ tag: "li", getAttrs: (item) => isIn(item, "ol") }],
      toDOM: () => ["ol", ["li", 0]],
    }),
    tick: block({
      attrs: { done: { default: false } },
      parseDOM: [
        {
          tag: "li",
          getAttrs: (item) =>
            isIn(item, "ul[data-ticks]") && { done: item.dataset.done !== undefined },
        },
      ],
      toDOM: ({ attrs }): DOMOutputSpec => [
        "ul",
        { "data-ticks": "" },
        ["li", attrs.done ? { "data-done": "" } : {}, 0],
      ],
    }),
    text: { group: "inline" },
    break: {
      ...{ inline: true, group: "inline", selectable: false, linebreakReplacement: true },
      parseDOM: [{ tag: "br" }],
      toDOM: () => ["br"],
    },
    mention: {
      ...{ inline: true, group: "inline", atom: true, selectable: false },
      attrs: { mention: {}, id: {} },
      toDOM: ({ attrs }) => ["span", { "data-mention": `${attrs.mention}:${attrs.id}` }],
    },
  },
  marks: {
    link: {
      attrs: { link: {} },
      // What somebody types behind it does not belong to it.
      inclusive: false,
      parseDOM: [
        {
          tag: "a[href]",
          getAttrs(element) {
            const link = addressOf(element.getAttribute("href") ?? "");
            return link ? { link } : false;
          },
        },
      ],
      toDOM: ({ attrs }) => [
        "a",
        { href: attrs.link as string, target: "_blank", rel: "noopener noreferrer" },
        0,
      ],
    },
    bold: {
      parseDOM: [{ tag: "strong" }, { tag: "b" }, { style: "font-weight=bold" }],
      toDOM: () => ["strong", 0],
    },
    italic: {
      parseDOM: [{ tag: "em" }, { tag: "i" }, { style: "font-style=italic" }],
      toDOM: () => ["em", 0],
    },
  },
});
export const { nodes, marks } = schema;

export const mentionOf = ({ attrs }: Node): Mention => ({
  mention: attrs.mention as Mention["mention"],
  id: attrs.id as string,
});

const marksOf = (piece: Piece): Mark[] => [
  ...("link" in piece && piece.link ? [marks.link.create({ link: piece.link })] : []),
  ...(piece.bold ? [marks.bold.create()] : []),
  ...(piece.italic ? [marks.italic.create()] : []),
];
export const inlineOf = (lines: Line[]): Node[] =>
  lines.flatMap((line, at) => [
    ...(at ? [nodes.break.create()] : []),
    ...line.map((piece) =>
      isMention(piece)
        ? nodes.mention.create({ mention: piece.mention, id: piece.id }, null, marksOf(piece))
        : schema.text(piece.text, marksOf(piece)),
    ),
  ]);
export const nodeOf = ({ kind, lines, done }: Block): Node =>
  nodes[kind].create(kind === "tick" ? { done: !!done } : null, inlineOf(lines));
export const docOf = (blocks: Block[]): Node =>
  nodes.doc.create(null, blocks.length ? blocks.map(nodeOf) : [nodes.paragraph.create()]);

function blockOf(node: Node): Block {
  const lines: Line[] = [[]];
  node.forEach((child) => {
    if (child.type === nodes.break) return void lines.push([]);
    const has = (mark: "bold" | "italic") => marks[mark].isInSet(child.marks) && { [mark]: true };
    const looks = { ...has("bold"), ...has("italic") };
    const link = marks.link.isInSet(child.marks)?.attrs.link as string | undefined;
    lines
      .at(-1)!
      .push(
        child.isText
          ? { text: child.text!, ...(link && { link }), ...looks }
          : { ...mentionOf(child), ...looks },
      );
  });
  return { kind: node.type.name as Kind, lines, done: node.attrs.done === true };
}

export type Written = { kind: Kind; text: string };
// A node never changes, so what somebody does not type in is not written again with every key.
const known = new WeakMap<Node, Written[]>();
/** What is saved for one block of the editor: nothing for an empty paragraph, numbers as "1.". */
export function writtenOf(node: Node): Written[] {
  let written = known.get(node);
  if (!written) {
    written = tidy([blockOf(node)]).map((one) => ({ kind: one.kind, text: writeBlock(one, 1) }));
    known.set(node, written);
  }
  return written;
}
export const numbered = (text: string, step: number) => `${String(step)}${text.slice(1)}`;

export const writeDoc = (doc: Node): string =>
  joinBlocks(
    doc.children.flatMap(writtenOf).map(({ kind, text }) => ({
      kind,
      write: (step) => (kind === "number" ? numbered(text, Math.min(step, 99)) : text),
    })),
  );

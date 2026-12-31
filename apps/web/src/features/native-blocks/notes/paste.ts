import { DOMSerializer, Fragment, Slice, type Node, type ResolvedPos } from "prosemirror-model";
import { TextSelection, type EditorState, type Transaction } from "prosemirror-state";
import type { EditorProps } from "prosemirror-view";

import { isItem, lengthOf, type Kind } from "./format";
import { fromHtml } from "./html";
import { nameIn, type NameOf } from "./names";
import { read, readLine } from "./read";
import { inlineOf, mentionOf, nodeOf, nodes, schema, writeDoc } from "./schema";

const isLine = ({ type }: Node) => type === nodes.paragraph;
/** Paragraphs at its ends go on with the line that they are put into, and other blocks stand alone. */
const sliceOf = (all: readonly Node[]) => {
  const [first, last] = [all.at(0), all.at(-1)];
  return first && last
    ? new Slice(Fragment.from(all), isLine(first) ? 1 : 0, isLine(last) ? 1 : 0)
    : Slice.empty;
};

function fromText(text: string, { parent }: ResolvedPos): Slice {
  // Two of them at the start of a server are what somebody copied, and not one that says something.
  const letters = text.replace(/\\\\/g, String.raw`\\\\`);
  if (/[\r\n]/.test(text) || (isLine(parent) && !parent.content.size))
    return sliceOf(read(letters).map(nodeOf));
  // Within a line a sign that begins one means nothing.
  const line = nodes.paragraph.create(null, inlineOf([readLine(letters)]));
  return new Slice(Fragment.from(line), 1, 1);
}

/** Copied out, the items of a list stand in one list, and whoever is mentioned has a name. */
class Copied extends DOMSerializer {
  constructor(nameOf: NameOf) {
    super(
      {
        ...DOMSerializer.nodesFromSchema(schema),
        mention: (node) => [
          "span",
          { "data-mention": `${node.attrs.mention}:${node.attrs.id}` },
          nameIn(nameOf, mentionOf(node)),
        ],
      },
      DOMSerializer.marksFromSchema(schema),
    );
  }
  override serializeFragment(...given: Parameters<DOMSerializer["serializeFragment"]>) {
    const [content] = given;
    const all = super.serializeFragment(...given);
    if (!content.firstChild?.isBlock) return all;
    let list: Element | undefined;
    for (const [at, element] of [...(all as DocumentFragment).children].entries()) {
      const { type } = content.child(at);
      const isNext = list && type === content.child(at - 1).type;
      if (isNext) {
        list!.append(...element.childNodes);
        element.remove();
      } else list = isItem(type.name as Kind) ? element : undefined;
    }
    return all;
  }
}

/** The words and names, without signs. */
function wordsOf(slice: Slice, nameOf: NameOf) {
  let text = "";
  let last: Node | undefined;
  slice.content.forEach((node) => {
    const isOneList = last?.type === node.type && isItem(node.type.name as Kind);
    if (last) text += isOneList ? "\n" : "\n\n";
    text += node.textBetween(0, node.content.size, "", (leaf) =>
      leaf.type === nodes.break ? "\n" : nameIn(nameOf, mentionOf(leaf)),
    );
    last = node;
  });
  return text;
}

/** Put it where the cursor is, and the cursor behind it. */
function put({ tr }: EditorState, slice: Slice): Transaction {
  const pasted = [...slice.content.content];
  let last = pasted.pop();
  if (!last) return tr.deleteSelection();
  tr.deleteSelection();
  const { $from } = tr.selection;
  const { parent, parentOffset } = $from;
  const [before, after] = [parent.content.cut(0, parentOffset), parent.content.cut(parentOffset)];
  // An empty paragraph becomes what is pasted. Every other line stays what it is.
  const stays = before.size > 0 || parent.type !== nodes.paragraph;
  const joined = (first: Node) =>
    slice.openStart && stays
      ? [parent.copy(before.append(first.content))]
      : [...(before.size ? [parent.copy(before)] : []), first];
  const [first, ...rest] = pasted;
  const blocks = first ? [...joined(first), ...rest] : joined(last).slice(0, -1);
  if (!first) last = joined(last).at(-1)!;
  const behind = last.content.size;
  if (slice.openEnd) last = last.copy(last.content.append(after));
  blocks.push(last);
  const [from, to] = [$from.before(), $from.after()];
  const at = from + blocks.reduce((size, { nodeSize }) => size + nodeSize, 0) - last.nodeSize;
  if (!slice.openEnd && after.size) blocks.push(parent.copy(after));
  tr.replaceWith(from, to, blocks);
  return tr.setSelection(TextSelection.create(tr.doc, at + 1 + behind));
}

/** Copy and paste. What would make the text longer than `most` is not put in. */
export function clipboard(
  nameOf: NameOf,
  most: number,
  onTooLong: (length: number) => void,
): EditorProps {
  const refuse = (doc: Node) => {
    const length = lengthOf(writeDoc(doc));
    if (length > most) onTooLong(length);
    return length > most;
  };
  return {
    clipboardSerializer: new Copied(nameOf),
    clipboardTextSerializer: (slice) => wordsOf(slice, nameOf),
    clipboardTextParser: fromText,
    clipboardParser: {
      parseSlice: (dom: HTMLElement) => Slice.maxOpen(Fragment.from(fromHtml(dom).map(nodeOf))),
    } as unknown as NonNullable<EditorProps["clipboardParser"]>,
    handlePaste(view, event, slice) {
      // An editor for code puts its colours beside what it means.
      const isCode = event.clipboardData?.types.includes("vscode-editor-data");
      const { state } = view;
      const pasted = isCode
        ? fromText(event.clipboardData!.getData("text/plain"), state.selection.$from)
        : // The editor says itself how much of the first and last line was copied out of a note.
          event.clipboardData?.getData("text/html").includes("data-pm-slice")
          ? slice
          : sliceOf(slice.content.content);
      const tr = put(state, pasted);
      if (!refuse(tr.doc)) view.dispatch(tr.scrollIntoView().setMeta("paste", true));
      return true;
    },
    handleDrop: ({ state }, _, slice, isMoved) =>
      !isMoved && refuse(state.tr.insert(state.doc.content.size, slice.content).doc),
  };
}

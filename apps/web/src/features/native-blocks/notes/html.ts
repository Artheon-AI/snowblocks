/** What a web page or a document that somebody pastes says in our formats. The rest of it goes. */
import {
  addressOf,
  gaps,
  whom,
  type Block,
  type Kind,
  type Line,
  type Mention,
  type Words,
} from "./format";
import { tidy } from "./tidy";

const without =
  "head, script, style, title, noscript, template, object, svg, select, textarea, [hidden]";
const apart = new Set(
  `ADDRESS ARTICLE ASIDE BLOCKQUOTE BODY CAPTION DD DETAILS DIALOG DIV DL DT FIELDSET FIGCAPTION FIGURE
   FOOTER FORM HEADER HR MAIN NAV OL P PRE SECTION SUMMARY TABLE TBODY TFOOT THEAD TR UL`.split(
    /\s+/,
  ),
);
const mentioned = new RegExp(`^(${whom.join("|")}):([0-9a-f-]{36})$`);

type Looks = Omit<Words, "text">;
type Around = Looks & {
  /** The item or heading that this stands in. */
  block?: Block;
  isCell?: boolean;
  isAsTyped?: boolean;
};

/** Bold and italic, by the element and by its style. A document says it either way. */
function looksOf(element: HTMLElement, around: Around): Looks {
  const { fontWeight, fontStyle } = element.style;
  const isBold = fontWeight
    ? fontWeight === "bold" || fontWeight === "bolder" || Number(fontWeight) >= 600
    : element.matches("b, strong") || around.bold;
  const isItalic = fontStyle
    ? fontStyle === "italic" || fontStyle === "oblique"
    : element.matches("i, em") || around.italic;
  const href = element.matches("a") ? (element.getAttribute("href")?.trim() ?? "") : "";
  // Without its beginning it leads to somewhere on the page it is from.
  const link = /^(?:https?|mailto|tel):/i.test(href) ? addressOf(href) : around.link;
  return { bold: !!isBold, italic: !!isItalic, ...(link && { link }) };
}

const isDone = (box: Element | null) =>
  !!box?.matches("[checked], [aria-checked=true], [data-checked=true], [data-done]");
function itemOf(item: HTMLElement): Block {
  const box = item.matches("[role=checkbox], [data-checked], ul[data-ticks] > li")
    ? item
    : item.querySelector(
        ":scope > input[type=checkbox], :scope > :not(ul, ol) input[type=checkbox]",
      );
  if (box) return { kind: "tick", done: isDone(box), lines: [] };
  return { kind: item.closest("ul, ol")?.matches("ol") ? "number" : "bullet", lines: [] };
}
/** A text program writes the items of a list as paragraphs, with the sign or number as letters. */
function listParagraph(element: HTMLElement): Block | undefined {
  if (!/mso-list:(?!\s*(?:none|ignore))/i.test(element.getAttribute("style") ?? ""))
    return undefined;
  const sign = element.querySelector('[style*="mso-list:Ignore" i]')?.textContent ?? "";
  return { kind: /^\s*\(?[\p{L}\p{N}]+[.)]/u.test(sign) ? "number" : "bullet", lines: [] };
}
const headings: Record<string, Kind> = { H1: "heading", H2: "heading" };
for (const name of ["H3", "H4", "H5", "H6"]) headings[name] = "subheading";

export function fromHtml(root: Node): Block[] {
  const blocks: Block[] = [];
  /** Where the next letters go, if nothing ended since the last ones. */
  let line: Line | undefined;
  const place = (around: Around): Line => {
    if (line) return line;
    let block = around.block;
    // After a list in an item comes another item, not the one before that list.
    if (block?.lines.length && blocks.at(-1) !== block)
      block = { ...block, ...(block.kind === "tick" && { done: false }), lines: [] };
    block ??= { kind: "paragraph", lines: [] };
    if (blocks.at(-1) !== block) blocks.push(block);
    line = [];
    block.lines.push(line);
    return line;
  };
  const say = (text: string, around: Around) => {
    const { bold = false, italic = false, link } = around;
    let words = text;
    if (!around.isAsTyped) {
      words = text.replace(/[ \t\n\r\f]+/g, " ");
      const last = line?.at(-1);
      if (!line?.length || (last && "text" in last && /[ \t]$/.test(last.text)))
        words = words.trimStart();
    }
    if (words) place(around).push({ text: words, bold, italic, ...(link && { link }) });
  };
  const end = (around: Around) => {
    if (around.isCell) say(" ", around);
    else line = undefined;
  };
  const walk = (node: Node, around: Around) => {
    if (node.nodeType === 3) return say(node.nodeValue ?? "", around);
    if (node.nodeType !== 1) return node.childNodes.forEach((child) => walk(child, around));
    const element = node as HTMLElement;
    const style = element.getAttribute("style") ?? "";
    if (element.matches(without) || /display:\s*none|mso-list:\s*ignore/i.test(style)) return;
    const { tagName } = element;
    if (tagName === "BR") {
      if (around.isCell) return say(" ", around);
      place(around).push({ text: "\n" });
      return;
    }
    const [, mention, id] = mentioned.exec(element.dataset.mention ?? "") ?? [];
    if (mention && id) {
      const { bold = false, italic = false } = around;
      place(around).push({ mention: mention as Mention["mention"], id, bold, italic });
      return;
    }
    const inside: Around = { ...around, ...looksOf(element, around) };
    if (element.matches("pre") || /white-space:\s*(?:pre|break-spaces)/i.test(style))
      inside.isAsTyped = true;
    const goOn = () => element.childNodes.forEach((child) => walk(child, inside));
    if (element.matches("td, th")) {
      if (element.previousElementSibling) {
        const last = line?.at(-1);
        if (last && "text" in last) last.text = last.text.trimEnd();
        say("\t", { ...around, isAsTyped: true });
      }
      inside.isCell = true;
      return goOn();
    }
    const heading = headings[tagName];
    const block =
      tagName === "LI"
        ? itemOf(element)
        : (listParagraph(element) ?? (heading && !around.block && { kind: heading, lines: [] }));
    const isApart = block || heading || apart.has(tagName);
    if (isApart) end(around);
    if (block && !around.isCell) {
      inside.block = block;
      // It stays, also with nothing in it.
      blocks.push(block);
    }
    goOn();
    if (isApart) end(around);
  };
  walk(root, {});
  // Empty lines are how a page makes room.
  const isEmpty = ({ lines }: Block) =>
    lines.every((one) => one.every((piece) => "text" in piece && isGap(piece.text)));
  return tidy(blocks.filter((block) => !isEmpty(block)));
}
const isGap = (text: string) => Array.from(text).every((letter) => gaps.test(letter));

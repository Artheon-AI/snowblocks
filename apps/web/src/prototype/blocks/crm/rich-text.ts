// PROTOTYPE ONLY. The text of a note and of an email. It is kept as plain lines that an agent can
// write too: "## Heading", "- point", "1. step", "[ ] to do", **bold**, *italic*, [words](address)
// and @[Ines Castell](person:ines) for a contact, a company, a deal or a colleague.

export type LineKind = "p" | "h2" | "h3" | "ul" | "ol" | "todo";
export type TextLine = { kind: LineKind; text: string; done?: boolean };

const MARKS: [RegExp, (match: RegExpExecArray) => TextLine][] = [
  [/^##? (.*)$/, ([, text = ""]) => ({ kind: "h2", text })],
  [/^### (.*)$/, ([, text = ""]) => ({ kind: "h3", text })],
  [
    /^(?:- )?\[( |x)\] ?(.*)$/i,
    ([, mark = "", text = ""]) => ({ kind: "todo", text, done: mark !== " " }),
  ],
  [/^[-•] (.*)$/, ([, text = ""]) => ({ kind: "ul", text })],
  [/^\d{1,2}[.)] (.*)$/, ([, text = ""]) => ({ kind: "ol", text })],
];

/** Lines that follow each other without a blank one are one paragraph with breaks in it. */
export function linesOf(body: string): TextLine[] {
  const lines: TextLine[] = [];
  let joins = false;
  for (const raw of body.replace(/\r/g, "").split("\n")) {
    if (!raw.trim()) {
      joins = false;
      continue;
    }
    let found: TextLine | undefined;
    for (const [pattern, make] of MARKS) {
      const match = pattern.exec(raw);
      if (match) {
        found = make(match);
        break;
      }
    }
    const last = lines.at(-1);
    if (!found && joins && last?.kind === "p") last.text += `\n${raw}`;
    else lines.push(found ?? { kind: "p", text: raw });
    joins = !found;
  }
  return lines;
}

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const INLINE =
  /@\[([^\]]+)\]\(([\w:-]+)\)|\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|\*([^*\n]+)\*|\bhttps?:\/\/[^\s<]*[^\s<.,;:!?)]/g;

export const mentionHtml = (ref: string, name: string): string =>
  `<a data-ref="${escape(ref)}" contenteditable="false" role="link" tabindex="0">${escape(name)}</a>`;

export function inlineHtml(text: string): string {
  let html = "";
  let from = 0;
  for (const match of text.matchAll(INLINE)) {
    const [all, name, ref, words, address, bold, italic] = match;
    html += escape(text.slice(from, match.index));
    if (name && ref) html += mentionHtml(ref, name);
    else if (words && address) html += linkHtml(address, inlineHtml(words));
    else if (bold) html += `<b>${inlineHtml(bold)}</b>`;
    else if (italic) html += `<i>${inlineHtml(italic)}</i>`;
    else html += linkHtml(all, escape(all));
    from = match.index + all.length;
  }
  return `${html}${escape(text.slice(from))}`.replace(/\n/g, "<br>");
}
const linkHtml = (address: string, inside: string) =>
  `<a href="${escape(/^(https?:|mailto:)/.test(address) ? address : `https://${address}`)}" target="_blank" rel="noreferrer">${inside}</a>`;

const TAG: Record<LineKind, [group: string, line: string]> = {
  p: ["", "p"],
  h2: ["", "h2"],
  h3: ["", "h3"],
  ul: ["ul", "li"],
  ol: ["ol", "li"],
  todo: ["ul data-todo", "li"],
};
/** One line with its own marks already as HTML. Lines of one kind of list stand in one list. */
export type HtmlLine = { kind: LineKind; html: string; done?: boolean | undefined };
export function htmlOf(lines: HtmlLine[]): string {
  let html = "";
  lines.forEach(({ kind, html: inside, done }, index) => {
    const [group, tag] = TAG[kind];
    const list = group.split(" ")[0] ?? "";
    if (group && lines[index - 1]?.kind !== kind) html += `<${group}>`;
    html += `<${tag}${kind === "todo" ? ` data-done="${String(done === true)}"` : ""}>${inside || "<br>"}</${tag}>`;
    if (group && lines[index + 1]?.kind !== kind) html += `</${list}>`;
  });
  return html || "<p><br></p>";
}
export const toHtml = (body: string): string =>
  htmlOf(linesOf(body).map(({ text, ...line }) => ({ ...line, html: inlineHtml(text) })));

const PREFIX: Record<LineKind, string> = {
  p: "",
  h2: "## ",
  h3: "### ",
  ul: "- ",
  ol: "",
  todo: "",
};
/** The other way round: what stands in the editor as lines to keep. */
export function toBody(
  lines: { kind: LineKind; text: string; done?: boolean | undefined }[],
): string {
  let body = "";
  let step = 0;
  lines.forEach(({ kind, text, done }, index) => {
    const before = lines[index - 1]?.kind;
    step = kind === "ol" ? step + 1 : 0;
    const words = text.trim();
    const mark =
      kind === "ol"
        ? `${String(step)}. `
        : kind === "todo"
          ? `[${done ? "x" : " "}] `
          : PREFIX[kind];
    if (!words && kind === "p") return;
    const list = kind === "ul" || kind === "ol" || kind === "todo";
    body += `${body ? (list && before === kind ? "\n" : "\n\n") : ""}${mark}${words}`;
  });
  return body;
}

/** Only the words, for a list, a search and one line in the timeline. */
export const wordsOf = (body: string): string =>
  linesOf(body)
    .map(({ text }) =>
      text
        .replace(/@?\[([^\]]+)\]\([^)\s]+\)/g, "$1")
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/\*([^*\n]+)\*/g, "$1"),
    )
    .join("\n");

/** Whom a text mentions, by ref. */
export const mentionsIn = (body: string): string[] =>
  body.includes("@[")
    ? [...body.matchAll(/@\[[^\]]+\]\(([\w:-]+)\)/g)].map(([, ref = ""]) => ref)
    : [];

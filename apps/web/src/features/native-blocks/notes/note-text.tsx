import { Fragment } from "react";

import { OutsideLink } from "@/components/outside";
import { useRecordLink } from "@/features/records/record-link";
import { isItem, isMention, type Block, type Line, type Mention, type Piece } from "./format";
import { nameIn, type NameOf } from "./names";
import { read } from "./read";
import "./note-text.css";

type Look = {
  nameOf: NameOf;
  /** A record that is mentioned leads to its page. */
  opens?: boolean;
};
type OfMention = { piece: Mention; nameOf: NameOf };
/** Whoever is mentioned. */
const Mentioned = ({ piece, nameOf }: OfMention) => (
  <span data-mention={`${piece.mention}:${piece.id}`}>{nameIn(nameOf, piece)}</span>
);
/** The same with a way to its page. A member has none, and what was erased none any more. */
function Opens({ piece, nameOf }: OfMention) {
  const link = useRecordLink(piece.mention, piece.id);
  if (nameOf(piece) === undefined || !("href" in link)) return <Mentioned {...{ piece, nameOf }} />;
  return (
    <a data-mention={`${piece.mention}:${piece.id}`} {...link}>
      {nameIn(nameOf, piece)}
    </a>
  );
}
function Words({ piece, ...look }: Look & { piece: Piece }) {
  const { opens, nameOf } = look;
  let words = <>{!isMention(piece) && piece.text}</>;
  if (isMention(piece))
    words = opens ? <Opens {...{ piece, nameOf }} /> : <Mentioned {...{ piece, nameOf }} />;
  if (piece.italic) words = <em>{words}</em>;
  if (piece.bold) words = <strong>{words}</strong>;
  return !isMention(piece) && piece.link ? (
    <OutsideLink href={piece.link}>{words}</OutsideLink>
  ) : (
    words
  );
}
/* Nothing in a text is ever put somewhere else, so a place is as good as a name. */
const Lines = ({ lines, ...look }: Look & { lines: Line[] }) =>
  lines.map((line, at) => (
    <Fragment key={at}>
      {at > 0 && <br />}
      {line.map((piece, at) => (
        <Words key={at} {...{ piece, ...look }} />
      ))}
    </Fragment>
  ));

/** Items of one kind that stand together, or one other block. */
function groupsOf(blocks: Block[]) {
  const groups: Block[][] = [];
  for (const block of blocks) {
    const last = groups.at(-1);
    if (isItem(block.kind) && last?.[0]?.kind === block.kind) last.push(block);
    else groups.push([block]);
  }
  return groups;
}

/** The text of a note, to read. It needs no editor, and whoever is mentioned has the name of today. */
export function NoteText({ text, ...look }: Look & { text: string }) {
  return (
    <div className="note-text">
      {groupsOf(read(text)).map((group, at) => {
        const [first] = group;
        if (!first) return null;
        const words = <Lines lines={first.lines} {...look} />;
        if (first.kind === "paragraph") return <p key={at}>{words}</p>;
        if (first.kind === "heading") return <h2 key={at}>{words}</h2>;
        if (first.kind === "subheading") return <h3 key={at}>{words}</h3>;
        const List = first.kind === "number" ? "ol" : "ul";
        return (
          <List key={at} data-ticks={first.kind === "tick" ? "" : undefined}>
            {group.map(({ lines, done }, at) => (
              <li key={at} data-done={done ? "" : undefined}>
                <Lines lines={lines} {...look} />
              </li>
            ))}
          </List>
        );
      })}
    </div>
  );
}

import { Fragment } from "react";

import { isItem, isMention, type Block, type Line, type Piece } from "./format";
import { nameIn, type NameOf } from "./names";
import { read } from "./read";
import "./note-text.css";

function Words({ piece, nameOf }: { piece: Piece; nameOf: NameOf }) {
  let words = isMention(piece) ? (
    <span data-mention={`${piece.mention}:${piece.id}`}>{nameIn(nameOf, piece)}</span>
  ) : (
    <>{piece.text}</>
  );
  if (piece.italic) words = <em>{words}</em>;
  if (piece.bold) words = <strong>{words}</strong>;
  return !isMention(piece) && piece.link ? (
    <a href={piece.link} target="_blank" rel="noopener noreferrer">
      {words}
    </a>
  ) : (
    words
  );
}
/* Nothing in a text is ever put somewhere else, so a place is as good as a name. */
const Lines = ({ lines, nameOf }: { lines: Line[]; nameOf: NameOf }) =>
  lines.map((line, at) => (
    <Fragment key={at}>
      {at > 0 && <br />}
      {line.map((piece, at) => (
        <Words key={at} {...{ piece, nameOf }} />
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
export function NoteText({ text, nameOf }: { text: string; nameOf: NameOf }) {
  return (
    <div className="note-text">
      {groupsOf(read(text)).map((group, at) => {
        const [first] = group;
        if (!first) return null;
        const words = <Lines lines={first.lines} nameOf={nameOf} />;
        if (first.kind === "paragraph") return <p key={at}>{words}</p>;
        if (first.kind === "heading") return <h2 key={at}>{words}</h2>;
        if (first.kind === "subheading") return <h3 key={at}>{words}</h3>;
        const List = first.kind === "number" ? "ol" : "ul";
        return (
          <List key={at} data-ticks={first.kind === "tick" ? "" : undefined}>
            {group.map(({ lines, done }, at) => (
              <li key={at} data-done={done ? "" : undefined}>
                <Lines lines={lines} nameOf={nameOf} />
              </li>
            ))}
          </List>
        );
      })}
    </div>
  );
}

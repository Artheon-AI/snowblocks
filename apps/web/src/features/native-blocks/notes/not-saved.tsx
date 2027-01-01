import { useCopy } from "@/components/copy";
import { Button } from "@/components/ui/button";
import { useSource } from "@/features/records/source";
import type { Written } from "@/sync/records/written";
import { Asked } from "./asked";
import { isMention } from "./format";
import type { NameOf } from "./names";
import { NoteText } from "./note-text";
import { read } from "./read";
import { useNames } from "./use-names";

/** So many people and records a note can mention. */
const mostMentions = 200;
const mentionsIn = (text: string) =>
  read(text)
    .flatMap(({ lines }) => lines.flat())
    .filter(isMention).length;
/** So many characters a note can have. */
export const longestText = 50_000;
const count = (letters: number) => letters.toLocaleString("en-US");

/** A text that cannot be saved as it is, to put somewhere else. */
function CopyText({ title = "", text = "" }: { title?: string; text?: string }) {
  const { said, copy } = useCopy([title, text].filter(Boolean).join("\n\n"));
  return (
    <Button variant="outline" size="sm" className="max-sm:h-11" onClick={copy}>
      <span aria-live="polite">{said ?? "Copy the text"}</span>
    </Button>
  );
}

/** Why something is not saved, if it is not only on its way. */
function whyNot({ problem, refused }: Written, text: string) {
  const { length } = text;
  if (problem === "trashed") return "This note is in the trash.";
  if (problem) return "This was not accepted. Check your access and try again.";
  if (refused.text === "erased")
    return "Somebody in this was just erased. Take their name out of your text.";
  if (refused.text && length > longestText) return tooLong(length);
  const mentions = refused.text ? mentionsIn(text) : 0;
  if (mentions > mostMentions)
    return `This has ${count(mentions)} mentions, and a note can have ${count(mostMentions)}.`;
  if (refused.text) return "This text was not accepted.";
  return refused.title && "This title was not accepted.";
}
export const tooLong = (length: number) =>
  `This is too long. It would have ${count(length)} characters, and a note can have ${count(longestText)}.`;

/** What this person wrote and the server does not take, with the way to keep it. */
export function Unsaved({ id, state }: { id: string; state: Written }) {
  const { writing } = useSource().records;
  const text = writing.text(id, "text") ?? "";
  const why = whyNot(state, text);
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-text-2">
      <p role="status">Not saved yet{why && `. ${why}`}</p>
      {why && <CopyText title={writing.text(id, "title") ?? ""} text={text} />}
    </div>
  );
}

/** What somebody wrote and nobody can save any more, to put somewhere else. */
export function NotSaved({
  about,
  why,
  texts: { title = "", text = "" },
  nameOf = () => undefined,
  discard,
}: {
  about: string;
  why: string;
  texts: { title?: string | undefined; text?: string | undefined };
  nameOf?: NameOf;
  discard: () => void;
}) {
  return (
    <Asked about={about}>
      <p role="alert" className="text-text-2">
        {why} This is what you wrote and was not saved:
      </p>
      {title && <p className="type-title wrap-anywhere">{title}</p>}
      {text && <NoteText {...{ text, nameOf }} />}
      <div className="flex flex-wrap gap-2">
        <CopyText {...{ title, text }} />
        <Button variant="ghost" size="sm" className="max-sm:h-11" onClick={discard}>
          Discard
        </Button>
      </div>
    </Asked>
  );
}

/** What this person wrote in a note that went to the trash meanwhile or was erased. */
export function LeftNote({ id }: { id: string }) {
  const { writing } = useSource().records;
  const nameOf = useNames(id);
  const { isGone } = writing.state(id);
  const title = writing.saved(id, "title") || "Untitled";
  return (
    <NotSaved
      about={isGone ? "What you wrote in an erased note" : "What you wrote in a note in the trash"}
      why={isGone ? "Somebody erased this note." : `“${title}” is in the trash.`}
      texts={{ title: writing.wrote(id, "title"), text: writing.wrote(id, "text") }}
      nameOf={nameOf}
      discard={() => writing.discard(id)}
    />
  );
}

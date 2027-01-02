import { useCopy } from "@/components/copy";
import { Button } from "@/components/ui/button";
import { useSource } from "@/features/records/source";
import type { Written } from "@/sync/records/written";
import { Asked } from "./asked";
import { isMention, lengthOf } from "./format";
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
export const longestTitle = 400;
const count = (letters: number) => letters.toLocaleString("en-US");

/** A text that cannot be saved as it is, to put somewhere else. */
function CopyText({
  title = "",
  text = "",
}: {
  title?: string | undefined;
  text?: string | undefined;
}) {
  const { said, copy } = useCopy([title, text].filter(Boolean).join("\n\n"));
  return (
    <Button variant="outline" size="sm" className="max-sm:h-11" onClick={copy}>
      <span aria-live="polite">{said ?? "Copy the text"}</span>
    </Button>
  );
}

/** Why something is not saved, if it is not only on its way. */
export function whyNot({ problem, refused, isLook, isGone }: Written, text: string) {
  const length = lengthOf(text);
  if (isGone) return "Somebody erased this note after it was added. You can add it again.";
  if (isLook) return "Somebody in this was erased. Look through it before you save it.";
  if (problem === "trashed") return "This note is in the trash.";
  if (problem) return "This was not accepted. Check your access and try again.";
  if (refused.text && length > longestText) return tooLong(length);
  const mentions = refused.text ? mentionsIn(text) : 0;
  if (mentions > mostMentions)
    return `This has ${count(mentions)} mentions, and a note can have ${count(mostMentions)}.`;
  if (refused.text) return "This text was not accepted.";
  return refused.title && "This title was not accepted.";
}
/** Why a note that is not open waits for its person. */
export function waitsFor(state: Written, text: string) {
  if (state.isRestored) return "The workspace was restored, and the saved note is another one.";
  return whyNot(state, text) || "Somebody else changed the same words.";
}
export const longTitle = (length: number) =>
  `This is too long. It has ${count(length)} characters, and a title can have ${count(longestTitle)}.`;
export const tooLong = (length: number) =>
  `This is too long. It would have ${count(length)} characters, and a note can have ${count(longestText)}.`;

const onlyHere = "This device has no room to keep it, so it is here only while this page is open.";
/** What this person wrote and the server does not take, with the way to keep it. */
export function Unsaved({ id, state }: { id: string; state: Written }) {
  const { writing } = useSource().records;
  const text = writing.text(id, "text") ?? "";
  const why = whyNot(state, text) || (state.isOnlyHere && onlyHere);
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-text-2">
      <p role="status">Not saved yet{why && `. ${why}`}</p>
      {why && <CopyText title={writing.text(id, "title") ?? ""} text={text} />}
    </div>
  );
}

/** Somebody in it was erased while it waited, so its person looks at their own lines first. */
export function LookThrough({ id, nameOf }: { id: string; nameOf: NameOf }) {
  const { writing } = useSource().records;
  const [title, text] = ["title", "text"].map((field) => writing.wrote(id, field));
  return (
    <Asked about="What you wrote">
      <p role="status" className="text-pretty text-text-2">
        Somebody in this note was erased, so this is not saved yet. Look through what you wrote, and
        take out what should not come back:
      </p>
      {title && <p className="type-title wrap-anywhere">{title}</p>}
      {text && <NoteText {...{ text, nameOf }} />}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" className="max-sm:h-11" onClick={() => writing.looked(id)}>
          Save
        </Button>
        <CopyText {...{ title, text }} />
      </div>
    </Asked>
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

/** What somebody wrote who was made a Viewer before it was saved. */
export function BeforeTheyOnlyRead({ id, nameOf }: { id: string; nameOf?: NameOf }) {
  const { writing } = useSource().records;
  return (
    <NotSaved
      about="What you wrote in a note"
      why="You can only read here now."
      texts={{ title: writing.wrote(id, "title"), text: writing.wrote(id, "text") }}
      {...(nameOf && { nameOf })}
      discard={() => writing.discard(id)}
    />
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

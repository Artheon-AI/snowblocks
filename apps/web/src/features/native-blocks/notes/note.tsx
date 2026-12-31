import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { useCopy } from "@/components/copy";
import { Button } from "@/components/ui/button";
import { useSource } from "@/features/records/source";
import type { Choice, Question } from "@/sync/records/together";
import type { RecordData } from "@/sync/records/types";
import { useOf } from "@/sync/records/use-records";
import type { Written } from "@/sync/records/written";
import type { NameOf } from "./names";
import { NoteEditor } from "./note-editor";
import { NoteText } from "./note-text";
import type { NoteHandle } from "./note-writing";

const longestTitle = 400;
const longestText = 50_000;
const count = (letters: number) => letters.toLocaleString("en-US");

/** Today's names of whoever a note mentions. */
function useNames(id: string): NameOf {
  const { records, members } = useSource();
  const said = useOf(records, id, () => {
    const { mentions = [] } = (records.get(id) ?? {}) as RecordData & {
      mentions?: { kind: string; id: string; name?: string | null }[];
    };
    return JSON.stringify(mentions.map((one) => [`${one.kind} ${one.id}`, one.name]));
  });
  return useCallback(
    ({ mention, id }) => {
      const names = new Map(JSON.parse(said) as [string, string | null][]);
      const name = names.get(`${mention} ${id}`);
      // One that was just pasted is in no answer yet.
      return name ?? (mention === "member" ? members?.get(id)?.name : records.called(id));
    },
    [said, members, records],
  );
}

function Choose({ choices, choose }: { choices: Choice[]; choose: (choice: Choice) => void }) {
  const names = { saved: "Use saved", mine: "Keep mine", both: "Keep both" };
  return (
    <div className="flex flex-wrap gap-2">
      {choices.map((choice) => (
        <Button
          key={choice}
          variant="outline"
          size="sm"
          className="max-sm:h-11"
          onClick={() => choose(choice)}
        >
          {names[choice]}
        </Button>
      ))}
    </div>
  );
}
/** What waits for this person, below what it is about. */
const Asked = ({ about, children }: { about: string; children: ReactNode }) => (
  <div
    role="group"
    aria-label={about}
    className="my-(--space-2) flex cursor-default flex-col gap-2 rounded-lg border border-hair bg-card p-(--space-3) text-sm font-normal whitespace-normal"
  >
    {children}
  </div>
);
function AskedLine({
  question: { saved, mine },
  nameOf,
  choose,
}: {
  question: Question;
  nameOf: NameOf;
  choose: (choice: Choice) => void;
}) {
  const says =
    saved === undefined
      ? "Somebody else removed this line."
      : mine === undefined
        ? "You removed a line here. Somebody else changed it to:"
        : "Somebody else changed this line to:";
  return (
    <Asked about="Two versions of a line">
      <p role="status" className="text-text-2">
        {says}
      </p>
      {/* Alone it would be the first of its list. */}
      {saved !== undefined && <NoteText text={saved.replace(/^\d{1,2}\. /, "")} nameOf={nameOf} />}
      <Choose
        // Of a line and none there is no both.
        choices={
          saved === undefined || mine === undefined ? ["saved", "mine"] : ["saved", "mine", "both"]
        }
        choose={choose}
      />
    </Asked>
  );
}

/** A text that cannot be saved as it is, to put somewhere else. */
export function CopyText({ title = "", text = "" }: { title?: string; text?: string }) {
  const { said, copy } = useCopy([title, text].filter(Boolean).join("\n\n"));
  return (
    <Button variant="outline" size="sm" className="max-sm:h-11" onClick={copy}>
      <span aria-live="polite">{said ?? "Copy the text"}</span>
    </Button>
  );
}

/** Why something is not saved, if it is not only on its way. */
function whyNot({ problem, refused }: Written, length: number) {
  if (problem === "trashed") return "This note is in the trash.";
  if (problem) return "This was not accepted. Check your access and try again.";
  if (refused.text === "erased")
    return "Somebody in this was just erased. Take their name out of your text.";
  if (refused.text && length > longestText) return tooLong(length);
  if (refused.text) return "This text was not accepted.";
  return refused.title && "This title was not accepted.";
}
const tooLong = (length: number) =>
  `This is too long. It would have ${count(length)} characters, and a note can have ${count(longestText)}.`;

/** A note by its title and its text, to read and to write in together. It saves itself. */
export function Note({ id, on }: { id: string; on: string }) {
  const { records, canEdit } = useSource();
  const { writing } = records;
  const nameOf = useNames(id);
  const watch = useCallback((changed: () => void) => writing.watch(id, changed), [writing, id]);
  const state = useSyncExternalStore(watch, () => writing.state(id));
  // Before the editor closes, which it does after what is around it.
  useLayoutEffect(
    () => (canEdit ? writing.open("note", id, on) : undefined),
    [writing, id, on, canEdit],
  );
  useEffect(() => records.showWhole([id]), [records, id]);
  const read = useOf(records, id, () => {
    const note = records.get(id) as (RecordData & { title?: string; text?: string }) | undefined;
    return note && !note.partial ? JSON.stringify([note.title ?? "", note.text ?? ""]) : undefined;
  });
  const [title, text] = read ? (JSON.parse(read) as [string, string]) : [];
  if (canEdit && state.isRead) return <Writing {...{ id, state, nameOf }} />;
  if (text === undefined)
    return (
      <p role="status" className="text-text-3">
        Loading…
      </p>
    );
  return (
    <article aria-label={title || "Untitled"} className="flex flex-col gap-(--space-2)">
      <h3 className="type-title text-[0.9375rem] wrap-anywhere">{title || "Untitled"}</h3>
      <div className="max-w-prose leading-relaxed">
        {text ? <NoteText {...{ text, nameOf }} /> : <p className="text-text-3">Empty</p>}
      </div>
      {state.isUnsaved && <Unsaved {...{ id, state }} />}
    </article>
  );
}

/** What this person wrote and the server does not take, with the way to keep it. */
function Unsaved({ id, state }: { id: string; state: Written }) {
  const { writing } = useSource().records;
  const text = writing.text(id, "text") ?? "";
  const why = whyNot(state, text.length);
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-text-2">
      <p role="status">Not saved yet{why && `. ${why}`}</p>
      {why && <CopyText title={writing.text(id, "title") ?? ""} text={text} />}
    </div>
  );
}

function Writing({ id, state, nameOf }: { id: string; state: Written; nameOf: NameOf }) {
  const { writing } = useSource().records;
  const editor = useRef<NoteHandle>(null);
  const status = useId();
  const [length, setLength] = useState<number>();
  const title = useSyncExternalStore(
    (changed) => writing.watch(id, changed),
    () => writing.text(id, "title") ?? "",
  );
  const hold = useCallback(
    (hand: NoteHandle | null) => {
      editor.current = hand;
      return hand ? writing.hold(id, "text", hand) : undefined;
    },
    [writing, id],
  );
  const choose = (field: string, at: number) => (choice: Choice) => {
    writing.choose(id, field, at, choice);
    // On a phone that would bring up the keyboard over what they look at.
    if (matchMedia("(pointer: fine)").matches) editor.current?.resume();
  };
  const [other] = state.questions.title ?? [];
  const isOff = state.isUnsaved || Object.keys(state.refused).length > 0;
  return (
    <article aria-label={title || "Untitled"} className="flex min-w-0 flex-col gap-(--space-2)">
      <textarea
        rows={1}
        value={title}
        maxLength={longestTitle}
        placeholder="Title"
        aria-label="Title of the note"
        // It is one line, however many it takes.
        onChange={({ target }) => writing.type(id, "title", target.value.replace(/\s*\n\s*/g, " "))}
        onBlur={() => writing.leave(id)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (!event.metaKey && !event.ctrlKey) event.stopPropagation();
          if (event.key === "Enter") {
            event.preventDefault();
            editor.current?.focus();
          }
          if (event.key === "Escape") event.currentTarget.blur();
        }}
        className="field-sizing-content w-full resize-none bg-transparent type-title text-[0.9375rem] outline-none placeholder:text-faint max-sm:text-base"
      />
      {other && (
        <Asked about="Two versions of the title">
          <p role="status" className="wrap-anywhere text-text-2">
            {other.saved
              ? `Somebody else changed this to “${other.saved}”`
              : "Somebody else emptied this."}
          </p>
          <Choose choices={["saved", "mine"]} choose={choose("title", 0)} />
        </Asked>
      )}
      {state.isRestored && <Restored {...{ id, nameOf }} />}
      <div className="max-w-prose min-h-16 leading-relaxed">
        <NoteEditor
          ref={hold}
          start={writing.text(id, "text") ?? ""}
          label="Note"
          placeholder="Write what was said. Type @ to mention somebody."
          nameOf={nameOf}
          most={longestText}
          onChange={(text) => {
            setLength(undefined);
            writing.type(id, "text", text);
          }}
          onLeave={() => writing.leave(id)}
          onTooLong={setLength}
          questions={state.questions.text}
          asks={(question, at) => (
            <AskedLine {...{ question, nameOf }} choose={choose("text", at)} />
          )}
        >
          {(_, text) => text}
        </NoteEditor>
      </div>
      {length !== undefined && (
        <p role="alert" id={status} className="text-sm text-text-2">
          {tooLong(length)}
        </p>
      )}
      {isOff && !state.isRestored && <Unsaved {...{ id, state }} />}
    </article>
  );
}

/** The database went back to a copy, and nobody but this person knows which text counts. */
function Restored({ id, nameOf }: { id: string; nameOf: NameOf }) {
  const { writing } = useSource().records;
  const [title, text] = [writing.saved(id, "title"), writing.saved(id, "text")];
  return (
    <Asked about="Two versions of the note">
      <p role="status" className="text-text-2">
        The workspace was restored. The saved note is this one again:
      </p>
      <p className="type-title wrap-anywhere">{title || "Untitled"}</p>
      {text ? <NoteText {...{ text, nameOf }} /> : <p className="text-text-3">Empty</p>}
      <Choose
        choices={["saved", "mine"]}
        choose={(is) => writing.chooseAll(id, is === "saved" ? is : "mine")}
      />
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

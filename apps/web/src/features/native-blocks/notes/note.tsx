import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { useSource } from "@/features/records/source";
import { putDown } from "@/lib/focus";
import { cn } from "@/lib/utils";
import type { Choice } from "@/sync/records/together";
import { useOf } from "@/sync/records/use-records";
import type { Written } from "@/sync/records/written";
import { Asked, AskedLine, Choose, Restored } from "./asked";
import { isFresh } from "./fresh";
import type { InTrash, NameOf } from "./names";
import {
  BeforeTheyOnlyRead,
  longestText,
  longestTitle,
  LookThrough,
  tooLong,
  Unsaved,
} from "./not-saved";
import { NoteEditor } from "./note-editor";
import { NoteMeta, TitleLine, type NoteRecord } from "./note-head";
import { NoteText } from "./note-text";
import type { NoteHandle } from "./note-writing";
import { useMentioned } from "./use-names";

const paper = "group/note @container flex min-w-0 flex-col gap-(--space-2)";

type About = {
  id: string;
  /** The record on whose page it is. */
  on: string;
  /** It is on its way to the trash, or was never there. */
  gone: () => void;
  /** It is what the page is about, with its tools always in sight. */
  isLarge?: boolean;
};
const titled = (isLarge: boolean) => (isLarge ? "text-xl" : "text-[0.9375rem]");
const written = (isLarge: boolean) =>
  cn("max-w-prose leading-relaxed", isLarge ? "min-h-64 text-base" : "min-h-16");
/**
 * A note by its title, what it is about and its text. Whoever may write in it does so where it
 * stands, together with others, and it saves itself. Everybody else reads it without the editor.
 */
export function Note({ id, on, gone, isLarge = false }: About) {
  const { records, canEdit } = useSource();
  const { writing } = records;
  const mentioned = useMentioned(
    id,
    () => writing.text(id, "text") ?? (records.get(id) as NoteRecord | undefined)?.text ?? "",
  );
  const watch = useCallback((changed: () => void) => writing.watch(id, changed), [writing, id]);
  const state = useSyncExternalStore(watch, () => writing.state(id));
  // Before the editor closes, which it does after what is around it.
  useLayoutEffect(
    () => (canEdit ? writing.open("note", id, on) : undefined),
    [writing, id, on, canEdit],
  );
  const { isUnborn } = state;
  useEffect(() => (isUnborn ? undefined : records.showWhole([id])), [records, id, isUnborn]);
  const read = useOf(records, id, () => {
    const note = records.get(id) as NoteRecord | undefined;
    return note && !note.partial ? JSON.stringify([note.title ?? "", note.text ?? ""]) : undefined;
  });
  const [title, text] = read ? (JSON.parse(read) as [string, string]) : [];
  if (canEdit && state.isRead)
    return <Writing {...{ id, on, gone, isLarge, state, ...mentioned }} />;
  if (text === undefined)
    return (
      <p role="status" className="text-text-3">
        Loading…
      </p>
    );
  return (
    <article aria-label={title || "Untitled"} className={paper}>
      <TitleLine>
        <h3 className={cn("min-w-0 flex-1 type-title wrap-anywhere", titled(isLarge))}>
          {title || "Untitled"}
        </h3>
      </TitleLine>
      <NoteMeta {...{ id, on }} />
      <div className={written(isLarge)}>
        {text ? (
          <NoteText {...{ text, ...mentioned }} opens />
        ) : (
          <p className="text-text-3">Empty</p>
        )}
      </div>
      {/* In the trash its own words stand above it, with the reason. */}
      {state.isUnsaved &&
        (state.problem === "trashed" ? (
          <Unsaved {...{ id, state }} />
        ) : (
          <BeforeTheyOnlyRead id={id} nameOf={mentioned.nameOf} />
        ))}
    </article>
  );
}

function Writing({
  id,
  on,
  gone,
  isLarge = false,
  state,
  nameOf,
  inTrash,
}: About & { state: Written; nameOf: NameOf; inTrash: InTrash }) {
  const { records } = useSource();
  const { writing } = records;
  const editor = useRef<NoteHandle>(null);
  const heading = useRef<HTMLTextAreaElement>(null);
  /** They want to go on in the text, and the editor is still loading. */
  const [isOnward, setOnward] = useState(false);
  const status = useId();
  const [length, setLength] = useState<number>();
  const title = useSyncExternalStore(
    (changed) => writing.watch(id, changed),
    () => writing.text(id, "title") ?? "",
  );
  useEffect(() => {
    if (isFresh(id)) heading.current!.focus();
  }, [id]);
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
  function drop() {
    gone();
    // Without a letter it was never there, and there is nothing to take back.
    if (!writing.drop(id)) records.delete({ kind: "note", id });
  }
  const [other] = state.questions.title ?? [];
  const isOff = state.isUnsaved || state.isOnlyHere || Object.keys(state.refused).length > 0;
  return (
    <article aria-label={title || "Untitled"} className={paper}>
      <TitleLine {...{ drop, isLarge }}>
        <textarea
          ref={heading}
          rows={1}
          value={title}
          maxLength={longestTitle}
          placeholder="Title"
          aria-label="Title of the note"
          // It is one line, however many it takes.
          onChange={({ target }) =>
            writing.type(id, "title", target.value.replace(/\s*\n\s*/g, " "))
          }
          onBlur={() => {
            setOnward(false);
            writing.leave(id);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (!event.metaKey && !event.ctrlKey) event.stopPropagation();
            if (event.key === "Enter") {
              event.preventDefault();
              setOnward(!editor.current);
              editor.current?.focus();
            }
            if (event.key === "Escape") putDown(event.currentTarget);
          }}
          className={cn(
            "field-sizing-content min-w-0 flex-1 resize-none bg-transparent type-title outline-none placeholder:text-faint",
            titled(isLarge),
            !isLarge && "max-sm:text-base",
          )}
        />
      </TitleLine>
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
      <NoteMeta {...{ id, on }} />
      {state.isRestored && <Restored {...{ id, nameOf }} />}
      {state.isLook && <LookThrough {...{ id, nameOf }} />}
      <NoteEditor
        ref={hold}
        start={writing.text(id, "text") ?? ""}
        label="Note"
        placeholder="Write what was said. Type @ to mention somebody."
        {...{ nameOf, inTrash }}
        most={longestText}
        hasFocus={isOnward}
        onChange={(text) => {
          setLength(undefined);
          writing.type(id, "text", text);
        }}
        onLeave={() => writing.leave(id)}
        onTooLong={setLength}
        questions={state.questions.text}
        asks={(question, at) => <AskedLine {...{ question, nameOf }} choose={choose("text", at)} />}
      >
        {(tools, text) => (
          <>
            {isLarge && (
              // It stays over a long text, and so over the keyboard of a phone. No line shows above it.
              <div className="sticky -top-(--space-6) z-10 max-sm:-top-(--space-3) -ml-1 min-h-(--ctl-xs) bg-panel py-1 max-sm:min-h-9">
                {tools}
              </div>
            )}
            <div className={written(isLarge)}>{text}</div>
            {length !== undefined && (
              <p role="alert" id={status} className="text-sm text-text-2">
                {tooLong(length)}
              </p>
            )}
            {isOff && !state.isRestored && !state.isLook && <Unsaved {...{ id, state }} />}
            {/* It keeps its place, so nothing moves when somebody begins to write. */}
            {!isLarge && (
              <div className="pointer-events-none -ml-1 min-h-(--ctl-xs) opacity-0 group-focus-within/note:pointer-events-auto group-focus-within/note:opacity-100 has-[[aria-expanded=true]]:pointer-events-auto has-[[aria-expanded=true]]:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:opacity-100">
                {tools}
              </div>
            )}
          </>
        )}
      </NoteEditor>
    </article>
  );
}

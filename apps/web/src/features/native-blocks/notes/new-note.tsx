import { Dialog } from "@base-ui/react/dialog";
import { Input } from "@base-ui/react/input";
import {
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type SubmitEvent,
} from "react";

import { Alert, field, FormWindow } from "@/components/form-window";
import { Button } from "@/components/ui/button";
import { Scrim } from "@/components/window";
import { About } from "@/features/records/about";
import { useNotice } from "@/features/records/messages";
import { useSource } from "@/features/records/source";
import { useKeyboardRoom } from "@/lib/keyboard-room";
import { hasPage } from "@/lib/kinds";
import { cn } from "@/lib/utils";
import type { Named } from "@/sync/records/types";
import { useFields } from "@/sync/records/use-records";
import { useOpenForm } from "@/sync/unsaved";
import { NOTES } from "./all-notes";
import { lengthOf } from "./format";
import { longestText, longestTitle, longTitle, tooLong, whyNot } from "./not-saved";
import { NoteEditor } from "./note-editor";
import type { NoteHandle } from "./note-writing";
import { useMentioned } from "./use-names";

type NewNoteProps = {
  isOpen: boolean;
  /** Another number each time that somebody opens it. */
  opened: number;
  /** Leads to the page with all notes. */
  toAll: () => void;
  close: () => void;
  finalFocus: () => HTMLElement | boolean;
};
type Wrong = { title?: string | undefined; text?: string | undefined; all?: string | undefined };

/**
 * The window for a note from anywhere. It is no note before they add it, and what they typed is there
 * again if they close it otherwise. Only "Cancel" empties it.
 */
export function NewNote({ isOpen, opened, ...props }: NewNoteProps) {
  const { draft } = useSource().records;
  return (
    <Dialog.Root
      open={isOpen}
      onOpenChange={(open) => {
        // On its way it is the window's no more, and the answer comes in a moment.
        if (open || !draft.isOpen()) return;
        draft.close();
        props.close();
      }}
    >
      <Dialog.Portal>
        <Scrim />
        <Form key={opened} {...props} />
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Form({ toAll, close, finalFocus }: Omit<NewNoteProps, "isOpen" | "opened">) {
  const { records, open } = useSource();
  const { draft, writing } = records;
  const { tell } = useNotice();
  const { fields } = useFields(records, "note");
  const [now, setNow] = useState(() => draft.open("note"));
  const { title = "", text = "" } = now.texts;
  const { about = [] } = now.adds as { about?: Named[] };
  const [start, setStart] = useState(text);
  const [wrong, setWrong] = useState<Wrong>({});
  const [isAdding, setAdding] = useState(false);
  const isOnlyHere = useSyncExternalStore(draft.watch, draft.isOnlyHere);
  const mentioned = useMentioned(now.id, () => text);
  const form = useRef<HTMLFormElement>(null);
  const first = useRef<HTMLInputElement>(null);
  const editor = useRef<NoteHandle>(null);
  const id = useId();
  useOpenForm(true);
  useKeyboardRoom(form);

  const is = fields?.find((one) => one.field === "about");
  const link = is?.type === "link" ? is : undefined;
  function change(next: Partial<typeof now>) {
    const all = { ...now, ...next };
    setNow(all);
    draft.type(all);
  }
  function type(texts: typeof now.texts) {
    change({ texts: { ...now.texts, ...texts } });
    setWrong({});
  }
  const choose = (next: Named[]) => change({ adds: { ...now.adds, about: next } });

  async function add() {
    if (isAdding) return;
    const texts = { title: title.trim(), text: editor.current?.text() ?? text };
    if (!texts.title && !texts.text.trim()) {
      setWrong({ title: "Write something first." });
      return first.current?.focus();
    }
    const letters = lengthOf(texts.title);
    if (letters > longestTitle) {
      setWrong({ title: longTitle(letters) });
      return first.current?.focus();
    }
    setAdding(true);
    setWrong({});
    const own = Object.fromEntries(
      Object.entries(texts).map(([field, mine]) => [field, { base: "", saved: "", mine }]),
    );
    const answer = await writing.add(
      { kind: "note", id: now.id, on: NOTES, adds: { ...now.adds, about }, own },
      draft.release,
    );
    if (typeof answer === "string") {
      close();
      const to = about.find((one) => {
        return !records.get(one.id)?.trashed_at && !records.isMissing(one.id);
      });
      return tell("note", {
        ...(answer === "added"
          ? { said: "Note added", passes: true }
          : { said: "Note not saved yet", why: "It is added as soon as the server answers." }),
        does: {
          name: "Open",
          act: () => (to && hasPage(to.kind) ? open(to.kind, to.id) : toAll()),
        },
      });
    }
    const { refused, adds } = answer;
    // One that arrived and was erased since is gone for good, so this is another one.
    const back = { ...now, ...(refused.isGone && { id: crypto.randomUUID() }), texts, adds };
    draft.takeBack(back);
    setNow(back);
    setStart(texts.text);
    setAdding(false);
    const why = whyNot(refused, texts.text) || "This was not accepted. Try again.";
    if (refused.refused.title) setWrong({ title: why });
    else if (refused.refused.text || refused.isLook) setWrong({ text: why });
    else setWrong({ all: why });
  }
  /** ⌘Enter anywhere in it, before the text or a field has a use of its own for that. */
  function hear(event: KeyboardEvent) {
    if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
    if (event.nativeEvent.isComposing || !form.current?.contains(event.target as Node)) return;
    event.preventDefault();
    event.stopPropagation();
    void add();
  }
  const note = (part: string) => `${id}-${part}`;
  return (
    <FormWindow
      title="New note"
      isSheet
      finalFocus={finalFocus}
      className="max-sm:bottom-[var(--keyboard,0px)] max-sm:max-h-[min(92dvh,calc(100dvh-var(--keyboard,0px)))] max-sm:overflow-hidden"
    >
      <form
        ref={form}
        noValidate
        className="flex min-h-0 min-w-0 flex-col gap-(--space-4)"
        onKeyDownCapture={hear}
        onSubmit={(event: SubmitEvent<HTMLFormElement>) => {
          event.preventDefault();
          // The form for a link is inside of this one only for React.
          if (event.target === event.currentTarget) void add();
        }}
      >
        {/* On a phone this part moves, and the buttons stay above the keyboard. */}
        <div className="flex min-h-0 min-w-0 flex-col gap-(--space-4) max-sm:-mx-(--space-4) max-sm:overflow-y-auto max-sm:px-(--space-4)">
          <div className="flex min-w-0 flex-col gap-(--space-1-5)">
            <label htmlFor={note("title")} className="font-medium">
              Title
            </label>
            <Input
              ref={first}
              id={note("title")}
              autoFocus
              autoComplete="off"
              value={title}
              readOnly={isAdding}
              aria-invalid={!!wrong.title}
              aria-describedby={wrong.title ? note("title-why") : undefined}
              className={cn(field, "w-full")}
              onChange={(event) => type({ title: event.target.value })}
            />
            {wrong.title && (
              <p
                id={note("title-why")}
                role="alert"
                className="text-pretty text-destructive wrap-anywhere"
              >
                {wrong.title}
              </p>
            )}
          </div>
          <div className="flex min-w-0 flex-col gap-(--space-1-5)" inert={isAdding}>
            <NoteEditor
              ref={editor}
              start={start}
              label="Note"
              placeholder="Write what was said. Type @ to mention somebody."
              {...mentioned}
              most={longestText}
              onChange={(text) => type({ text })}
              onTooLong={(length) => setWrong({ text: tooLong(length) })}
            >
              {(tools, text) => (
                <div className="surface-field flex min-w-0 flex-col rounded-lg focus-within:outline-2 focus-within:-outline-offset-1 focus-within:outline-ring focus-within:outline-solid">
                  <div className="flex min-h-[calc(var(--ctl-xs)+0.5rem)] border-b border-hair p-1">
                    {tools}
                  </div>
                  <div className="max-h-[40vh] overflow-y-auto px-3 py-2 [&_.note-text]:min-h-32">
                    {text}
                  </div>
                </div>
              )}
            </NoteEditor>
            {wrong.text && <Alert>{wrong.text}</Alert>}
          </div>
          <div
            role="group"
            aria-labelledby={note("about")}
            className="flex min-w-0 flex-col items-start gap-(--space-1-5)"
          >
            <span id={note("about")} className="font-medium">
              About
            </span>
            <About
              ids={about.map((one) => one.id)}
              is={link}
              most={link?.most ?? 0}
              add={isAdding ? undefined : (one) => choose([...about, one])}
              remove={
                isAdding ? undefined : (gone) => choose(about.filter((one) => one.id !== gone))
              }
            />
          </div>
          {wrong.all && <Alert>{wrong.all}</Alert>}
          {isOnlyHere && (
            <p role="status" className="text-pretty text-text-2">
              There is no room to keep this on this device. It is here only while this page is open.
            </p>
          )}
        </div>
        <div className="mt-1 flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            className="max-sm:h-11 max-sm:flex-1"
            disabled={isAdding}
            onClick={() => {
              draft.drop();
              close();
            }}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            className="max-sm:h-11 max-sm:flex-1"
            disabled={isAdding}
            focusableWhenDisabled
          >
            {isAdding ? "Adding…" : "Add note"}
          </Button>
        </div>
      </form>
    </FormWindow>
  );
}

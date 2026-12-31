// A page with nothing but the text of a note in it, for test/notes.mts. Nobody gets it: it is only
// built there.
import { StrictMode, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import { NoteEditor } from "@/features/native-blocks/notes/note-editor";
import { NoteText } from "@/features/native-blocks/notes/note-text";
import type { NoteHandle } from "@/features/native-blocks/notes/note-writing";
import type { NameOf } from "@/features/native-blocks/notes/names";
import "@/styles/globals.css";

const names: Record<string, string> = {
  contact: "Ines Castell",
  deal: "Pilot",
  member: "Mara Voss",
};
/** What the test asks of the note. */
export type Asked = {
  /** Begin again with this text. */
  open: (text: string) => void;
  /** What the editor says, and what it said to save last. */
  text: () => string;
  saved: () => string[];
  tooLong: () => number[];
  left: () => number;
  /** Put the cursor at the end. */
  end: () => void;
  take: (text: string) => boolean;
  /** Show the text without the editor as well. */
  read: () => void;
  rename: (contact: string) => void;
};

function Page() {
  const [{ start, round }, open] = useState({ start: "", round: 0 });
  const [contact, rename] = useState(names.contact!);
  const note = useRef<NoteHandle>(null);
  const said = useRef({ saved: [] as string[], tooLong: [] as number[], left: 0 });
  const [saved, setSaved] = useState("");
  const nameOf: NameOf = ({ mention }) => (mention === "contact" ? contact : names[mention]);
  useEffect(() => {
    const asked: Asked = {
      open(text) {
        said.current = { saved: [], tooLong: [], left: 0 };
        flushSync(() => open(({ round }) => ({ start: text, round: round + 1 })));
      },
      text: () => note.current!.text(),
      saved: () => said.current.saved,
      tooLong: () => said.current.tooLong,
      left: () => said.current.left,
      end: () => note.current!.focus(),
      take: (text) => note.current!.take(text),
      read: () => setSaved(note.current!.text()),
      rename,
    };
    Object.assign(globalThis, { asked });
  }, []);
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4 bg-card p-5">
      <NoteEditor
        key={round}
        ref={note}
        start={start}
        label="Text of the note"
        placeholder="Write what was said. Type @ to mention somebody."
        nameOf={nameOf}
        onChange={(text) => said.current.saved.push(text)}
        onLeave={() => said.current.left++}
        onTooLong={(length) => said.current.tooLong.push(length)}
      >
        {(tools, text) => (
          <>
            {tools}
            {text}
          </>
        )}
      </NoteEditor>
      <button type="button">After it</button>
      <section aria-label="To read" className="border-t border-hair pt-4">
        <NoteText text={saved} nameOf={nameOf} />
      </section>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Page />
  </StrictMode>,
);

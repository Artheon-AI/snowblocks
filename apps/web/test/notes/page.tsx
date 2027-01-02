// A page with nothing but the text of a note in it, for test/notes.mts. Nobody gets it: it is only
// built there.
import { StrictMode, useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import { NoteEditor } from "@/features/native-blocks/notes/note-editor";
import { NoteText } from "@/features/native-blocks/notes/note-text";
import type { NoteHandle } from "@/features/native-blocks/notes/note-writing";
import type { InTrash, NameOf } from "@/features/native-blocks/notes/names";
import "@/styles/globals.css";
import { InCrm, type Opened } from "../native-blocks/crm/in-crm";
import type { Asked } from "./asked";
import { ines, makeRecords, members, nameOfId } from "./people";

const names: Record<string, string> = {
  contact: "Ines Castell",
  deal: "Pilot",
  member: "Mara Voss",
};
const { records, server } = makeRecords();
const opened: Opened[] = [];
function Page() {
  const [{ start, round }, open] = useState({ start: "", round: 0 });
  const [contact, rename] = useState(names.contact!);
  const note = useRef<NoteHandle>(null);
  const said = useRef({ saved: [] as string[], tooLong: [] as number[], left: 0 });
  const [saved, setSaved] = useState("");
  const [[trashed, erased], remove] = useState<string[]>([]);
  const nameOf = useCallback<NameOf>(
    ({ mention, id }) =>
      id === erased ? undefined : id === ines ? contact : (nameOfId(id) ?? names[mention]),
    [contact, erased],
  );
  const inTrash = useCallback<InTrash>(({ id }) => id === trashed, [trashed]);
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
      read: () => flushSync(() => setSaved(note.current!.text())),
      rename,
      trash: (id) => remove([id, ""]),
      erase: (id) => remove(["", id]),
      server(how) {
        Object.assign(server, how);
        if (!server.holds) for (const go of server.held.splice(0)) go();
      },
      searched: () => server.asked.splice(0),
      opened: () => opened.splice(0),
    };
    Object.assign(globalThis, { asked });
  }, []);
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4 bg-card p-5 text-base">
      <NoteEditor
        key={round}
        ref={note}
        start={start}
        label="Text of the note"
        placeholder="Write what was said. Type @ to mention somebody."
        {...{ nameOf, inTrash }}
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
        <NoteText text={saved} {...{ nameOf, inTrash }} opens />
      </section>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <InCrm {...{ records, members, opened }}>
      <Page />
    </InCrm>
  </StrictMode>,
);

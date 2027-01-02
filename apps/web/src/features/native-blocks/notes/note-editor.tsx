import { useEffect, useState } from "react";

import { NoteText } from "./note-text";
import type { NoteWriting, WritingProps } from "./note-writing";

/** Once it is there, the next note opens with it. */
let loaded: typeof NoteWriting | undefined;

/**
 * The text of a note, to write in. It can be read at once, and the editor, which is large, loads
 * only here. `children` puts the tools beside the text.
 */
export function NoteEditor(props: WritingProps) {
  const [Writing, setWriting] = useState(() => loaded);
  const [hasFailed, setFailed] = useState(false);
  useEffect(() => {
    let isHere = true;
    import("./note-writing").then(
      (part) => {
        loaded = part.NoteWriting;
        if (isHere) setWriting(() => part.NoteWriting);
      },
      () => isHere && setFailed(true),
    );
    return () => {
      isHere = false;
    };
  }, []);

  if (Writing) return <Writing {...props} />;
  const { start, nameOf, inTrash, children } = props;
  const text = (
    <>
      <NoteText text={start} {...{ nameOf, inTrash }} />
      {hasFailed && (
        <p role="alert" className="mt-2 text-sm text-text-3">
          The editor did not load. Reload the page to write.
        </p>
      )}
    </>
  );
  return children ? children(null, text) : text;
}

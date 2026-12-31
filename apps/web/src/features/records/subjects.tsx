import { use, useEffect, useMemo, useState } from "react";

import { among, fits, PAUSE, type Offer } from "./picker";
import { KindLooks, RecordMark } from "./record-mark";
import { useSource } from "./source";

/** Whom records of a kind can be about. Those that have some come first, and then all others. */
export function useSubjects(of: string, text: string, isOpen: boolean): Offer {
  const source = useSource();
  const { records } = source;
  const looks = use(KindLooks);
  const [answer, setAnswer] = useState<{
    text: string;
    found: Awaited<ReturnType<typeof records.subjects>>;
  }>();
  useEffect(() => {
    if (!isOpen) return;
    let isLate = false;
    const timer = setTimeout(
      () => void records.subjects(of, text).then((found) => isLate || setAnswer({ text, found })),
      text ? PAUSE : 0,
    );
    return () => {
      isLate = true;
      clearTimeout(timer);
    };
  }, [records, of, text, isOpen]);
  return useMemo(() => {
    if (!answer) return { items: [], status: "Searching…" };
    const { found } = answer;
    if (!found) return { items: [], status: "Could not search. Check your connection." };
    // The last answer stays until the next one is here, without what they do not mean any more.
    const isLast = answer.text !== text;
    const items = found
      .filter(({ name }) => !isLast || fits(name, text))
      .map(({ id, kind, name }) => ({
        ...{ value: id, label: name || "No name", kind },
        mark: <RecordMark kind={kind} name={name || "No name"} />,
        note: among(source, looks, kind, id),
      }));
    return { items, status: isLast && !items.length ? "Searching…" : undefined };
  }, [source, looks, answer, text]);
}

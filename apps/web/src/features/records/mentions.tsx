import { Fragment, useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Mentions } from "@/sync/records/types";
import { useFields, useShown } from "@/sync/records/use-records";
import { NameOf, useRecordLink } from "./record-link";
import { RecordMark } from "./record-mark";
import { useSource } from "./source";

type Mention = Mentions["mentions"][number];

/** The texts that keep a first or a last name of somebody who is erased, for a person to decide. */
export function MentionsOf({ id, leave }: { id: string; leave: () => void }) {
  const { records } = useSource();
  const [found, setFound] = useState<Mentions | "failed">();
  const [asked, ask] = useState(0);
  useEffect(() => {
    let isOver = false;
    void records.mentions(id).then((now) => {
      if (!isOver) setFound(now ?? "failed");
    });
    return () => void (isOver = true);
  }, [records, id, asked]);
  const all = typeof found === "object" ? found.mentions : undefined;
  // Somebody corrects one while this is open.
  const ids = useMemo(() => [...new Set(all?.map((one) => one.id))], [all]);
  useShown(records, ids);
  useEffect(() => {
    const stops = ids.map((id) => records.watch(id, () => ask((asked) => asked + 1)));
    return () => stops.forEach((stop) => stop());
  }, [records, ids]);

  if (found === "failed")
    return (
      <div className="flex items-center justify-between gap-2">
        <p role="alert">Could not look for texts with a part of the name.</p>
        <Button
          variant="outline"
          size="sm"
          className="max-sm:h-11"
          onClick={() => {
            setFound(undefined);
            ask(asked + 1);
          }}
        >
          Retry
        </Button>
      </div>
    );
  if (!found)
    return (
      <p role="status" className="text-text-3">
        Looking for texts with a part of the name…
      </p>
    );
  if (!all?.length) return null;
  const more = found.count - all.length;
  return (
    <section aria-label="Look at these first" className="flex min-h-0 flex-col gap-1">
      <p className="font-medium">
        {found.count === 1 ? "This keeps" : "These keep"} a part of the name. Correct{" "}
        {found.count === 1 ? "it" : "them"} first:
      </p>
      <ul className="max-h-[30dvh] divide-y divide-hair overflow-y-auto rounded-lg border border-hair-2">
        {all.map((one) => (
          <li key={`${one.id} ${one.field}`}>
            <Line one={one} leave={leave} />
          </li>
        ))}
        {more > 0 && (
          <li className="px-2.5 py-2 text-text-2">and {more.toLocaleString("en")} more</li>
        )}
      </ul>
    </section>
  );
}

function Line({ one, leave }: { one: Mention; leave: () => void }) {
  const { records } = useSource();
  const { kind, id, name, field, text, words, trashed } = one;
  const link = useRecordLink(kind, id);
  const label = useFields(records, kind).fields?.find((is) => is.field === field)?.name;
  return (
    <a
      {...link}
      onClick={(event) => {
        if (!link.onClick) return;
        if (!event.metaKey && !event.ctrlKey) leave();
        link.onClick(event);
      }}
      className={cn(
        "flex min-h-9 items-center gap-2.5 px-2.5 py-1.5 max-sm:min-h-11",
        link.href && "hover:bg-(--wash-on)",
      )}
    >
      <RecordMark {...{ kind, name }} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">
          {field === "name" ? <Marked {...{ text, words }} /> : <NameOf id={id} missing={name} />}
          {trashed && <span className="text-text-3">, in the trash</span>}
        </span>
        {field !== "name" && (
          <span className="line-clamp-2 wrap-anywhere text-text-2">
            {label && `${label}: `}
            <Marked {...{ text: around(text, words[0]), words }} />
          </span>
        )}
      </span>
    </a>
  );
}

/** So much stands before the first word, so that a long note shows where it is. */
const BEFORE = 40;
function around(text: string, word = "") {
  const at = text.indexOf(word) - BEFORE;
  return at > 0 ? `…${text.slice(text.indexOf(" ", at) + 1 || at)}` : text;
}
/** A text with these words in it standing out. */
function Marked({ text, words }: { text: string; words: string[] }) {
  const all = words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return text
    .split(new RegExp(`(?<![\\p{L}\\p{N}])(${all})(?![\\p{L}\\p{N}])`, "u"))
    .map((part, at) => (
      <Fragment key={at}>
        {at % 2 ? <b className="font-semibold text-foreground">{part}</b> : part}
      </Fragment>
    ));
}

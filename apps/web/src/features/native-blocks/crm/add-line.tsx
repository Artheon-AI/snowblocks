import { Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { RecordMark } from "@/features/records/record-mark";
import { useSource } from "@/features/records/source";
import type { RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import type { Adding, SimilarRecord } from "@/sync/records/types";
import { asked, empty, readDraft, type Draft } from "./draft";
import { recordKinds } from "./kinds";
import { useLine } from "./lines";
import { isHereAs, isSame } from "./twin";

/** So long nobody types before the instance is asked who is there already. */
const PAUSE = 150;
const look =
  "sticky left-0 flex h-(--line-h) w-fit min-w-60 items-center gap-2 rounded-md px-3 text-left text-text-3 hover:text-foreground max-sm:h-14 max-sm:px-5";
const small =
  "flex min-w-0 shrink-0 items-center gap-1.5 rounded-md px-2 py-1 hover:bg-(--wash-on)";

/**
 * The line under the last row of a table. A name, a website or an address and Enter make a record,
 * and the line is ready for the next one.
 */
export function AddLine({
  kind,
  start,
  end,
}: {
  kind: RecordKind;
  /** What each one starts with. */
  start: Partial<Draft>;
  /** They leave the line with Esc, and the keyboard goes on elsewhere. */
  end: () => void;
}) {
  const { records, beside } = useSource();
  const { text, sent, setText, save, drop } = useLine(kind);
  // What they typed before they went elsewhere is there again, and the keyboard is where it was.
  const [state, setState] = useState<"closed" | "kept" | "open">(text ? "kept" : "closed");
  const [answer, setAnswer] = useState<{ text: string; twin: SimilarRecord | undefined }>();
  const input = useRef<HTMLInputElement>(null);
  const { one } = recordKinds[kind];
  const label = `New ${one.toLowerCase()}`;
  const draft: Draft = { ...empty, ...start, who: text };
  const read = readDraft(kind, draft);
  const about = read && JSON.stringify(asked(kind, draft));
  useEffect(() => {
    if (!about) return;
    let isLate = false;
    async function look() {
      const found = await records.similar(kind, JSON.parse(about!) as Adding["add"]);
      const twins = found?.similar[0]?.records ?? [];
      if (!isLate) setAnswer({ text, twin: twins.find(({ trashed_at }) => !trashed_at) });
    }
    const timer = setTimeout(() => void look(), PAUSE);
    return () => {
      isLate = true;
      clearTimeout(timer);
    };
  }, [records, kind, about, text]);
  // Only an address or a website says for sure that it is there. A name can be somebody else's.
  const twin = answer?.text === text ? answer.twin : undefined;
  const isTaken = !!twin && isSame(twin);

  function add() {
    if (!read || isTaken) return;
    void save({
      operation: crypto.randomUUID(),
      called: read.name || read.email || text.trim(),
      one: { kind, id: crypto.randomUUID(), add: asked(kind, draft) },
      text,
    });
    setText("");
  }
  const close = () => {
    setText("");
    setState("closed");
  };
  const failed = sent.filter(({ problem }) => problem);
  return (
    <>
      {state !== "closed" ? (
        <div className={cn(look, "w-full max-w-xl hover:text-text-3")}>
          <Plus aria-hidden className="size-4 shrink-0 text-icon" />
          <input
            ref={input}
            autoFocus={state === "open"}
            value={text}
            aria-label={label}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="done"
            placeholder={kind === "company" ? "Name or website" : "Name or email address"}
            onChange={(event) => setText(event.target.value)}
            onBlur={() => !text.trim() && setState("closed")}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Enter") {
                event.preventDefault();
                add();
              } else if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                close();
                end();
              }
            }}
            className="min-w-0 flex-1 bg-transparent text-foreground outline-none max-sm:text-base"
          />
          {twin && (
            <button
              type="button"
              onClick={() => beside(twin.kind as RecordKind, twin.id)}
              className={cn(small, "text-text-2")}
            >
              <RecordMark kind={twin.kind} name={twin.name || "No name"} />
              <span role="status" className="truncate">
                {isHereAs(twin)}
              </span>
              <span className="font-medium text-foreground">Open</span>
            </button>
          )}
          {!isTaken && read && (
            <button
              type="button"
              onClick={() => {
                add();
                input.current?.focus();
              }}
              className={cn(small, "font-medium text-foreground")}
            >
              Add {read.name === text.trim() ? "" : read.name}
            </button>
          )}
        </div>
      ) : (
        <button type="button" onClick={() => setState("open")} className={look}>
          <Plus aria-hidden className="size-4 text-icon" /> {label}
        </button>
      )}
      {failed.map((it) => (
        <div
          key={it.operation}
          role="alert"
          className="sticky left-0 flex min-h-(--line-h) w-full max-w-xl items-center gap-2 px-3 max-sm:px-5"
        >
          <span aria-hidden className="mx-[5px] size-1.5 shrink-0 rounded-full bg-mark-amber" />
          <span className="min-w-0 flex-1 truncate">
            <span className="font-medium">{it.called}</span>{" "}
            <span className="text-text-2">{it.problem}</span>
          </span>
          {it.isUnknown && (
            <Button variant="outline" size="sm" onClick={() => void save(it)}>
              Try again
            </Button>
          )}
          {it.has && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                drop(it);
                beside(it.has!.kind as RecordKind, it.has!.id);
              }}
            >
              Open
            </Button>
          )}
          {!it.isUnknown && !text.trim() && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                drop(it);
                setText(it.text);
                setState("open");
                input.current?.focus();
              }}
            >
              Edit
            </Button>
          )}
          <Button
            variant="tool"
            size="icon-sm"
            aria-label={`Leave out ${it.called}`}
            title="Leave it out"
            onClick={() => drop(it)}
          >
            <X aria-hidden />
          </Button>
        </div>
      ))}
    </>
  );
}

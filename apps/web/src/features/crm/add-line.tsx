import { Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { useSay } from "@/features/records/messages";
import { invalid } from "@/features/records/notice";
import { RecordMark } from "@/features/records/record-mark";
import { useSource } from "@/features/records/source";
import type { RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import type { Adding, SimilarRecord } from "@/sync/records/types";
import { useTypedForm } from "@/sync/unsaved";
import { asked, empty, readDraft, type Draft } from "./draft";
import { recordKinds } from "./kinds";
import { isHereAs, isSame } from "./twin";

/** So long nobody types before the instance is asked who is there already. */
const PAUSE = 150;
/** One that somebody typed, until it is saved. */
type Sent = {
  operation: string;
  called: string;
  one: Adding;
  /** Why it is not there. Missing while it is on its way. */
  problem?: string;
  /** Who has the address already. */
  has?: { kind: string; id: string } | undefined;
  /** Nobody answered, so it can be saved. */
  isUnknown?: boolean;
};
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
  const { records, open } = useSource();
  const say = useSay();
  const [isOpen, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [answer, setAnswer] = useState<{ text: string; twin: SimilarRecord | undefined }>();
  const [sent, setSent] = useState<Sent[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const isHere = useRef(true);
  useEffect(() => {
    isHere.current = true;
    return () => void (isHere.current = false);
  }, []);
  useTypedForm(!!text.trim() || sent.length > 0);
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

  const change = (operation: string, next: Partial<Sent>) =>
    setSent((now) => now.map((it) => (it.operation === operation ? { ...it, ...next } : it)));
  const drop = (operation: string) =>
    setSent((now) => now.filter((it) => it.operation !== operation));
  /** Whoever left the page meanwhile hears of it all the same. */
  function fail({ operation, called }: Sent, next: Partial<Sent>) {
    if (isHere.current) change(operation, next);
    else say(`${called} was not added. ${next.problem}`);
  }
  async function save(it: Sent) {
    change(it.operation, { problem: undefined!, isUnknown: false });
    const result = await records.add(it.operation, [it.one], true);
    if (!result)
      return fail(it, { problem: "Could not confirm that this was saved.", isUnknown: true });
    if ("also" in result) return drop(it.operation);
    const [problem] = result.problems;
    const field = records.fields(kind)?.find((of) => of.field === problem?.field);
    if (problem?.reason === "taken")
      return fail(it, { problem: "Already here.", has: problem.has ?? undefined });
    fail(it, {
      problem:
        problem?.field === "name"
          ? "This name is too long."
          : field
            ? invalid(field)
            : "This was not accepted. Check your access and try again.",
    });
  }
  function add() {
    if (!read || isTaken) return;
    const it: Sent = {
      operation: crypto.randomUUID(),
      called: read.name || read.email || text.trim(),
      one: { kind, id: crypto.randomUUID(), add: asked(kind, draft) },
    };
    setSent((now) => [...now, it]);
    void save(it);
    setText("");
  }
  const close = () => {
    setText("");
    setOpen(false);
  };
  const failed = sent.filter(({ problem }) => problem);
  return (
    <>
      {isOpen ? (
        <div className={cn(look, "w-full max-w-xl hover:text-text-3")}>
          <Plus aria-hidden className="size-4 shrink-0 text-icon" />
          <input
            ref={input}
            autoFocus
            value={text}
            aria-label={label}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="done"
            placeholder={kind === "company" ? "Name or website" : "Name or email address"}
            onChange={(event) => setText(event.target.value)}
            onBlur={() => !text.trim() && setOpen(false)}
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
              onClick={() => open(twin.kind as RecordKind, twin.id)}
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
        <button type="button" onClick={() => setOpen(true)} className={look}>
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
                drop(it.operation);
                open(it.has!.kind as RecordKind, it.has!.id);
              }}
            >
              Open
            </Button>
          )}
          <Button
            variant="tool"
            size="icon-sm"
            aria-label={`Leave out ${it.called}`}
            title="Leave it out"
            onClick={() => drop(it.operation)}
          >
            <X aria-hidden />
          </Button>
        </div>
      ))}
    </>
  );
}

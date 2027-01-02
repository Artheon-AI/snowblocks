import { Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import type { At } from "@/sync/records/edits";
import { isSeveral } from "@/sync/records/reading";
import { useAside, useCell, useLacking, useOf } from "@/sync/records/use-records";
import { Editor } from "./editor";
import { isLeft, type Leaving } from "./leaving";
import { Mark } from "./mark";
import { needsYou, Notice } from "./notice";
import { useShown, useShownLines, useSource } from "./source";
import { First, hintOf, Value } from "./value";

const looks = {
  line: "min-h-(--row-h) items-center px-2 max-sm:min-h-11",
  title: "-mx-1.5 px-1.5",
  about: "-mx-1.5 px-1.5",
};

/** One value on a page. A press changes it where it stands, and its question stands below it. */
export function Place({
  at,
  label,
  empty = "Add",
  hint,
  look = "line",
  startsOpen = false,
  left,
  added,
  className,
}: {
  at: At;
  /** What it is called for whoever hears it. */
  label: string;
  /** Stands there while it says nothing. */
  empty?: string;
  /** An example, for whoever begins with nothing. */
  hint?: string;
  /** A line in the details, the name at the top, or a text about the record. */
  look?: keyof typeof looks;
  /** It is there to be filled in at once. */
  startsOpen?: boolean;
  /** They are done with it. Without this the keyboard stays with the value. */
  left?: () => void;
  /** It is one more value, and stays open until it is saved or they give it up. */
  added?: (text: string) => void;
  className?: string | undefined;
}) {
  const { records, canEdit, zone } = useSource();
  const cell = useCell(records, at);
  const column = records.column(at)!;
  const lines = useShownLines(column.is, column.isAll ? cell.text : "");
  const one = useShown(column.is, cell.text);
  const text = column.isAll ? (lines[0] ?? "") : one;
  const aside = useAside(records, at, zone);
  const { kind, id, column: name } = at;
  const [isEdited, setEdited] = useState(startsOpen);
  const [returns, setReturns] = useState(0);
  /** Whether they added it and wait until it is saved. */
  const isSent = useRef(false);
  useEffect(() => () => void (isSent.current = false), []);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (returns) button.current?.focus({ preventScroll: true });
  }, [returns]);
  const isBarred = useOf(records, id, () => !!records.barred(at));
  // Nobody edits a text of which only the first words are here.
  const isLacking = useLacking(records, at);
  const isOpen = canEdit && !column.made && !isBarred && !isLacking;
  const isLine = look === "line";
  // Somebody deleted it, or they lost the role. What they typed waits for them.
  const isShut = isEdited && !isOpen;
  if (isShut) setEdited(false);
  useEffect(() => {
    if (!isOpen) records.leave({ kind, id, column: name });
  }, [records, isOpen, kind, id, name]);
  function done(back: boolean) {
    isSent.current = false;
    setEdited(false);
    if (left) left();
    else if (back) setReturns((count) => count + 1);
  }
  async function send(text: string) {
    if (isSent.current) return;
    isSent.current = true;
    await records.settled(id);
    if (!isSent.current) return;
    isSent.current = false;
    if (records.cell(at).state) return;
    added?.(text);
    done(true);
  }
  function leave(to: Leaving) {
    if (to === "away") records.leave(at);
    if (!added || to === "away") return done(to !== "away");
    const now = records.cell(at);
    // Escape gives up what was refused, and Enter keeps it here to be changed.
    if (to === "here" && needsYou(now)) records.useSaved(at);
    else if (now.state) return needsYou(now) ? undefined : void send(now.text);
    done(true);
  }
  return (
    <div className="min-w-0">
      {column.is.type === "yes_no" ? (
        <div className="flex min-h-(--row-h) items-center gap-2 px-2 max-sm:min-h-11">
          <Checkbox
            checked={cell.text === "true"}
            aria-label={column.label}
            disabled={!isOpen}
            onCheckedChange={(isYes) => records.set(at, String(isYes))}
            className="data-disabled:cursor-default"
          />
          <Mark cell={cell} />
        </div>
      ) : isEdited ? (
        <div
          // Over the dots at its end, which are for a value that nobody types in.
          className={cn("relative z-10", !isLine && "-mx-1.5")}
          onBlur={(event) => {
            if (!isLeft(event)) return;
            records.leave(at);
            done(false);
          }}
        >
          <Editor {...{ at, label, hint }} place={isLine ? "page" : look} leave={leave} />
        </div>
      ) : (
        <div
          className={cn(
            "relative flex min-w-0 gap-2 rounded-md",
            looks[look],
            isOpen && (isLine ? "hover:bg-(--wash-on)" : "hover:bg-(--wash-hover)"),
            className,
          )}
        >
          {isOpen && (
            <button
              ref={button}
              type="button"
              aria-label={`Change ${label}`}
              // It lies over the value, so the value cannot say this by itself.
              title={hintOf(column.is, text, aside)}
              onClick={() => setEdited(true)}
              className="absolute inset-0 cursor-text rounded-md"
            />
          )}
          {/* A link in there can be pressed, and everything else is the button below it. */}
          <span
            className={cn(
              "relative flex min-w-0 flex-1",
              isOpen && "pointer-events-none [&_a]:pointer-events-auto",
            )}
          >
            {isLacking ? (
              <span role="status" className="text-text-3">
                Loading…
              </span>
            ) : text && column.isAll ? (
              <First is={column.is} all={lines} opens whole={!isLine || isSeveral(column.is)} />
            ) : text ? (
              <Value
                {...{ is: column.is, text, aside, isLine }}
                links
                whole={!isLine}
                isTold={!!column.made}
              />
            ) : !isOpen ? (
              <span className="text-text-3">None</span>
            ) : isLine ? (
              <span className="flex min-w-0 items-center text-text-3">
                <Plus
                  aria-hidden
                  className="-mr-3 size-3 shrink-0 opacity-0 group-hover/line:mr-1.5 group-hover/line:opacity-100"
                />
                <span className="truncate">{empty}</span>
              </span>
            ) : (
              <span className="text-text-3">{empty}</span>
            )}
          </span>
          <Mark cell={cell} />
        </div>
      )}
      {needsYou(cell) && (
        <div className="mt-1 mb-2 rounded-lg border border-hair-2 bg-(--wash) p-(--space-2-5) text-sm font-normal tracking-normal">
          <Notice
            {...{ at, cell, column }}
            done={(typing) => {
              // In the text that they go on with the keyboard is there already.
              if (!isEdited || !typing) done(true);
            }}
          />
        </div>
      )}
    </div>
  );
}

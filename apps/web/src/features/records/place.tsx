import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";
import type { At } from "@/sync/records/edits";
import { useCell } from "@/sync/records/use-records";
import { Editor } from "./editor";
import { isLeft } from "./leaving";
import { Mark } from "./mark";
import { needsYou, Notice } from "./notice";
import { useShown, useSource } from "./source";
import { Value } from "./value";

/** One value on a page. A press changes it where it stands, and its question stands below it. */
export function Place({
  at,
  label,
  empty = "Add",
  startsOpen = false,
  left,
}: {
  at: At;
  /** What it is called for whoever hears it. */
  label: string;
  /** Stands there while it says nothing. */
  empty?: string;
  /** It is there to be filled in at once. */
  startsOpen?: boolean;
  /** They are done with it. Without this the keyboard stays with the value. */
  left?: () => void;
}) {
  const { records, canEdit } = useSource();
  const cell = useCell(records, at);
  const column = records.column(at)!;
  const text = useShown(column.is, cell.text);
  const { kind, id, column: name } = at;
  const [isEdited, setEdited] = useState(startsOpen);
  const [returns, setReturns] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (returns) button.current?.focus({ preventScroll: true });
  }, [returns]);
  const isOpen = canEdit && !column.made;
  // Somebody deleted it, or they lost the role. What they typed waits for them.
  const isShut = isEdited && !isOpen;
  if (isShut) setEdited(false);
  useEffect(() => {
    if (!isOpen) records.leave({ kind, id, column: name });
  }, [records, isOpen, kind, id, name]);
  function done(back: boolean) {
    setEdited(false);
    if (left) left();
    else if (back) setReturns((count) => count + 1);
  }
  return (
    <div className="min-w-0">
      {isEdited ? (
        <div
          onBlur={(event) => {
            if (!isLeft(event)) return;
            records.leave(at);
            done(false);
          }}
        >
          <Editor
            {...{ at, label }}
            place="page"
            leave={(to) => {
              if (to === "away") records.leave(at);
              done(to !== "away");
            }}
          />
        </div>
      ) : (
        <div
          className={cn(
            "relative flex min-h-(--row-h) min-w-0 items-center gap-2 rounded-md px-2 py-1 max-sm:min-h-11",
            isOpen && "hover:bg-(--wash-hover)",
          )}
        >
          {isOpen && (
            <button
              ref={button}
              type="button"
              aria-label={`Change ${label}`}
              onClick={() => setEdited(true)}
              className="absolute inset-0 cursor-text rounded-md"
            />
          )}
          {/* A link in there can be pressed, and everything else is the button below it. */}
          <span className="pointer-events-none relative flex min-w-0 flex-1 [&_a]:pointer-events-auto">
            {text ? (
              <Value is={column.is} text={text} links whole />
            ) : (
              <span className="text-text-3">{isOpen ? empty : "None"}</span>
            )}
          </span>
          <Mark cell={cell} />
        </div>
      )}
      {needsYou(cell) && (
        <div className="mt-1 mb-2 rounded-lg border border-hair-2 bg-(--wash) p-(--space-2-5)">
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

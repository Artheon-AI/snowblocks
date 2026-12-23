import { Fragment } from "react";

import { modifier } from "@/lib/keys";
import { cn } from "@/lib/utils";

/** What a screen reader says for a key that shows a sign. */
const spoken: Record<string, string> = {
  "⌘": "Command",
  "↑": "Up arrow",
  "↓": "Down arrow",
  "←": "Left arrow",
  "→": "Right arrow",
  "↵": "Enter",
  "[": "Left bracket",
  "]": "Right bracket",
  ",": "Comma",
};

/** Keys as they look on a keyboard. "mod" is the one that shortcuts use on this computer. */
export function Keys({
  keys,
  between,
  className,
}: {
  keys: string[];
  /** A word between them, when they are not pressed together. */
  between?: "then" | "or";
  className?: string;
}) {
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 text-xs text-text-2", className)}>
      {keys.map((name, i) => {
        const key = name === "mod" ? modifier() : name;
        return (
          <Fragment key={name}>
            {i > 0 && (between ? <span>{between}</span> : " ")}
            <kbd className="grid h-5 min-w-5 place-items-center rounded-md border border-b-2 border-hair-2 bg-card px-1 font-sans leading-none">
              {spoken[key] ? (
                <>
                  <span aria-hidden>{key}</span>
                  <span className="sr-only">{spoken[key]}</span>
                </>
              ) : (
                key
              )}
            </kbd>
          </Fragment>
        );
      })}
    </span>
  );
}

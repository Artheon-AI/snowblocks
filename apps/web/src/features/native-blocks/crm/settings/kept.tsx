import { Input } from "@base-ui/react/input";
import { useId, useRef, useState, type ReactNode } from "react";

import { field } from "@/components/form-window";
import { Button } from "@/components/ui/button";
import { isUndoKey } from "@/lib/keys";
import { cn } from "@/lib/utils";

/** What somebody typed that is not saved, and what they can do about it. */
type Wrong = {
  /** It can say what is there by now. */
  why: (now: string) => ReactNode;
  /** Somebody else was first, so they choose. */
  isConflict: boolean;
};
export type Refused = Wrong | undefined;

/**
 * A text that is saved when somebody leaves the field, so that one change is one undo. What they
 * type stays when somebody else changes it meanwhile, and when it is refused. Why that is stands
 * below everything else in its line, so the line has to wrap.
 */
export function Kept({
  value,
  keep,
  undo,
  typed = (text) => text,
  unit,
  mode = "text",
  show = (saved) => saved,
  className,
  inputClass,
  ...input
}: {
  /** What is saved. */
  value: string;
  /** Save it. Says why that did not work. `saw` is what was there when they began. */
  keep: (text: string, saw: string) => Promise<Refused>;
  /** Takes back what they did last, while nothing is typed here. */
  undo: () => void;
  /** What can be typed at all. */
  typed?: (text: string) => string;
  /** Stands at the end of the field. */
  unit?: string;
  /** The keys on a phone. A whole number can be emptied, and anything else comes back then. */
  mode?: "text" | "numeric" | "decimal";
  /** How it stands there, if that is not what is saved. */
  show?: (saved: string) => string;
  className?: string | undefined;
  inputClass?: string | undefined;
  "aria-label": string;
  disabled?: boolean;
  placeholder?: string;
  maxLength?: number;
  "data-line"?: string | undefined;
}) {
  const [draft, setDraft] = useState<{ text: string; saw: string }>();
  const [wrong, setWrong] = useState<Refused>();
  const box = useRef<HTMLInputElement>(null);
  const id = useId();
  const forget = () => {
    setDraft(undefined);
    setWrong(undefined);
  };

  async function save(saw: string) {
    if (!draft) return;
    const text = draft.text.trim();
    // An emptied name comes back.
    if (text === show(value) || (!text && mode !== "numeric")) return forget();
    setWrong(undefined);
    const saving = keep(text, saw);
    setDraft(undefined);
    const refused = await saving;
    if (!refused) return;
    // They can have typed something else since.
    setDraft((now) => now ?? { text, saw });
    setWrong(refused);
  }
  const chooses = wrong?.isConflict;
  const back = (what: () => void) => () => {
    what();
    box.current?.focus();
  };
  return (
    <>
      <span className={cn("relative flex", className)}>
        <Input
          ref={box}
          {...input}
          value={draft?.text ?? show(value)}
          autoComplete="off"
          inputMode={mode}
          aria-invalid={!!wrong}
          {...(wrong && { "aria-describedby": id })}
          onValueChange={(text) => {
            setWrong(undefined);
            setDraft((now) => ({ text: typed(text), saw: now?.saw ?? value }));
          }}
          onFocus={(event) => mode !== "text" && event.currentTarget.select()}
          onBlur={() => !wrong && void save(draft?.saw ?? value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter") {
              event.preventDefault();
              void save(draft?.saw ?? value);
            } else if (event.key === "Escape" && draft) {
              event.preventDefault();
              event.stopPropagation();
              forget();
            } else if (!draft && isUndoKey(event.nativeEvent)) {
              // Nothing is typed that the browser could take back.
              event.preventDefault();
              if (!event.repeat) undo();
            }
          }}
          className={cn(
            field,
            "w-full text-base outline-none disabled:opacity-50 md:text-sm",
            inputClass,
          )}
        />
        {unit && (
          <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-text-3">
            {unit}
          </span>
        )}
      </span>
      {wrong && (
        <div className="order-2 flex w-full flex-wrap items-center gap-x-2 gap-y-1 pb-1">
          <p
            id={id}
            role="alert"
            className="min-w-0 flex-1 basis-48 text-pretty wrap-anywhere text-destructive"
          >
            {wrong.why(value)}
          </p>
          <Button variant="outline" size="sm" className="max-sm:h-11" onClick={back(forget)}>
            {chooses ? "Use saved" : "Discard"}
          </Button>
          {chooses && (
            <Button
              variant="outline"
              size="sm"
              className="max-sm:h-11"
              onClick={back(() => void save(value))}
            >
              Keep mine
            </Button>
          )}
        </div>
      )}
    </>
  );
}

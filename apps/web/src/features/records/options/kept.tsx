import { Input } from "@base-ui/react/input";
import {
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type ClipboardEventHandler,
  type ReactNode,
} from "react";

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
  check,
  typed = (text) => text,
  unit,
  mode = "text",
  show = (saved) => saved,
  isNew = false,
  isGone = false,
  note,
  typing,
  next,
  back,
  discarded,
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
  /** Why this cannot be saved, if that is known before. */
  check?: (text: string) => string | undefined;
  /** What can be typed at all. */
  typed?: (text: string) => string;
  /** Stands at the end of the field. */
  unit?: string;
  /** The keys on a phone. A whole number can be emptied, and anything else comes back then. */
  mode?: "text" | "numeric" | "decimal";
  /** How it stands there, if that is not what is saved. */
  show?: (saved: string) => string;
  /** Nothing of it is saved yet, so `value` is only what somebody wrote. */
  isNew?: boolean;
  /** Somebody else removed what it is about. Then it is saved only once this person wants that. */
  isGone?: boolean;
  /** Why it is not saved, where that is known from elsewhere. */
  note?: Refused;
  /** They began to type, or what they typed is saved or gone. */
  typing?: (isTyping: boolean) => void;
  /** Enter goes on from here, after something that can be saved. */
  next?: () => void;
  /** Backspace in an empty field. */
  back?: () => void;
  /** They do not want what they typed. */
  discarded?: () => void;
  className?: string | undefined;
  inputClass?: string | undefined;
  "aria-label": string;
  disabled?: boolean;
  placeholder?: string;
  maxLength?: number;
  onPaste?: ClipboardEventHandler<HTMLInputElement>;
  "data-line"?: string | undefined;
}) {
  const [draft, setDraft] = useState<{ text: string; saw: string }>();
  const [refused, setWrong] = useState<Refused>();
  const box = useRef<HTMLInputElement>(null);
  const id = useId();
  const isTyping = !!draft;
  const onTyping = useEffectEvent((now: boolean) => typing?.(now));
  useEffect(() => onTyping(isTyping), [isTyping]);
  const wrong: Refused =
    refused ??
    (isGone
      ? { why: () => "Somebody removed it meanwhile.", isConflict: false }
      : isTyping
        ? undefined
        : note);
  const forget = () => {
    setDraft(undefined);
    setWrong(undefined);
  };

  /** Gives whether that is what is to be saved. */
  function save(saw: string): boolean {
    if (!draft && !isNew) return true;
    const text = (draft?.text ?? value).trim();
    // An emptied name comes back.
    if ((!isNew && text === show(value)) || (!text && mode !== "numeric")) {
      forget();
      return !!text;
    }
    const why = check?.(text);
    if (why) {
      setWrong({ why: () => why, isConflict: false });
      return false;
    }
    setWrong(undefined);
    const saving = keep(text, saw);
    setDraft(undefined);
    void saving.then((answer) => {
      if (!answer) return;
      // They can have typed something else since.
      setDraft((now) => now ?? { text, saw });
      setWrong(answer);
    });
    return true;
  }
  const chooses = wrong?.isConflict;
  const again = (what: () => void) => () => {
    what();
    box.current?.focus();
  };
  const leave = () => {
    forget();
    discarded?.();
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
          onBlur={() => !wrong && save(draft?.saw ?? value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            const text = draft?.text ?? show(value);
            if (event.key === "Enter") {
              event.preventDefault();
              if (isGone) return;
              if (save(draft?.saw ?? value) && text.trim()) next?.();
            } else if (event.key === "Backspace" && !text && back && !event.repeat) {
              event.preventDefault();
              back();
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
          <Button variant="outline" size="sm" className="max-sm:h-11" onClick={again(leave)}>
            {chooses ? "Use saved" : "Discard"}
          </Button>
          {(chooses || isGone) && (
            <Button
              variant="outline"
              size="sm"
              className="max-sm:h-11"
              onClick={again(() => save(value))}
            >
              {isGone ? "Add it again" : "Keep mine"}
            </Button>
          )}
        </div>
      )}
    </>
  );
}

// PROTOTYPE ONLY. The next step of a deal in one line. While somebody types "call Ruben tomorrow",
// the day that was understood stands under it.
import { CalendarDays, CornerDownLeft } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { fullDate } from "./dates";
import { readLine } from "./when";

/** The day a line names, in full, so that "Friday" cannot be the wrong one. */
export function Understood({ line, className }: { line: string; className?: string }) {
  const { due } = readLine(line);
  return (
    <span
      role="status"
      className={cn(
        "flex min-w-0 items-center gap-1.5 text-xs",
        due ? "text-foreground" : "text-text-3",
        className,
      )}
    >
      <CalendarDays className="size-3.5 shrink-0 text-icon" aria-hidden />
      <span className="truncate">{due ? fullDate(due).replace(/ \d{4}$/, "") : "No date"}</span>
    </span>
  );
}

export function StepInput({
  start = "",
  label = "Next step",
  placeholder = "Send proposal, Friday",
  onSave,
  onClose,
  className,
}: {
  start?: string;
  label?: string;
  placeholder?: string;
  onSave: (line: string) => void;
  onClose: () => void;
  className?: string;
}) {
  const [text, setText] = useState(start);
  const input = useRef<HTMLInputElement>(null);
  const over = useRef(false);
  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true });
    input.current?.select();
  }, []);
  const leave = (save: boolean) => {
    if (over.current) return;
    over.current = true;
    if (save && text.trim() && text.trim() !== start) onSave(text);
    onClose();
  };
  return (
    <div
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      className={cn(
        "flex cursor-text flex-col rounded-md bg-popover px-2 py-1 outline-2 -outline-offset-1 outline-ring outline-solid",
        className,
      )}
    >
      <input
        ref={input}
        value={text}
        aria-label={label}
        placeholder={placeholder}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => leave(true)}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Enter") leave(true);
          if (event.key === "Escape") leave(false);
        }}
        className="h-(--ctl-xs) w-full min-w-0 bg-transparent outline-none placeholder:text-faint"
      />
      <span className="flex h-5 items-center justify-between gap-2">
        <Understood line={text} />
        {text.trim() && <CornerDownLeft className="size-3 shrink-0 text-icon" aria-hidden />}
      </span>
    </div>
  );
}

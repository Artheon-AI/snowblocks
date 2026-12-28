import { Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { Button } from "@/components/ui/button";

/** So long nobody types before the list is asked for. */
export const PAUSE = 100;

/** What they typed, once they pause. Nothing at all does not wait. */
export function usePaused(text: string) {
  const [late, setLate] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setLate(text), text ? PAUSE : 0);
    return () => clearTimeout(timer);
  }, [text]);
  return text && late;
}

/** The search in a table. It opens to a field, and stays one while something is in it. */
export function SearchField({
  label,
  text,
  search,
  goOn,
  opened,
}: {
  label: string;
  text: string;
  search: (text: string) => void;
  /** To the first row that was found. */
  goOn: () => void;
  /** Each time it is another object, somebody wants to type here. */
  opened: object | undefined;
}) {
  const [isOpen, setOpen] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [known, setKnown] = useState(opened);
  if (known !== opened) {
    setKnown(opened);
    setOpen(true);
  }
  useEffect(() => {
    if (opened) field.current?.select();
  }, [opened]);
  function close() {
    setOpen(false);
    // The field is gone only after this.
    setTimeout(() => button.current?.focus());
  }
  if (!isOpen && !text)
    return (
      <Button
        ref={button}
        variant="ghost"
        size="sm"
        className="max-sm:size-11 max-sm:px-0"
        aria-label={label}
        aria-keyshortcuts="Meta+F Control+F"
        onClick={() => {
          // A phone shows its keyboard only for a field that gets it during the tap.
          flushSync(() => setOpen(true));
          field.current?.focus();
        }}
      >
        <Search aria-hidden /> <span className="max-sm:hidden">{label}</span>
      </Button>
    );
  return (
    <div className="relative w-56 max-sm:mr-1 max-sm:min-w-0 max-sm:flex-1">
      <Search
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-2.5 my-auto size-3.5 text-icon"
      />
      <input
        ref={field}
        type="text"
        role="searchbox"
        enterKeyHint="search"
        maxLength={200}
        aria-label={label}
        placeholder={label}
        value={text}
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => search(event.target.value)}
        // It can be there because of its text alone, and stays when that is cleared.
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter" || event.key === "ArrowDown") goOn();
          else if (event.key !== "Escape") return;
          else if (text) search("");
          else close();
          event.preventDefault();
        }}
        className="surface-field h-(--ctl-sm) w-full rounded-lg pr-8 pl-8 text-xs outline-offset-1 focus-visible:outline-2 max-sm:h-11"
      />
      {text && (
        <button
          type="button"
          aria-label="Clear the search"
          title="Clear the search"
          // The keyboard stays in the field.
          data-no-focus
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            search("");
            field.current?.focus();
          }}
          className="absolute inset-y-0 right-0 grid w-8 cursor-pointer place-items-center rounded-lg text-icon hover:text-foreground max-sm:w-11"
        >
          <X aria-hidden className="size-3.5" />
        </button>
      )}
    </div>
  );
}

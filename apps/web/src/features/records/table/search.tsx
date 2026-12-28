import { ChevronDown, ChevronUp, ListFilter, RotateCw, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { Button } from "@/components/ui/button";
import type { Finds } from "./use-finds";

/** So long nobody types before the list is asked for. */
export const PAUSE = 100;

/** What they typed or chose, once they pause. Something empty does not wait. */
export function usePaused<T extends string | unknown[]>(now: T): T {
  const [late, setLate] = useState(now);
  useEffect(() => {
    const timer = setTimeout(() => setLate(now), now.length ? PAUSE : 0);
    return () => clearTimeout(timer);
  }, [now]);
  return now.length ? late : now;
}

/** "2 of 14", or only how many there are for whoever stands at none of them. */
function said({ at, count }: Finds) {
  if (count === undefined) return "";
  if (!count) return "Nothing";
  const all = count.toLocaleString("en");
  return at === undefined ? `${all} found` : `${(at + 1).toLocaleString("en")} of ${all}`;
}

/**
 * The search in a table. Closed it is an icon. It goes from one cell that says it to the next, or
 * shows only the rows that have one.
 */
export function SearchField({
  label,
  text,
  search,
  only,
  setOnly,
  finds,
  close,
  toTable,
  opened,
}: {
  label: string;
  text: string;
  search: (text: string) => void;
  only: boolean;
  /** Missing where the search always leaves out the other rows, as on a phone. */
  setOnly: ((only: boolean) => void) | undefined;
  /** Missing while it leaves out the other rows. */
  finds: Finds | undefined;
  /** Nobody looks for anything any more. */
  close: () => void;
  /** The keyboard goes on in the table. */
  toTable: () => void;
  /** Each time it is another object, somebody wants to type here. */
  opened: object | undefined;
}) {
  const [isOpen, setOpen] = useState(!!text);
  const field = useRef<HTMLInputElement>(null);
  const [known, setKnown] = useState(opened);
  if (known !== opened) {
    setKnown(opened);
    setOpen(true);
  }
  useEffect(() => {
    if (!opened) return;
    field.current?.focus();
    field.current?.select();
  }, [opened]);
  function leave() {
    setOpen(false);
    close();
  }
  if (!isOpen && !text)
    return (
      <Button
        variant="tool"
        size="icon-sm"
        aria-label={label}
        aria-keyshortcuts="Meta+F Control+F"
        title={`${label}  ⌘F`}
        onClick={() => {
          // A phone shows its keyboard only for a field that gets it during the tap.
          flushSync(() => setOpen(true));
          field.current?.focus();
        }}
      >
        <Search aria-hidden />
      </Button>
    );
  const isAlone = !finds?.count || (finds.count === 1 && finds.at !== undefined);
  return (
    <div
      role="search"
      className="surface-field flex h-(--ctl-sm) w-72 min-w-0 items-center gap-0.5 rounded-lg pr-0.5 pl-2 max-sm:h-11 max-sm:flex-1"
    >
      <Search aria-hidden className="mr-1 size-3.5 shrink-0 text-icon" />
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
        onBlur={() => !text && setOpen(false)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") leave();
          else if (event.key === "Enter" && finds) finds.step(event.shiftKey ? -1 : 1);
          else if (event.key === "Enter" || event.key === "ArrowDown") toTable();
          else return;
          event.preventDefault();
          event.stopPropagation();
        }}
        className="min-w-0 flex-1 bg-transparent outline-none max-sm:text-base"
      />
      {text && finds && (
        <>
          <span role="status" className="shrink-0 px-1 text-xs text-text-2 tabular-nums">
            {finds.failed ? "Could not search" : said(finds)}
          </span>
          {finds.failed && (
            <Button
              variant="tool"
              size="icon-xs"
              aria-label="Retry"
              title="Retry"
              onClick={finds.retry}
            >
              <RotateCw aria-hidden />
            </Button>
          )}
          <Button
            variant="tool"
            size="icon-xs"
            aria-label="Previous"
            title="Previous  ⇧↵"
            disabled={isAlone}
            focusableWhenDisabled
            onClick={() => finds.step(-1)}
          >
            <ChevronUp aria-hidden />
          </Button>
          <Button
            variant="tool"
            size="icon-xs"
            aria-label="Next"
            title="Next  ↵"
            disabled={isAlone}
            focusableWhenDisabled
            onClick={() => finds.step(1)}
          >
            <ChevronDown aria-hidden />
          </Button>
        </>
      )}
      {text && setOnly && (
        <Button
          variant="tool"
          size="icon-xs"
          aria-label="Show only these rows"
          title="Show only these rows"
          aria-pressed={only}
          className="aria-pressed:bg-(--wash-press) aria-pressed:[&_svg]:text-foreground"
          onClick={() => setOnly(!only)}
        >
          <ListFilter aria-hidden />
        </Button>
      )}
      {text && (
        <Button
          variant="tool"
          size="icon-xs"
          aria-label="Close the search"
          title="Close the search  Esc"
          onClick={leave}
        >
          <X aria-hidden />
        </Button>
      )}
    </div>
  );
}

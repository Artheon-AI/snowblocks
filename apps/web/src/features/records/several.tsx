import { Menu } from "@base-ui/react/menu";
import { Copy, MoreHorizontal, Plus, Star, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

import { MenuItem, menuSurface } from "@/components/menu";
import { cn } from "@/lib/utils";
import { cellOf, textsOf } from "@/sync/records/columns";
import type { At } from "@/sync/records/edits";
import type { RecordsOfPage } from "@/sync/records/records";
import type { FieldPart, FieldType } from "@/sync/records/types";
import { useCell, useOpen, useSeen } from "@/sync/records/use-records";
import { betweenOf, oneOf, small } from "./changes";
import { partOfEditor } from "./leaving";
import { useCopied, useSay } from "./messages";
import { needsYou } from "./notice";
import { Place } from "./place";
import { isTrashed, useSource, wordsOf } from "./source";

/** The cells of the values beside the first one, with those that somebody is not done with. */
export function othersOf(records: RecordsOfPage, at: At): string[] {
  const { of, main, read, is } = records.column(at)!;
  const seen = records.seen(at.id);
  if (!of || !seen) return [];
  const open = records
    .open(at.id)
    .map(({ column }) => column)
    .filter((column) => [`${of}=`, `${of}+`, `${main}!`].some((begin) => column.startsWith(begin)));
  const cell = (column: string) => records.cell({ ...at, column });
  const first = read(seen);
  const there = textsOf(seen, of)
    .filter((text) => text !== first && !isTrashed(records, is, text))
    .map((text) => {
      // While it is on its way, it is still the cell in which it was typed.
      const sent = open.find((column) => {
        const { state, text: now } = cell(column);
        return now === text && state !== "typing" && state !== "refused" && state !== "conflict";
      });
      return sent ?? cellOf.value(of, text);
    });
  const others = open.filter((column) => {
    const { state } = cell(column);
    // A new main one stands first, whether it is saved or not.
    const isFirst = cell(column).text === first && state !== "typing";
    return !there.includes(column) && !isFirst && (state === "typing" || needsYou(cell(column)));
  });
  return [...there, ...others];
}

/** What an example of a value looks like. */
const hints: Partial<Record<FieldType["type"], string>> = {
  ...{ email: "name@company.example", phone: "+44 20 7946 0000", domain: "company.example" },
};

/** Everything that a field has beside its first value, and a way to add one more. */
export function Others({
  at,
  isAdding = false,
  setAdding,
}: {
  at: At;
  /** One more is there to be filled in, from a menu beside the first one. */
  isAdding?: boolean;
  setAdding?: (isAdding: boolean) => void;
}) {
  const source = useSource();
  const { records, canEdit } = source;
  const say = useSay();
  const { of, is } = records.column(at)!;
  const seen = useSeen(records, at.id);
  useOpen(records, at.id);
  const others = othersOf(records, at);
  const [added, setAdded] = useState<string>();
  if (isAdding && !added && of) setAdded(cellOf.added(of));
  const own = useRef<HTMLDivElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  /** The first value of the same line, which is still there once the last other one is gone. */
  const first = useRef<HTMLElement>(null);
  const isShown = !!of && !!seen;
  useLayoutEffect(() => {
    const line = own.current?.closest("dl > div");
    first.current = line?.querySelector<HTMLElement>("dd button") ?? null;
  }, [isShown]);
  if (!of || !seen) return null;
  const what = oneOf(is);
  const field = records.fields(at.kind)!.find(({ field }) => field === of)!;
  const all = textsOf(seen, of);
  const back = () => (add.current ?? own.current ?? first.current)?.focus({ preventScroll: true });
  /** The line that had the keyboard went. Once it is saved, another line has its text. */
  const lost = (text: string) =>
    setTimeout(() => {
      const lines = [...(own.current?.children ?? [])] as HTMLElement[];
      const button = lines.find((line) => line.dataset["text"] === text)?.querySelector("button");
      if (button) button.focus({ preventScroll: true });
      else back();
    });
  return (
    <div ref={own} tabIndex={-1} className="flex min-w-0 flex-col outline-none">
      {others
        .filter((column) => column !== added)
        .map((column) => (
          <One key={column} at={{ ...at, column }} {...{ what, back, lost }} />
        ))}
      {added && (
        <Place
          key={added}
          at={{ ...at, column: added }}
          label={`Another ${what}`}
          {...(hints[is.type] && { hint: hints[is.type]! })}
          startsOpen
          added={(text) => say(`${wordsOf(source, is, text)} is added`, { isChange: true })}
          left={() => {
            setAdded(undefined);
            setAdding?.(false);
            setTimeout(back);
          }}
        />
      )}
      {canEdit && !added && all.length > 0 && all.length < field.most! && (
        <button
          ref={add}
          type="button"
          aria-label={`Add another ${what}`}
          onClick={() => setAdded(cellOf.added(of))}
          className="flex min-h-(--row-h) items-center gap-1.5 self-start rounded-md px-2 text-text-3 hover:text-foreground max-sm:min-h-11"
        >
          <Plus aria-hidden className="size-3" />
          Add another
        </button>
      )}
    </div>
  );
}

/** What a link says, below the record that it leads to. */
function PartOf({ at, part, words }: { at: At; part: FieldPart; words: string }) {
  const { records, canEdit } = useSource();
  const { text } = useCell(records, at);
  if (!canEdit && !text) return null;
  return (
    <Place
      at={at}
      label={`${small(part.name)} ${betweenOf(part)} ${words}`}
      empty={part.add}
      className="-mt-1 min-h-6 text-text-2"
    />
  );
}

/** One value beside the first one, with what can be done to it. */
function One({
  at,
  what,
  back,
  lost,
}: {
  at: At;
  what: string;
  back: () => void;
  /** It goes away with the keyboard in it. */
  lost: (text: string) => void;
}) {
  const source = useSource();
  const { records, canEdit } = source;
  const { is, main, of } = records.column(at)!;
  const cell = useCell(records, at);
  const words = wordsOf(source, is, cell.text) || "this";
  const parts = records.fields(at.kind)!.find(({ field }) => field === of)?.parts ?? [];
  const [say, copied] = [useSay(), useCopied()];
  const isSettled = !cell.state;
  const line = useRef<HTMLDivElement>(null);
  const latest = useRef(() => {});
  useLayoutEffect(() => {
    latest.current = () => lost(cell.text);
  });
  useLayoutEffect(() => {
    const here = line.current!;
    return () => {
      if (here.contains(document.activeElement)) latest.current();
    };
  }, []);
  return (
    <div ref={line} data-text={cell.text} className="group/one relative min-w-0 pr-7">
      <Place at={at} label={words} />
      {isSettled &&
        parts.map((part) => (
          <PartOf
            key={part.field}
            at={{ ...at, column: cellOf.part(part.field, cell.text) }}
            {...{ part, words }}
          />
        ))}
      <Menu.Root>
        <Menu.Trigger
          aria-label={`More about ${words}`}
          title="More"
          className="absolute top-[calc(var(--row-h)/2)] right-0.5 grid size-(--ctl-xs) -translate-y-1/2 place-items-center rounded-md bg-panel text-icon opacity-0 group-hover/one:opacity-100 hover:text-foreground focus-visible:opacity-100 aria-expanded:opacity-100 max-sm:top-5.5 max-sm:size-9 pointer-coarse:opacity-70"
        >
          <MoreHorizontal aria-hidden className="size-3.5" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner align="end" sideOffset={4} collisionPadding={8} className="z-50">
            <Menu.Popup {...partOfEditor} className={cn(menuSurface, "w-52 outline-none")}>
              {canEdit && main && isSettled && (
                <MenuItem
                  onClick={() => {
                    records.set({ ...at, column: cellOf.chosen(main) }, cell.text);
                    say(`${words} is the main ${what}`, { isChange: true });
                    setTimeout(back);
                  }}
                >
                  <Star aria-hidden /> Make it the main one
                </MenuItem>
              )}
              <MenuItem onClick={() => copied(words, `${words} is copied`)}>
                <Copy aria-hidden /> Copy
              </MenuItem>
              {canEdit && (
                <MenuItem
                  onClick={() => {
                    if (isSettled) {
                      records.set(at, "");
                      say(`${words} is removed`, { isChange: true });
                    } else records.useSaved(at);
                    setTimeout(back);
                  }}
                >
                  <X aria-hidden /> Remove
                </MenuItem>
              )}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    </div>
  );
}

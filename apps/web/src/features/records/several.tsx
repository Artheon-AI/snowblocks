import { Menu } from "@base-ui/react/menu";
import { Copy, MoreHorizontal, Plus, Star, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

import { useCopy } from "@/components/copy";
import { MenuItem, menuSurface } from "@/components/menu";
import { cellOf, textsOf } from "@/sync/records/columns";
import type { At } from "@/sync/records/edits";
import type { RecordsOfPage } from "@/sync/records/records";
import type { FieldType } from "@/sync/records/types";
import { useCell, useOpen, useSeen } from "@/sync/records/use-records";
import { partOfEditor } from "./leaving";
import { needsYou } from "./notice";
import { Place } from "./place";
import { isTrashed, useSource, wordsOf } from "./source";

/** What one of several is called. */
export const oneOf: Partial<Record<FieldType["type"], string>> = {
  ...{ email: "email address", phone: "phone number", domain: "domain", link: "company" },
};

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

/** Everything that a field has beside its first value, and a way to add one more. */
export function Others({ at }: { at: At }) {
  const { records, canEdit } = useSource();
  const { of, is } = records.column(at)!;
  const seen = useSeen(records, at.id);
  useOpen(records, at.id);
  const others = othersOf(records, at);
  const [added, setAdded] = useState<string>();
  const own = useRef<HTMLDivElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  if (!of || !seen) return null;
  const what = oneOf[is.type] ?? "value";
  const field = records.fields(at.kind)!.find(({ field }) => field === of)!;
  const all = textsOf(seen, of);
  const back = () => (add.current ?? own.current)?.focus({ preventScroll: true });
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
          <One key={column} at={{ ...at, column }} {...{ back, lost }} />
        ))}
      {added && (
        <Place
          key={added}
          at={{ ...at, column: added }}
          label={`Another ${what}`}
          startsOpen
          left={() => {
            setAdded(undefined);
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
          className="flex min-h-(--row-h) items-center gap-1.5 self-start rounded-md px-2 text-text-2 hover:text-foreground max-sm:min-h-11"
        >
          <Plus aria-hidden className="size-3.5" />
          Add another
        </button>
      )}
    </div>
  );
}

/** One value beside the first one, with what can be done to it. */
function One({
  at,
  back,
  lost,
}: {
  at: At;
  back: () => void;
  /** It goes away with the keyboard in it. */
  lost: (text: string) => void;
}) {
  const source = useSource();
  const { records, canEdit } = source;
  const { is, main, of } = records.column(at)!;
  const cell = useCell(records, at);
  const words = wordsOf(source, is, cell.text) || "this";
  const isLink = is.type === "link";
  const title = useCell(
    records,
    isLink ? { ...at, column: cellOf.title(of!, cell.text) } : at,
  ).text;
  const { said, copy } = useCopy(words);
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
    <div ref={line} data-text={cell.text} className="relative min-w-0">
      <Place at={at} label={words} />
      {isLink && isSettled && (canEdit || title) && (
        <div className="text-text-2">
          <Place
            at={{ ...at, column: cellOf.title(of!, cell.text) }}
            label={`job title at ${words}`}
            empty="Add a job title"
          />
        </div>
      )}
      <Menu.Root>
        <Menu.Trigger
          aria-label={`More for ${words}`}
          className="absolute top-[calc(var(--row-h)/2)] -right-9 grid size-(--ctl-sm) -translate-y-1/2 place-items-center rounded-md text-icon hover:bg-(--wash-on) hover:text-foreground max-sm:top-5.5 max-sm:-right-10 max-sm:size-11"
        >
          <MoreHorizontal aria-hidden className="size-4" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner align="end" sideOffset={4} collisionPadding={8} className="z-50">
            <Menu.Popup {...partOfEditor} className={menuSurface}>
              {canEdit && main && isSettled && (
                <MenuItem
                  onClick={() => {
                    records.set({ ...at, column: cellOf.chosen(main) }, cell.text);
                    setTimeout(back);
                  }}
                >
                  <Star aria-hidden /> Make it the main one
                </MenuItem>
              )}
              <MenuItem onClick={copy}>
                <Copy aria-hidden /> Copy
              </MenuItem>
              {canEdit && (
                <MenuItem
                  onClick={() => {
                    if (isSettled) records.set(at, "");
                    else records.useSaved(at);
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
      <span role="status" className="block px-2 text-xs text-text-2 empty:hidden">
        {said}
      </span>
    </div>
  );
}

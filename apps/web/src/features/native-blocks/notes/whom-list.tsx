import {
  use,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { calledAmong, PersonPicture } from "@/components/person";
import { Popover, PopoverContent } from "@/components/ui/popover";
import { noteOf } from "@/features/records/picker";
import { KindLooks, RecordMark, type KindLook } from "@/features/records/record-mark";
import { useSource, type Source } from "@/features/records/source";
import { fold } from "@/lib/fold";
import { cn } from "@/lib/utils";
import type { RecordData } from "@/sync/records/types";
import { useOf } from "@/sync/records/use-records";
import type { Editor } from "./editor";
import type { Naming } from "./naming";
import { createWhom, type Everybody, type Whom, type Who } from "./whom";

/** A search asks for more rows than a list has, so that the next letters often need no answer. */
const SOME = 30;

const everybody = ({ records, members }: Source): Everybody => ({
  team: [...(members?.values() ?? [])]
    .map(({ account_id: id, name }) => ({ mention: "member" as const, id, name }))
    .toSorted((a, b) => a.name.localeCompare(b.name, "en")),
  async find(mention, text) {
    // What stands behind a name is one of these.
    if (!records.fields(mention)) void records.learn(mention);
    const answer = await records.findNamed(mention, text, SOME);
    return answer && { ...answer, found: answer.found.map((one) => ({ mention, ...one })) };
  },
  isErased: ({ mention, id }) => mention !== "member" && records.isMissing(id),
});
/** Whom somebody can mention here. The server is asked only while a list is open. */
export function useWhom(): Whom {
  const source = useSource();
  const [whom] = useState(() => createWhom(everybody(source)));
  useLayoutEffect(() => whom.know(everybody(source)), [whom, source]);
  useEffect(() => () => whom.close(), [whom]);
  return whom;
}

type Looks = Record<string, KindLook>;
/** What tells somebody from whoever has the same name here. Most need no more than where they work. */
function noteBeside(source: Source, looks: Looks, one: Who, rows: Who[]) {
  const { mention, id, name } = one;
  if (mention === "member") return "Your team";
  const { isPerson } = looks[mention] ?? {};
  const same = rows.filter((other) => other.id !== id && fold(other.name) === fold(name));
  const note = noteOf(source, mention, id);
  if (isPerson && note && !same.some((it) => noteOf(source, it.mention, it.id) === note))
    return note;
  if (!same.length) return isPerson ? note : undefined;
  const { main_email, main_domain } = (source.records.get(id) ?? {}) as RecordData & {
    main_email?: string | null;
    main_domain?: string | null;
  };
  const kind = `${mention[0]!.toUpperCase()}${mention.slice(1)}`;
  const isTwin = same.some((other) => other.mention === mention);
  return (isTwin && (main_email ?? main_domain ?? note)) || kind;
}

function Row({
  one,
  rows,
  isMarked,
  id,
  mark,
  take,
}: {
  one: Who;
  rows: Who[];
  isMarked: boolean;
  id: string;
  mark: () => void;
  take: () => void;
}) {
  const source = useSource();
  const { records, members, people } = source;
  const looks = use(KindLooks);
  const member = one.mention === "member" ? members?.get(one.id) : undefined;
  const isErased = useOf(records, one.id, () => !member && records.isMissing(one.id));
  const name = member ? calledAmong(people, member) : one.name || "No name";
  const here = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (isMarked) here.current!.scrollIntoView({ block: "nearest" });
  }, [isMarked]);
  return (
    // The keys are those of the text, which has the keyboard.
    <div
      ref={here}
      id={id}
      role="option"
      tabIndex={-1}
      aria-selected={isMarked}
      // A press takes no cursor out of the text, and on a phone the keyboard stays.
      onMouseDown={(event) => event.preventDefault()}
      onClick={take}
      onMouseMove={() => isMarked || mark()}
      className={cn(
        "flex min-h-(--ctl-sm) shrink-0 cursor-pointer items-center gap-2 rounded-md px-2 text-left select-none max-sm:min-h-11",
        isMarked && "bg-(--wash-on)",
      )}
    >
      {member ? (
        <PersonPicture person={member} className="size-5 text-[0.625rem]" />
      ) : (
        <RecordMark kind={one.mention} name={name} />
      )}
      <span className="truncate">{isErased ? `Removed ${one.mention}` : name}</span>
      {!isErased && (
        <span className="ml-auto max-w-[45%] shrink-0 truncate text-text-3">
          {noteBeside(source, looks, one, rows)}
        </span>
      )}
    </div>
  );
}

/** The list at an "@", for as long as somebody can be meant. The text keeps the keyboard. */
export function WhomList({
  whom,
  at,
  editor,
}: {
  whom: Whom;
  at: (Naming & { isAbove: boolean }) | undefined;
  editor: Editor | null;
}) {
  const { rows, marked, failed } = useSyncExternalStore(whom.watch, whom.get);
  const own = useId();
  const isOpen = !!at && !!editor && rows.length > 0;
  const idOf = ({ mention, id }: Who) => `${own} ${mention} ${id}`.replaceAll(" ", "-");
  const active = isOpen ? idOf(rows[marked]!) : undefined;
  useEffect(() => {
    if (!editor || !active) return;
    const says = { "aria-controls": own, "aria-activedescendant": active };
    const all = { "aria-haspopup": "listbox", "aria-autocomplete": "list", ...says };
    for (const [name, value] of Object.entries(all)) editor.dom.setAttribute(name, value);
    return () => Object.keys(all).forEach((name) => editor.dom.removeAttribute(name));
  }, [editor, active, own]);
  // Another object says that the "@" may be somewhere else now.
  const anchor = useMemo(
    () =>
      at &&
      editor && {
        contextElement: editor.dom,
        getBoundingClientRect: () => editor.placeOf(at.from),
      },
    [at, editor],
  );
  if (!isOpen || !anchor) return null;
  return (
    <Popover open onOpenChange={(open) => open || editor.closeList()}>
      <PopoverContent
        anchor={anchor}
        side={at.isAbove ? "top" : "bottom"}
        initialFocus={false}
        finalFocus={false}
        role="presentation"
        className="w-64 text-sm"
      >
        <div id={own} role="listbox" aria-label="Whom to mention" className="flex flex-col">
          {rows.map((one, index) => (
            <Row
              key={idOf(one)}
              id={idOf(one)}
              {...{ one, rows }}
              isMarked={index === marked}
              mark={() => whom.mark(index)}
              take={() => editor.choose(index)}
            />
          ))}
        </div>
        {failed && (
          <p role="status" className="px-2 py-1.5 text-pretty text-text-3">
            Could not search. Check your connection.
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}

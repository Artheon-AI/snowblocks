import { Calculator, Copy, Eraser, MoreHorizontal, Plus, RotateCcw } from "lucide-react";
import type { ReactNode } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { agoOf, fullDate } from "@/lib/dates";
import { useClock } from "@/lib/today";
import { cellOf, linesOf, textsOf } from "@/sync/records/columns";
import type { At } from "@/sync/records/edits";
import { isSeveral } from "@/sync/records/reading";
import type { Change } from "@/sync/records/types";
import { useCell, useFields, useSeen, useShown, useTimeline } from "@/sync/records/use-records";
import {
  choicesBefore,
  earlierIn,
  inOrderOf,
  namedIn,
  partsOf,
  type Earlier,
  type Part,
} from "./changes";
import { partOfEditor } from "./leaving";
import { useCopied, useSay } from "./messages";
import { emptyIn } from "./picker";
import { personIn, useShown as useShownText, useShownLines, useSource, wordsOf } from "./source";
import { Face, whoIs } from "./who";

type Edited = Extract<Change, { entry: "change" }>;
/** Adding one more, where a record can have several. */
type Another = { name: string; add: () => void };
/** What the server fills in by itself, and what that is. */
const workedOut: Record<string, string> = {
  created_at: "The day it was added",
  added_by: "Whoever added it",
  lost_in: "The stage it stood in before",
  runs_until: "The day it was won and the months it runs for",
};

/**
 * What stands behind one value: who filled it in, what it was before, and what can be done with it.
 * It opens from the dots beside the value, or with a right press on its line.
 */
export function FieldMenu({
  open,
  setOpen,
  ...about
}: {
  at: At;
  label: string;
  another?: Another | undefined;
  /** Where a value comes from that is changed elsewhere. */
  source?: string | undefined;
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={`More about ${about.label.toLowerCase()}`}
        title="History and more"
        className="absolute top-[calc(var(--row-h)/2)] right-0.5 grid size-(--ctl-xs) -translate-y-1/2 place-items-center rounded-md bg-panel text-icon opacity-0 group-hover/line:opacity-100 hover:text-foreground focus-visible:opacity-100 aria-expanded:opacity-100 max-sm:top-5.5 max-sm:size-9 pointer-coarse:opacity-70"
      >
        <MoreHorizontal aria-hidden className="size-3.5" />
      </PopoverTrigger>
      <PopoverContent {...partOfEditor} align="end" className="w-72">
        <Inside {...about} close={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}

const Row = ({
  icon,
  children,
  onClick,
}: {
  icon: ReactNode;
  children: ReactNode;
  onClick: () => void;
}) => (
  <button
    type="button"
    onClick={onClick}
    className="flex h-(--ctl-sm) w-full shrink-0 items-center gap-2 rounded-md px-2 text-left -outline-offset-2 hover:bg-(--wash-hover) max-sm:h-11 [&>svg]:size-3.5 [&>svg]:text-icon"
  >
    {icon}
    {children}
  </button>
);

function Inside({
  at,
  label,
  another,
  source,
  close,
}: {
  at: At;
  label: string;
  another?: Another | undefined;
  source?: string | undefined;
  close: () => void;
}) {
  const from = useSource();
  const { records, canEdit } = from;
  const [say, copied] = [useSay(), useCopied()];
  const column = records.column(at)!;
  const { is, of, needed, made, part, fields: own } = column;
  const cell = useCell(records, at);
  const lines = useShownLines(is, column.isAll ? cell.text : "");
  const shown = useShownText(is, cell.text);
  // A no is an answer here, and not the same as none.
  const one = is.type === "yes_no" ? cell.text : shown;
  const text = column.isAll ? (lines[0] ?? "") : one;
  const seen = useSeen(records, at.id);
  const words = (column.isAll ? lines : [text]).map((one) => wordsOf(from, is, one)).join(", ");
  const isOpen = canEdit && !made && !source;
  const worked = source ?? (made ? (workedOut[at.column] ?? "Filled in by Snowblocks") : undefined);
  /** Something can be in the way, such as that a deal needs a contact. Then the line says so. */
  async function done(cell: string, said: string) {
    close();
    await records.settled(at.id);
    if (!records.cell({ ...at, column: cell }).state) say(said, { isChange: true });
  }
  const set = (cell: string, next: string, said: string) => {
    records.set({ ...at, column: cell }, next);
    void done(cell, said);
  };
  return (
    <>
      <div className="flex items-start gap-2 px-2 py-1.5">
        {worked ? (
          <>
            <Calculator aria-hidden className="mt-0.5 size-4 shrink-0 text-icon" />
            <p className="text-pretty text-text-2">{worked}</p>
          </>
        ) : (
          <Origin {...{ at }} isEmpty={!text} />
        )}
      </div>
      {text && (
        <div className="border-t border-hair pt-1">
          <Row
            icon={<Copy aria-hidden />}
            onClick={() => {
              copied(words, `${label} copied`);
              close();
            }}
          >
            Copy
          </Row>
          {isOpen && another && (
            <Row
              icon={<Plus aria-hidden />}
              onClick={() => {
                close();
                another.add();
              }}
            >
              {another.name}
            </Row>
          )}
          {isOpen && !needed && (
            <Row
              icon={<Eraser aria-hidden />}
              onClick={() => {
                emptyIn(records, at);
                // Another one takes the place of the main one.
                const hasMore =
                  of && !part && !column.isAll && seen && textsOf(seen, of).length > 1;
                void done(at.column, hasMore ? `${words} is removed` : `${label} is empty`);
              }}
            >
              Empty
            </Row>
          )}
        </div>
      )}
      {!worked && (
        <Before
          {...{ at }}
          about={of ? [of] : own}
          restore={
            isOpen
              ? (one) => set(one.comesBack(), one.text, `${label} is back to what it was`)
              : undefined
          }
        />
      )}
    </>
  );
}

/** The changes of one cell, the newest first. A line that only took another one back is not one. */
function useOwnChanges(at: At) {
  const { records } = useSource();
  const { of, main, part, fields: own } = records.column(at)!;
  const about = { kind: at.kind, id: at.id, fields: of ? [of, ...(main ? [main] : [])] : own };
  const { entries, failed } = useTimeline(records, about);
  const { fields } = useFields(records, at.kind);
  /** What a link says is saved with it, and has a line of its own. */
  const isAbout = ({ is, at, says = [] }: Part) =>
    part ? [is, ...says.map((one) => one.is)].some(({ field }) => field === part.field) : !at;
  const edited = (entries ?? []).filter((entry): entry is Edited => entry.entry === "change");
  const known = edited.filter(
    (entry) =>
      !entry.undoes &&
      (!fields ||
        entry.what !== "edited" ||
        partsOf(entry, fields, {}, about.fields).some(isAbout)),
  );
  useShown(records, [...new Set(known.flatMap(namedIn))]);
  /** All of several choices as they were before a change. They are chosen and come back together. */
  const field = fields?.find((one) => one.field === about.fields[0] && isSeveral(one));
  const now = useCell(records, at).text;
  const all = field && choicesBefore(edited, field, now);
  const before = all && new Map(edited.map(({ id }, index) => [id, all[index]!]));
  return { known, fields, isRead: !!entries, failed, ...(field && before && { field, before }) };
}

/** Who filled it in, and when. */
function Origin({ at, isEmpty }: { at: At; isEmpty: boolean }) {
  const source = useSource();
  const { records } = source;
  const { known, isRead, failed, before } = useOwnChanges(at);
  const first = known.find(({ in_force, what }) => in_force && what === "edited");
  if (!isRead)
    return (
      <p role="status" className="text-text-3">
        {failed ? "Could not load its history." : "Loading…"}
      </p>
    );
  const record = records.get(at.id) as
    | { added_by?: string; added_with?: string; created_at?: string }
    | undefined;
  const adder = record?.added_by ? personIn(source, record.added_by)?.person : undefined;
  if (!first && (isEmpty || !record?.created_at))
    return <p className="text-text-2">Never filled in</p>;
  const by = first ?? { person: adder ?? null, agent: record?.added_with ?? null };
  const when = first?.at ?? record!.created_at!;
  const hadOne = before
    ? !!first && !!before.get(first.id)
    : !!first?.fields.some(({ before }) => before != null);
  const how = isEmpty ? "Emptied by" : hadOne ? "Changed by" : "Filled in by";
  return (
    <>
      <Face entry={by} />
      <p className="min-w-0 flex-1 text-pretty wrap-anywhere">
        {how} {whoIs(source.people, by)}
        <time dateTime={when} title={fullDate(when)} className="block text-xs text-text-3">
          <Ago at={when} />
        </time>
      </p>
    </>
  );
}

/** How long ago it was, which goes on while the menu is open. */
function Ago({ at, isInside = false }: { at: string; isInside?: boolean }) {
  const ago = useClock(() => agoOf(at));
  return isInside ? ago.toLowerCase() : ago;
}

/** What it was, once for each value, without what it is now. */
function Before({
  at,
  about,
  restore,
}: {
  at: At;
  about: string[];
  restore: ((one: Earlier) => void) | undefined;
}) {
  const source = useSource();
  const { records } = source;
  const { known, fields, field, before } = useOwnChanges(at);
  const seen = useSeen(records, at.id);
  if (!fields || !seen) return null;
  const { kind } = at;
  const { through, part } = records.column(at)!;
  /** The cell of the part with the record that the link leads to, as the history names it. */
  const cell =
    part &&
    cellOf.part(
      part.field,
      at.column.split("#")[1] || records.cell({ ...at, column: through! }).text,
    );
  /** Whether it can be put there, and is not there now. */
  const isMissing = ({ is, text, shows }: Earlier) => {
    const now = records.column({ kind, column: shows })!.read(seen);
    if ((field ? inOrderOf(field, linesOf(now)) : now) === text) return false;
    if (is.type === "link") return !!records.get(text) && !records.get(text)!.trashed_at;
    if (is.type === "person") return personIn(source, text)?.left === false;
    return !!wordsOf(source, is, text);
  };
  const wasIn = (entry: Edited): Earlier[] => {
    if (!field || !before) return earlierIn(entry, fields, about);
    const shows = at.column;
    return [{ is: field, text: before.get(entry.id) ?? "", shows, comesBack: () => shows }];
  };
  const older = known
    .flatMap((entry) => wasIn(entry).map((one) => ({ ...one, entry })))
    .filter((one) => (cell ? one.shows === cell : !one.isPart) && isMissing(one));
  const once = older.filter(
    ({ text }, index) => older.findIndex((other) => other.text === text) === index,
  );
  if (!once.length) return null;
  return (
    <div className="mt-1 border-t border-hair pt-1">
      <p className="px-2 pt-1 pb-0.5 text-xs text-text-3">Before</p>
      <ul className="max-h-56 overflow-y-auto">
        {once.map((one) => (
          <li
            key={`${one.entry.id} ${one.text}`}
            className="flex items-start gap-2 rounded-md px-2 py-1"
          >
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 wrap-anywhere">
                {wordsOf(source, one.is, one.text)}
              </span>
              <span className="block truncate text-xs text-text-3">
                Until <Ago at={one.entry.at} isInside />, {whoIs(source.people, one.entry)}
              </span>
            </span>
            {restore && (
              <button
                type="button"
                aria-label={`Restore ${wordsOf(source, one.is, one.text)}`}
                onClick={() => restore(one)}
                className="flex h-(--ctl-xs) shrink-0 items-center gap-1 rounded-md px-1.5 text-xs text-text-2 hover:bg-(--wash-on) hover:text-foreground max-sm:h-9"
              >
                <RotateCcw aria-hidden className="size-3" />
                Restore
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

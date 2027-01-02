import { memo, useEffect, useEffectEvent, useRef, type ReactNode, type Ref } from "react";

import { BesideButton } from "@/features/records/beside-button";

import { inWords, small } from "@/features/records/changes";
import { Editor } from "@/features/records/editor";
import { isLeft, type Leaving } from "@/features/records/leaving";
import { Mark } from "@/features/records/mark";
import { needsYou, Notice } from "@/features/records/notice";
import { RecordLink } from "@/features/records/record-link";
import { RecordMark } from "@/features/records/record-mark";
import { hintOf, useAgentName } from "@/features/records/run-line";
import { Others, othersOf } from "@/features/records/several";
import { personIn, useShown, useSource, wordsOf } from "@/features/records/source";
import { Value } from "@/features/records/value";
import { goneFrom, useLinked, useShownAt, wayOf } from "@/features/records/way";
import { useToday } from "@/lib/today";
import { cn } from "@/lib/utils";
import type { At } from "@/sync/records/edits";
import type { RecordsOfPage } from "@/sync/records/records";
import {
  useAside,
  useCell,
  useColumn,
  useMarked,
  useMarks,
  useOf,
} from "@/sync/records/use-records";
import { isCounted } from "./layout";
import { saysSo } from "./look";
import type { OwnCell } from "./own-cell";

/** What can be pressed in a question or a note below a cell. The keyboard gets there with Tab. */
export const inNote = "[data-note] :is(a, button)";

/** How a press opens a record: in a tab of its own, or beside the table and closed again there. */
export type How = { separate?: boolean; isBeside?: boolean };

/** One value of one record. It is drawn again only when it says something else. */
export const TableCell = memo(function TableCell({
  kind,
  id,
  column,
  label,
  place,
  isFirst,
  isSelected,
  isActive,
  isEdited,
  typed,
  look,
  isFound,
  isOpened,
  special,
  press,
  select,
  edit,
  leave,
}: At & {
  label: string;
  /** Its column in the table, from 1. */
  place: number;
  /** It is the name, which stays in sight. */
  isFirst: boolean;
  isSelected: boolean;
  /** It is selected, and the keyboard is in the table. */
  isActive: boolean;
  /** It is open. If it cannot be changed here, it says why. */
  isEdited: boolean;
  /** The letters that opened its list. */
  typed?: string | undefined;
  /** What somebody looks for in the table. The cells that say it have a colour. */
  look: string;
  /** The search stands at this one. */
  isFound: boolean;
  /** It is the name of the record that is open beside the table. */
  isOpened: boolean;
  /** What the block shows here in place of the value. */
  special: OwnCell | undefined;
  /** Opens the record, in a tab of its own with ⌘ or Ctrl, or beside the table. */
  press: (id: string, how: How) => void;
  select: (id: string, column: string) => void;
  edit: () => void;
  leave: (to: Leaving) => void;
}) {
  const at = { kind, id, column };
  const source = useSource();
  const { records, canEdit } = source;
  const linked = useLinked(records, at);
  const borrows = records.borrows(at);
  const isBorrowed = !!borrows && !!linked;
  /** Where the value is that the cell shows, such as at the company of the row. */
  const from = useShownAt(records, at);
  /** Where it is changed. */
  const its = isBorrowed ? at : from;
  const own = useCell(records, records.changedIn(its));
  const cell = useCell(records, from);
  const { is, of, through } = useColumn(records, from)!;
  const { needs } = records.column(at)!;
  const shown = useShown(
    is,
    !isBorrowed && linked === "" && through && !own.state ? "" : cell.text,
  );
  const way = useOf(records, id, () =>
    special ? (special.opens(id) ? "free" : "fixed") : wayOf(records, at, canEdit),
  );
  const isRead = useOf(records, its.id, () =>
    its === at
      ? !!records.get(id) || records.isMissing(id)
      : !!records.get(its.id) && !records.awaits(its),
  );
  const isGone = useOf(records, id, () => !!goneFrom(records, id));
  const aside = useAside(records, its, source.zone);
  const today = useToday(source.zone);
  const isTogether = !!records.column(its)!.all;
  const several = !!of && !through && !isBorrowed;
  const others = useOf(records, its.id, () => (several ? othersOf(records, its).length : 0));
  /** Something beside the first value waits for them, which only the editor shows. */
  const asksBeside = useOf(
    records,
    its.id,
    () =>
      several &&
      othersOf(records, its).some((other) => needsYou(records.cell({ ...its, column: other }))),
  );
  // It closed because somebody deleted the record, or took a role or a company away.
  useEffect(() => {
    if (isEdited && way !== "free") records.leave(records.changedIn(its));
    // The cell is another object each time it is drawn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [records, isEdited, way, its.kind, its.id, its.column]);
  // The row has another company now. What they typed is for the one of before, and nobody goes on
  // typing in a cell that is suddenly about another one.
  const before = useRef(its.id);
  const onOther = useEffectEvent((last: string) => {
    if (!isEdited || !records.column(at)!.via) return;
    if (last !== id) records.finish(last);
    if (way === "free") leave("here");
  });
  useEffect(() => {
    if (before.current !== its.id) onOther(before.current);
    before.current = its.id;
  }, [its.id]);
  const control = useRef<HTMLElement>(null);
  const below = useRef<HTMLDivElement>(null);
  // What somebody types in a special one stays, whatever becomes of the row meanwhile.
  const isOpen = isEdited && (special ? canEdit : way === "free");
  const asks = !isBorrowed && needsYou(own);
  const isTold = asks && isActive;
  const isElsewhere = isEdited && way === "elsewhere";
  const hasOthers = isOpen && several && !isTogether && (others > 0 || !!own.saved);
  const isBelow = isTold || hasOthers || isElsewhere;
  useEffect(() => {
    if (isBelow) below.current?.scrollIntoView({ block: "nearest" });
  }, [isBelow, others]);
  // Whoever has no name is called by their address there.
  const read = column === "name" ? shown || (records.called(id) ?? "") : shown;
  const name = () =>
    is.type === "person"
      ? (personIn(source, shown)?.person.name ?? "")
      : wordsOf(source, is, shown);
  // Nobody finds the words that stand for no name at all.
  const isNamed = column !== "name" || !!shown || !!records.get(id)?.main_email;
  const isHit = !!look && isNamed && saysSo(is, read, name(), look, today);
  /** Whether it was selected before they pressed it, so that this opens it. */
  const isAgain = useRef(false);
  /** The last press was on a control. The second one of a quick two means that as well. */
  const isOnControl = useRef(false);
  return (
    <div
      role={isFirst ? "rowheader" : "gridcell"}
      aria-colindex={place}
      aria-selected={isSelected}
      aria-readonly={way !== "free"}
      id={`cell-${id}-${column}`}
      onPointerDown={({ pointerType, button }) => {
        isAgain.current = isSelected && button === 0;
        // A finger can also be about to scroll.
        if (pointerType !== "touch") select(id, column);
      }}
      onClick={({ target, defaultPrevented, detail }) => {
        const isOwn = (target as Element).closest("a, button, input, textarea, [data-note]");
        if (detail < 2) isOnControl.current = !!isOwn;
        if (defaultPrevented || isOwn || (special && isOnControl.current)) return;
        if (!isAgain.current) select(id, column);
        else if (!isOpen) edit();
      }}
      onDoubleClick={() => {
        // The second press of the two turned a yes or no already.
        if (!isOpen && is.type !== "yes_no" && !(special && isOnControl.current)) edit();
      }}
      onBlur={(event) => {
        if (isOpen && isLeft(event)) leave("away");
      }}
      onKeyDown={(event) => {
        if (event.defaultPrevented) return;
        // The values below are one step further down.
        if (event.key === "ArrowDown" && event.target === control.current && hasOthers) {
          event.preventDefault();
          below.current?.querySelector("button")?.focus();
        } else if (event.key === "Escape") leave("here");
      }}
      className={cn(
        "relative flex min-w-0 cursor-default items-center",
        // It stays in place while the others scroll below it, so it is solid.
        isFirst &&
          "sticky left-(--lead) z-10 border-r border-hair bg-panel font-medium group-hover/row:bg-[linear-gradient(var(--wash-hover),var(--wash-hover))] group-data-on/row:bg-[linear-gradient(var(--wash-on),var(--wash-on))]",
        isHit &&
          "bg-[linear-gradient(color-mix(in_oklab,var(--mk-amber)_22%,transparent),color-mix(in_oklab,var(--mk-amber)_22%,transparent))]!",
        // Once they wrote something else there, it is no place of the search any more. The name also
        // stands for what the search found in a column that nobody sees, such as a contact.
        isFound &&
          (isHit || column === "name") &&
          "rounded-(--r-sm) outline-2 -outline-offset-2 outline-mark-amber outline-solid",
        isSelected &&
          (isOpen
            ? "rounded-(--r-sm) outline-2 -outline-offset-2 outline-ring outline-solid"
            : "rounded-(--r-sm) group-focus/grid:outline-2 group-focus/grid:-outline-offset-2 group-focus/grid:outline-ring group-focus/grid:outline-solid"),
      )}
    >
      {isOpen && special ? (
        <special.Edits {...{ id, label, typed, leave }} />
      ) : isOpen ? (
        <Editor
          {...{ label, typed, leave }}
          at={records.changedIn(its)}
          controlRef={control}
          place="cell"
        />
      ) : !isRead && !own.state ? (
        <span aria-label="Loading…" className="mx-2 h-3 w-3/5 rounded-xs bg-(--wash-on)" />
      ) : (
        <span
          className={cn(
            "flex min-w-0 flex-1 items-center gap-1.5 px-2",
            isFirst && "gap-2 in-[[data-reads]]:pl-(--space-4)",
            isCounted(is) && "justify-end",
            isGone && "opacity-55",
          )}
        >
          {column === "name" ? (
            <Name {...{ kind, id, records, press, isOpened }} name={shown} />
          ) : special ? (
            <special.Shows {...{ id, isActive, edit, leave }} />
          ) : (
            <Value {...{ is, aside }} text={shown} opens="press" />
          )}
          {others > 0 && <span className="shrink-0 font-normal text-text-3">+{others}</span>}
        </span>
      )}
      {(asksBeside || asks || (!isBorrowed && own.state === "slow")) && (
        <Mark cell={asksBeside && !asks ? { ...own, state: "refused" } : own} className="mr-2" />
      )}
      {!isBorrowed && !isOpen && (isFirst ? <RowMark {...{ kind, id }} /> : <CellMark at={its} />)}
      {isBelow && (
        <BelowCell
          ref={below}
          // The list of a choice opens in the same place, and is narrower.
          className={cn(!isTold && !isElsewhere && "[[aria-expanded=true]~&]:invisible")}
        >
          {isTold && (
            <div className="p-3">
              <Notice
                at={records.changedIn(its)}
                cell={own}
                column={records.column(records.changedIn(its))!}
                done={(typing) => (typing && isOpen ? control.current?.focus() : leave("here"))}
              />
            </div>
          )}
          {isElsewhere && (
            <p role="status" className="p-3 text-pretty wrap-anywhere">
              {isBorrowed ? (
                <>
                  This is the {label.toLowerCase()} of{" "}
                  <RecordLink kind={borrows.kind} id={linked} />.
                </>
              ) : (
                `A ${label.toLowerCase()} needs a ${needs}.`
              )}
            </p>
          )}
          {hasOthers && (
            <div className={cn("p-1", isTold && "border-t border-hair")}>
              <Others at={its} />
            </div>
          )}
        </BelowCell>
      )}
    </div>
  );
});

/** A question or a note below a cell, over the rows there. */
export const BelowCell = ({
  ref,
  className,
  children,
}: {
  ref?: Ref<HTMLDivElement>;
  className?: string;
  children: ReactNode;
}) => (
  <div
    ref={ref}
    data-note=""
    className={cn("absolute top-full left-0 z-20 scroll-my-(--th-h) pt-1 pb-3", className)}
  >
    <div className="flex max-h-72 w-80 max-w-[calc(100vw-2rem)] cursor-default flex-col overflow-y-auto rounded-xl border border-hair-2 bg-popover font-normal whitespace-normal shadow-(--sh-toast)">
      {children}
    </div>
  </div>
);

/** On a value that an agent changed, for as long as somebody has a line about it. */
function CellMark({ at }: { at: At }) {
  const source = useSource();
  const marked = useMarked(source.records, at);
  const nameOf = useAgentName();
  if (!marked) return null;
  const who = nameOf(marked);
  return <Corner who={who} title={hintOf(source, at.kind, marked, who)} />;
}
/** The name says it for the whole row, as what changed can be in a column that is hidden. */
function RowMark({ kind, id }: { kind: string; id: string }) {
  const { records } = useSource();
  const all = useMarks(records, id);
  const nameOf = useAgentName();
  const [first] = all.values();
  if (!first) return null;
  const who = nameOf(first);
  const names = (records.fields(kind) ?? []).flatMap(({ field, name }) =>
    all.has(field) ? [small(name)] : [],
  );
  return <Corner who={who} title={`${who} changed ${inWords(names)}`} />;
}
const Corner = ({ who, title }: { who: string; title: string }) => (
  <span
    title={title}
    className="absolute top-0 right-0 size-0 border-t-6 border-l-6 border-t-icon border-l-transparent"
  >
    <span className="sr-only">, changed by {who}</span>
  </span>
);

/** What people call the record, which opens it. Some have only an address. */
function Name({
  kind,
  id,
  name,
  press,
  records,
  isOpened,
}: {
  kind: string;
  id: string;
  name: string;
  press: (id: string, how: How) => void;
  records: RecordsOfPage;
  isOpened: boolean;
}) {
  const called = useOf(records, id, () => records.called(id));
  const gone = useOf(records, id, () => goneFrom(records, id));
  if (gone === "erased") return <span className="font-normal text-text-2">Erased</span>;
  return (
    <>
      <RecordMark {...{ kind }} name={name || called} />
      <button
        type="button"
        // The table has one stop for the keyboard, and keeps it.
        tabIndex={-1}
        data-no-focus
        onClick={(event) => press(id, { separate: event.metaKey || event.ctrlKey })}
        className={cn(
          "min-w-0 cursor-pointer truncate rounded-sm text-left hover:underline hover:decoration-foreground/40 hover:underline-offset-[3px]",
          !name && "font-normal text-text-2",
        )}
      >
        {name || called}
      </button>
      {gone ? (
        <span className="shrink-0 font-normal text-text-2">In the trash</span>
      ) : (
        <BesideButton
          name={name || (called ?? "")}
          isOpen={isOpened}
          press={() => press(id, { isBeside: true })}
          className={cn(
            "ml-auto",
            !isOpened && "opacity-0 group-hover/row:opacity-100 pointer-coarse:opacity-100",
          )}
        />
      )}
    </>
  );
}

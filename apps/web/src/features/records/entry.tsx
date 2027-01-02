import { ChevronRight, Undo2 } from "lucide-react";
import {
  createContext,
  Fragment,
  use,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { buttonVariants } from "@/components/ui/button";
import { clock, fullDate } from "@/lib/dates";
import { dayFor, dayLabel } from "@/lib/days";
import { useClock, useTodayHere } from "@/lib/today";
import { cn } from "@/lib/utils";
import { isOver } from "@/sync/records/act";
import { cellOf, linesOf } from "@/sync/records/columns";
import { fieldsOf, keyOf } from "@/sync/records/entries";
import type { About, Change, Entry as AnyEntry, JobProgress } from "@/sync/records/types";
import { useActs, useFields, useOf, useSeen } from "@/sync/records/use-records";
import { inWords, nameless, numbered, partsOf, whatOf, type Part } from "./changes";
import { SaidOfField } from "./fields/said";
import { useLargeLine } from "./large/words";
import { useRecordLink } from "./record-link";
import { Did, isLong, Listed, Named, Said, Saved, Whole } from "./sentence";
import { useSource } from "./source";
import { Doer, Who, whoIs } from "./who";

/** Whether an entry is one of a few without headings. It says its day, and leaves out the rest. */
export const SaysDay = createContext(false);

export type Edited = Extract<Change, { entry: "change" }>;

/** Everywhere, the changes of an agent in one run are one line, and so are the parts of a large change. */
const runIn = ({ of_run }: Change, about: About) =>
  !about.kind && !about.id && (of_run?.job || (of_run?.changes ?? 0) > 1) ? of_run : undefined;
/** The kind that all of one line is about. None where it is about several, or nobody can tell. */
export function kindAmong(entries: Change[], about: About) {
  const kinds = entries.flatMap((entry) => {
    if (runIn(entry, about)) return [""];
    if (entry.entry === "change") return [entry.kind];
    return entry.entry === "save" && entry.count === entry.records.length
      ? entry.records.map(({ kind }) => kind)
      : [""];
  });
  return kinds.every((kind) => kind === kinds[0]) ? kinds[0] : undefined;
}

/** What it did to records, if it did. */
const wholeOf = (entry: Change) =>
  entry.entry === "change"
    ? entry.what
    : entry.entry === "save"
      ? entry.records[0]?.what
      : undefined;
/** What it did to options of the team. Only some can take that back. */
export const optionsOf = ({ options = [] }: Change) => options;

/** Who took it back, as far as that is known here. */
export const undoneBy = ({ id, in_force }: Change, all: Change[]) =>
  in_force ? undefined : all.find(({ undoes }) => undoes === id);

/** Several changes as one line, such as "made 4 changes: owner, status and 2 more", which opens. */
export function Run({
  entries,
  about,
  all,
  open,
  setOpen,
}: {
  entries: Edited[];
  about: About;
  all: Change[];
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  const { records, people } = useSource();
  // Two people with the same name are two.
  const who = [
    ...new Map(
      entries.map((one) => [JSON.stringify([one.person?.username, one.agent]), whoIs(people, one)]),
    ).values(),
  ];
  const names = [
    ...new Set(
      entries.flatMap((entry) => {
        const fields = records.fields(entry.kind);
        return fields && entry.what === "edited"
          ? partsOf(entry, fields, records.words(entry.kind)).map(({ what }) => what)
          : [];
      }),
    ),
  ];
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <div className="flex min-h-5 items-baseline gap-2">
        <Opener {...{ open, setOpen }}>
          <b className="font-medium text-foreground">
            {who.length > 2 ? `${who[0]!} and others` : who.join(" and ")}
          </b>{" "}
          made {entries.length} changes{names.length > 0 && `: ${inShort(names)}`}
        </Opener>
        <Time at={entries[0]!.at} />
      </div>
      {open && (
        <ul className="flex flex-col gap-(--space-2) py-1">
          {entries.map((entry) => (
            <li key={keyOf(entry)} className="group/item flex gap-2">
              <Doer entry={entry} kind={entry.kind} />
              <Entry {...{ entry, about }} by={undoneBy(entry, all)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
/** "owner, status and 2 more" */
const inShort = (names: string[]) => {
  const said =
    names.length > 3 ? [...names.slice(0, 2), `${String(names.length - 2)} more`] : names;
  return inWords(said);
};
const Opener = ({
  open,
  setOpen,
  children,
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
  children: ReactNode;
}) => (
  <span className="min-w-0 flex-1">
    <button
      type="button"
      aria-expanded={open}
      onClick={() => setOpen(!open)}
      className="flex min-w-0 items-baseline gap-1 rounded-sm text-left text-pretty text-text-2 hover:text-foreground"
    >
      <span className="min-w-0 wrap-anywhere">{children}</span>
      <ChevronRight
        aria-hidden
        className={cn("size-3 shrink-0 self-center text-icon", open && "rotate-90")}
      />
    </button>
  </span>
);
function Time({ at }: { at: string }) {
  const day = dayLabel(dayFor(new Date(at)), useTodayHere());
  const saysDay = use(SaysDay) && day !== "Today";
  // A clock can be a little behind that of the server.
  const now = useClock(() => (Date.now() - Date.parse(at) < 60_000 ? "Just now" : clock(at)));
  return (
    <time dateTime={at} title={fullDate(at)} className="shrink-0 text-xs text-text-3 tabular-nums">
      {saysDay ? day : now}
    </time>
  );
}

/** One entry: who did it, what they did and when, and what can be done about it. */
export function Entry({
  entry,
  about,
  by,
}: {
  entry: Change;
  about: About;
  /** The entry that took this one back. */
  by: Change | undefined;
}) {
  const { records, canEdit, people, block } = useSource();
  const options = optionsOf(entry);
  const fields = fieldsOf(entry);
  // Nobody brings back who was erased, then or since.
  const only = entry.entry === "change" ? entry.record_id : "";
  const isMissing = useOf(records, only, () => !!only && records.isMissing(only));
  const isErased = isMissing || wholeOf(entry) === "erased";
  /** In the list of everything it stands for its whole run. People look at that before they undo it. */
  const run = runIn(entry, about);
  /** The page of a change has the buttons for all of it above. */
  const isOwn = entry.id === about.id;
  const isBrief = use(SaysDay);
  const isShort =
    entry.entry !== "options" &&
    entry.count > (entry.entry === "change" ? 1 : entry.records.length);
  // The page of a record has the trash and the way out of it above.
  const isStill = useIsStill(entry, !!about.kind);
  const canUndo =
    (options.length ? !!block.options?.canChange : canEdit) &&
    isLeft(entry) &&
    !run &&
    !isOwn &&
    entry.in_force &&
    !isErased &&
    !fields.some(({ what }) => what === "erased") &&
    isStill;
  const job = entry.of_run?.job;
  const left = run
    ? job
      ? leftOfLarge(run)
      : leftOfRun(run)
    : leftOf(entry, by && whoIs(people, by));
  const undo = canUndo && <Undo entry={entry} />;
  return (
    <div className={cn("flex min-w-0 flex-1 flex-col gap-1", left.gone && "[&_p_*]:text-text-2")}>
      {run && job ? (
        <Line {...{ entry, undo, ...left }}>
          <Large {...{ entry, job }} />
        </Line>
      ) : run ? (
        <Line {...{ entry, undo, ...left }}>
          {entry.undoes ? "took back" : "made"} {numbered(run.changes, "change")}
        </Line>
      ) : block.options && options.length > 0 && !about.kind && !isOwn ? (
        <Line {...{ entry, undo, ...left }}>
          <Listed
            all={options.map((one) => (
              <Fragment key={one.id}>{block.options!.say(one, entry.count)}</Fragment>
            ))}
          />
        </Line>
      ) : fields.length > 0 && !isOwn ? (
        <Line {...{ entry, undo, ...left }}>
          <Listed
            all={fields.map((one) => (
              <SaidOfField key={one.id} change={one} />
            ))}
          />
        </Line>
      ) : entry.entry === "options" ? null : entry.entry === "save" ? (
        <Line {...{ entry, undo, ...left }}>
          <Saved entry={entry} />
        </Line>
      ) : (
        <Changed {...{ entry, about, undo, ...left }} />
      )}
      <div className="flex flex-wrap gap-x-2 empty:hidden">
        {run && !job && <ShowAll id={entry.run!} what={numbered(run.changes, "change")} />}
        {run && job && <ShowAll id={entry.run!} />}
        {!run && !isOwn && isShort && !isErased && !isBrief && (
          <ShowAll
            id={job ? entry.run! : entry.id}
            what={numbered(job ? job.changed : entry.count, "record")}
          />
        )}
      </div>
    </div>
  );
}
/**
 * Whether something of a change is there as it left it. Without that there is nothing to take back.
 * Elsewhere than at a record nobody may know, and the undo says so.
 */
function useIsStill(entry: Change, isAtRecord: boolean) {
  const { records } = useSource();
  const id = entry.entry === "change" ? entry.record_id : "";
  const seen = useSeen(records, id);
  if (!isAtRecord || entry.entry !== "change") return true;
  const fields = records.fields(entry.kind);
  if (entry.what !== "edited" || !fields || !seen) return false;
  return partsOf(entry, fields, records.words(entry.kind)).some(
    ({ is, column, before, after, isInPart }) => {
      // Nobody can compare the first words with a text. The undo says what became of it.
      if (isInPart) return true;
      const isOne = "most" in is && !!is.most && column === is.field;
      const reads = (column: string) => records.column({ kind: entry.kind, column })?.read(seen);
      if (!isOne) return reads(column) === after;
      // Several choices are one part, and each of them has to be there still, or not.
      return linesOf(after || before).every(
        (one) => reads(cellOf.value(is.field, one)) === (after && one),
      );
    },
  );
}
/** Whether nothing is left of it, and what a sentence about it ends with. */
type Left = { gone: boolean; end: string };
const leftOf = (entry: Change, by: string | undefined): Left => {
  const { in_force, stayed, count, erased = 0 } = entry;
  const isGone = in_force && erased > 0 && !isErasing(entry);
  return {
    gone: (!in_force && !stayed) || (isGone && !isLeft(entry)),
    end: isGone && !isOfTeam(entry) ? erasedSince(erased, count) : takenBack(entry, by),
  };
};
/** Whether it erased somebody. It says so itself, also of a record that they went out of. */
const isErasing = (entry: Change) =>
  entry.entry === "change"
    ? entry.what !== "edited" || entry.fields.length > 0
    : entry.entry === "save" && entry.records.some(({ what }) => what === "erased");
/** Whether it changed what the whole team has, and not only records. */
const isOfTeam = (entry: Change) => optionsOf(entry).length > 0 || fieldsOf(entry).length > 0;
/** Whether an undo of it finds something. A stage comes back also without the deals that had it. */
export const isLeft = (entry: Change) => isOfTeam(entry) || entry.count > (entry.erased ?? 0);
const erasedSince = (erased: number, all: number) =>
  erased < all ? `, ${erased.toLocaleString("en")} erased since` : " Erased since";
const takenBack = ({ in_force, stayed }: Change, by: string | undefined) =>
  (in_force ? "" : ` Undone${by ? ` by ${by}` : ""}`) +
  (stayed === "all"
    ? ", but everything stayed as it was"
    : stayed
      ? ", but some of it stayed as it was"
      : "");
const leftOfRun = ({
  changes,
  in_force,
  stayed,
  erased = 0,
}: NonNullable<Change["of_run"]>): Left => ({
  gone: in_force === erased && !stayed,
  end:
    (!in_force
      ? " Undone"
      : in_force < changes
        ? ` ${(changes - in_force).toLocaleString("en")} of ${changes.toLocaleString("en")} undone`
        : "") +
    (!erased
      ? ""
      : erased === in_force && in_force < changes
        ? ", the rest erased since"
        : erasedSince(erased, in_force)) +
    (stayed ? `, but in ${stayed.toLocaleString("en")} of them something stayed as it was` : ""),
});

/** Its parts are nothing that anybody did, so nobody counts them. */
const leftOfLarge = ({ changes, in_force, stayed }: NonNullable<Change["of_run"]>): Left => ({
  gone: !in_force && !stayed,
  end:
    (!in_force ? " Undone" : in_force < changes ? ", undone in part" : "") +
    (stayed ? ", but some of it stayed as it was" : ""),
});
/** What a large change did, and how far it is while it goes on. */
function Large({ entry, job }: { entry: Change; job: JobProgress }) {
  const { records } = useSource();
  const say = useLargeLine();
  const now = useSyncExternalStore(records.watchJobs, () => records.jobs.latest(job));
  return say(now, {
    isRunning: !now.ended,
    isUndo: !!entry.undoes,
    isBack: wholeOf(entry) === "restored",
  });
}

const below = "-ml-2 self-start text-text-2 max-sm:h-11";
function ShowAll({ id, what }: { id: string; what?: string }) {
  return (
    <a
      {...useRecordLink("changes", id)}
      className={cn(buttonVariants({ variant: "ghost", size: "sm" }), below)}
    >
      {what ? `Show all ${what}` : "Look"}
    </a>
  );
}
function Undo({ entry }: { entry: Change }) {
  const { records } = useSource();
  const kind = entry.entry === "change" ? entry.kind : undefined;
  // A part of a large change goes back with all of it.
  const job = entry.of_run?.job;
  const target = (job && entry.run) ?? entry.id;
  const isUnderWay = useActs(records).some((act) => act.target === target && !isOver(act));
  const { erased = 0 } = entry;
  const count = job ? job.changed : entry.count;
  const all =
    count > 1 ? ` ${erased ? "the other" : "all"} ${(count - erased).toLocaleString("en")}` : "";
  return (
    <button
      type="button"
      aria-disabled={isUnderWay}
      onClick={() => {
        if (!isUnderWay)
          records.undo(
            target,
            job
              ? { did: "large", kind: job.kind, fields: job.fields, records: job.changed }
              : kind
                ? whatOf(entry, records.fields(kind), records.words(kind))
                : whatOf(entry, undefined),
          );
      }}
      className={cn(
        "flex shrink-0 items-center gap-1 rounded-sm text-xs text-text-2 opacity-0 group-hover/item:opacity-100 hover:text-foreground focus-visible:opacity-100 pointer-coarse:opacity-100 max-sm:-my-3 max-sm:min-h-11",
        isUnderWay && "opacity-100",
      )}
    >
      <Undo2 aria-hidden className="size-3" />
      {isUnderWay ? "Undoing…" : `Undo${all}`}
    </button>
  );
}

type Said = { entry: Change; undo: ReactNode } & Left;
/** The sentence with its time, and the way back where there is one. */
export function Line({
  entry,
  undo,
  gone = false,
  end,
  state,
  children,
}: Partial<Omit<Said, "entry">> & {
  entry: Pick<AnyEntry, "at" | "person" | "agent">;
  /** What is more important now than its time. */
  state?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-5 items-baseline gap-2">
      <p className="min-w-0 flex-1 text-pretty wrap-anywhere text-text-2">
        <span className={cn(gone && "line-through decoration-text-3")}>
          <Who entry={entry} /> {children}
        </span>
        {end && <span className="text-text-3">{end}</span>}
      </p>
      {undo}
      {state ? (
        <span className="shrink-0 text-xs text-text-3">{state}</span>
      ) : (
        <Time at={entry.at} />
      )}
    </div>
  );
}

function Changed({ entry, about, ...said }: Said & { entry: Edited; about: About }) {
  const { records } = useSource();
  const { fields } = useFields(records, entry.kind);
  const [open, setOpen] = useState(false);
  const { what, kind, record_id: id, undoes } = entry;
  const isOwn = id === about.id;
  const named = what === "erased" ? `a ${kind}` : <Named {...{ kind, id }} />;
  const it = isOwn ? `this ${kind}` : named;
  const parts = fields ? partsOf(entry, fields, records.words(kind), about.fields) : [];
  const undone = !!undoes;
  // It may have been of any name, and its values are in the trash with it.
  const hasGone =
    !!fields &&
    what === "edited" &&
    entry.fields.some(
      (one) =>
        (!about.fields || about.fields.includes(one.field)) &&
        !fields.some(({ field }) => field === one.field),
    );
  const gone = (isFirst: boolean) => (
    <Fragment key="gone">
      {undone ? "changing" : "changed"} {nameless}
      {isFirst && !isOwn && <> of {it}</>}
    </Fragment>
  );
  if (hasGone && !parts.length)
    return (
      <Line {...{ entry, ...said }}>
        {undone && "took back "}
        {gone(true)}
      </Line>
    );
  if (what !== "edited" || !parts.length) {
    // Somebody else has some of it by now.
    const without = what === "restored" ? parts : [];
    return (
      <Line {...{ entry, ...said }}>
        <Whole {...{ what, it, undone }} />
        {without.length > 0 && <Without parts={without} />}
      </Line>
    );
  }
  const size = parts.length + Number(hasGone);
  const isMany = size > 2;
  const count = `${String(size)} changes`;
  const all = open && (
    <ul className="flex flex-col gap-1.5 text-text-2">
      {parts.map((part, at) => (
        <li key={at} className="text-pretty wrap-anywhere first-letter:uppercase">
          <Did {...{ part, undone, it }} whole />
        </li>
      ))}
      {hasGone && <li className="first-letter:uppercase">{gone(false)}</li>}
    </ul>
  );
  if (isMany)
    return (
      <>
        <div className="flex min-h-5 items-baseline gap-2">
          <span className="min-w-0 flex-1">
            <Opener {...{ open, setOpen }}>
              <span className={cn(said.gone && "line-through decoration-text-3")}>
                <Who entry={entry} /> {undone ? "took back" : "made"} {count}
                {!isOwn && <> to {records.called(id) ?? `a ${kind}`}</>}
                {`: ${inShort([...new Set([...parts.map(({ what }) => what), ...(hasGone ? [nameless] : [])])])}`}
              </span>
              {said.end && <span className="text-text-3">{said.end}</span>}
            </Opener>
          </span>
          {said.undo}
          <Time at={entry.at} />
        </div>
        {all}
      </>
    );
  return (
    <>
      <Line {...{ entry, ...said }}>
        {undone && "took back "}
        <Listed
          all={[
            ...parts.map((part, at) => (
              <Did
                key={at}
                {...{ part, undone }}
                it={at ? `the ${kind}` : it}
                of={!isOwn && !at && it}
              />
            )),
            ...(hasGone ? [gone(false)] : []),
          ]}
        />
      </Line>
      {parts.some(isLong) && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex items-center gap-1 self-start rounded-sm text-text-2 hover:text-foreground max-sm:min-h-11"
        >
          {open ? "Show less" : "Show all of it"}
          <ChevronRight aria-hidden className={cn("size-3 text-icon", open && "rotate-90")} />
        </button>
      )}
      {all}
    </>
  );
}
const Without = ({ parts }: { parts: Part[] }) => (
  <>
    , without{" "}
    <Listed
      all={parts.map((part, at) => (
        <Fragment key={at}>
          the {part.what} <Said part={part} text={part.before || part.after} />
        </Fragment>
      ))}
    />
  </>
);

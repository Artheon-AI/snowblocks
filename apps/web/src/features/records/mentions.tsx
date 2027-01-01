import { Fragment, useCallback, useEffect, useMemo, useState, type MouseEvent } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { calledBy } from "@/sync/records/columns";
import type { Mentions } from "@/sync/records/types";
import { useFields, useShown } from "@/sync/records/use-records";
import { inWords, numbered } from "./changes";
import { NameOf, useRecordLink } from "./record-link";
import { RecordMark, useCounts, useKindOrder, useLook } from "./record-mark";
import { useSource } from "./source";

type Mention = Mentions["mentions"][number];

/** What goes and stays with a record in the trash, as the instance said it last. */
export type Going = {
  /** Nothing until it is loaded, and not after it failed. */
  found: Mentions | undefined;
  isLoading: boolean;
  again: () => void;
};
/** Asks what goes with a record, and again once one of the texts that it names is different. */
export function useGoing(id: string): Going {
  const { records } = useSource();
  const [answer, setAnswer] = useState<{ to: number; found: Mentions | undefined }>();
  /** `needed` is the one that they wait for. What comes after it only brings the list up to date. */
  const [{ asked, needed }, ask] = useState({ asked: 0, needed: 0 });
  const again = useCallback(
    () => ask(({ asked }) => ({ asked: asked + 1, needed: asked + 1 })),
    [],
  );
  useEffect(() => {
    let isOver = false;
    void records.mentions(id).then((found) => {
      if (!isOver) setAnswer({ to: asked, found });
    });
    return () => void (isOver = true);
  }, [records, id, asked]);
  const found = answer?.found;
  // Somebody corrects one while this is open.
  const ids = useMemo(() => [...new Set(found?.mentions.map((one) => one.id))], [found]);
  // These hold nobody up, so somebody who writes in one all the time does not either.
  const others = useMemo(
    () => [...new Set(found?.elsewhere.mentions.map((one) => one.id))],
    [found],
  );
  useShown(
    records,
    useMemo(() => [...ids, ...others], [ids, others]),
  );
  useEffect(() => {
    const quietly = () => ask((now) => ({ ...now, asked: now.asked + 1 }));
    const stops = [
      ...ids.map((id) => records.watch(id, again)),
      ...others.map((id) => records.watch(id, quietly)),
    ];
    return () => stops.forEach((stop) => stop());
  }, [records, ids, others, again]);
  return { found, isLoading: !answer || answer.to < needed, again };
}

/**
 * What goes with a record besides itself, what only a person can judge before that, and the files
 * that stay because they are about others too.
 */
export function GoesAlong({
  kind,
  going: { found, isLoading, again },
  leave,
}: {
  kind: string;
  going: Going;
  /** They follow a link to one of the texts. */
  leave: () => void;
}) {
  const { isPerson } = useLook(kind) ?? {};
  const order = useKindOrder();
  const counted = useCounts();
  if (!found)
    return isLoading ? (
      <p role="status" className="text-text-3">
        Looking for what goes with {isPerson ? "them" : "it"}…
      </p>
    ) : (
      <div className="flex items-center justify-between gap-2">
        <p role="alert">Could not find out what goes with {isPerson ? "them" : "it"}.</p>
        <Button variant="outline" size="sm" className="max-sm:h-11" onClick={again}>
          Retry
        </Button>
      </div>
    );
  const along = Object.entries(found.along)
    .filter(([, count]) => count > 0)
    .toSorted(([a], [b]) => order(a) - order(b));
  const all = along.reduce((sum, [, count]) => sum + count, 0);
  return (
    <>
      {all > 0 && (
        <p className="text-pretty">
          {inWords(along.map(([kind, count]) => counted(kind, count)))} {all === 1 ? "goes" : "go"}{" "}
          with {isPerson ? "them" : "it"}.
        </p>
      )}
      {found.mentions.length > 0 && <Passages found={found} leave={leave} />}
      {found.shared.length > 0 && <Shared files={found.shared} />}
      {found.elsewhere.mentions.length > 0 && <Elsewhere found={found.elsewhere} leave={leave} />}
    </>
  );
}

/** The texts that keep a first or a last name of somebody who is erased, for a person to decide. */
function Passages({ found, leave }: { found: Mentions; leave: () => void }) {
  const isOne = found.count === 1;
  return (
    <Texts
      label="Look at these first"
      found={found}
      leave={leave}
      says={`${isOne ? "This keeps" : "These keep"} a part of the name. Correct ${isOne ? "it" : "them"} first:`}
    />
  );
}

/** These records were never about them. Only a person can decide whether to edit them. */
function Elsewhere({ found, leave }: { found: Mentions["elsewhere"]; leave: () => void }) {
  const isOne = found.count === 1;
  return (
    <Texts
      label="Contact details elsewhere"
      found={found}
      leave={leave}
      says={
        isOne
          ? "Their name, address, number or profile is also here, and stays. It may mean somebody else:"
          : "Their name, address, number or profile is also in these, and stays. It may mean somebody else:"
      }
    />
  );
}

function Texts({
  label,
  says,
  found,
  leave,
}: {
  label: string;
  says: string;
  found: Pick<Mentions, "mentions" | "count">;
  leave: () => void;
}) {
  const all = found.mentions;
  const more = found.count - all.length;
  const file = useFileLook();
  return (
    <section aria-label={label} className="flex flex-col gap-1">
      <p className="font-medium text-pretty">{says}</p>
      <ul className={box}>
        {all.map((one, at) => (
          // One text can have several of them.
          <li key={`${one.id} ${one.field} ${String(at)}`}>
            <Line one={one} leave={leave} look={file.look} />
          </li>
        ))}
        {more > 0 && (
          <li className="px-2.5 py-2 text-text-2">and {more.toLocaleString("en")} more</li>
        )}
      </ul>
      {file.window}
    </section>
  );
}

/** Files that are about others as well. Nobody else can say whether they may stay as they are. */
function Shared({ files }: { files: Mentions["shared"] }) {
  const { records } = useSource();
  useShown(
    records,
    useMemo(() => files.map(({ id }) => id), [files]),
  );
  const { look, window } = useFileLook();
  const isOne = files.length === 1;
  return (
    <section aria-label="Files that stay" className="flex flex-col gap-1">
      <p className="font-medium text-pretty">
        {numbered(files.length, "file")} {isOne ? "is" : "are"} also about others and{" "}
        {isOne ? "stays" : "stay"}. Look into {isOne ? "it" : "them"}.
      </p>
      <ul className={box}>
        {files.map(({ id, name }) => (
          <li key={id}>
            <button
              type="button"
              disabled={!look}
              className="flex min-h-9 w-full items-center gap-2.5 px-2.5 py-1.5 text-left enabled:hover:bg-(--wash-on) max-sm:min-h-11"
              onClick={(event) => look?.(id, event.currentTarget)}
            >
              <RecordMark kind="file" name={name} />
              <span className="min-w-0 flex-1 truncate">{calledBy({ name })}</span>
            </button>
          </li>
        ))}
      </ul>
      {window}
    </section>
  );
}
/** A look at a file over the question, which stays as it is under it. */
function useFileLook() {
  const { Look } = useSource().onTimeline.file ?? {};
  const [looked, setLooked] = useState<{ id: string; from: HTMLElement }>();
  return {
    look: Look && ((id: string, from: HTMLElement) => setLooked({ id, from })),
    window: Look && looked && (
      <Look
        key={looked.id}
        id={looked.id}
        closed={() => setLooked(undefined)}
        finalFocus={() => looked.from}
      />
    ),
  };
}
const box = "max-h-[30dvh] divide-y divide-hair overflow-y-auto rounded-lg border border-hair-2";

/** Leads to where somebody can correct it. */
function Line({
  one,
  leave,
  look,
}: {
  one: Mention;
  leave: () => void;
  look: ReturnType<typeof useFileLook>["look"];
}) {
  const { records, open } = useSource();
  const { kind, id, name, field, text, marks, trashed } = one;
  const link = useRecordLink(kind, id);
  // Such as the job title, which a link says.
  const label = useFields(records, kind)
    .fields?.flatMap((one) => [one, ...(one.parts ?? [])])
    .find((is) => is.field === field)?.name;
  // The title of a task is what it is called.
  const isName = field === "name" || text === name;
  const className =
    "flex min-h-9 w-full items-center gap-2.5 px-2.5 py-1.5 text-left max-sm:min-h-11";
  const says = (
    <>
      <RecordMark {...{ kind, name }} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">
          {isName ? <Marked {...{ text, marks }} /> : <NameOf id={id} missing={name} />}
          {trashed && <span className="text-text-3">, in the trash</span>}
        </span>
        {!isName && (
          <span className="line-clamp-2 wrap-anywhere text-text-2">
            {label && `${label}: `}
            <Marked {...{ text, marks }} isLong />
          </span>
        )}
      </span>
    </>
  );
  if ("href" in link)
    return (
      <a
        {...link}
        onClick={(event) => {
          if (!event.metaKey && !event.ctrlKey) leave();
          link.onClick?.(event);
        }}
        className={cn(className, "hover:bg-(--wash-on)")}
      >
        {says}
      </a>
    );
  function toIt(event: MouseEvent<HTMLElement>) {
    if (kind === "file") return look?.(id, event.currentTarget);
    const separate = event.metaKey || event.ctrlKey;
    if (!separate) leave();
    open(kind === "note" ? "note" : "task", id, { separate });
  }
  // Of these only a note can be read in the trash. A later version may name a kind that nothing opens.
  const leads = kind === "note" || (!trashed && (kind === "file" ? !!look : kind === "task"));
  return leads ? (
    <button type="button" onClick={toIt} className={cn(className, "hover:bg-(--wash-on)")}>
      {says}
    </button>
  ) : (
    <div className={className}>{says}</div>
  );
}

/** So much stands before the first place, so that a long note shows where it is. */
const BEFORE = 40;
function startNear(all: string[], first: number) {
  const near = first - BEFORE;
  if (near <= 0) return 0;
  const word = all.indexOf(" ", near) + 1;
  // One long word leads there.
  return word && word <= first ? word : near;
}

/** A text whose places stand out. The instance counts them in characters. */
function Marked({
  text,
  marks,
  isLong = false,
}: Pick<Mention, "text" | "marks"> & { isLong?: boolean }) {
  const all = Array.from(text);
  const start = isLong ? startNear(all, marks[0]?.from ?? 0) : 0;
  return (
    <>
      {start > 0 && "…"}
      {marks.map((mark, index) => (
        <Fragment key={mark.from}>
          {all.slice(marks[index - 1]?.to ?? start, mark.from).join("")}
          <b className="font-semibold text-foreground">{all.slice(mark.from, mark.to).join("")}</b>
        </Fragment>
      ))}
      {all.slice(marks.at(-1)?.to ?? start).join("")}
    </>
  );
}

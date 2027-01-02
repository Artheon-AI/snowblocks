import { Bot, X } from "lucide-react";
import { useRef, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { goOnWithPage, useHandOn } from "@/lib/focus";
import type { RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import { isOver } from "@/sync/records/act";
import type { Marked } from "@/sync/records/runs";
import type { PartOfRun, RunCount } from "@/sync/records/types";
import { useActs, useOwnRun, useRun } from "@/sync/records/use-records";
import { changeOf, inWords, numbered, partsOf } from "./changes";
import { useCounts, useKindOrder, useLooks } from "./record-mark";
import { amountIn } from "./sentence";
import { useSource, wordsOf, type Source } from "./source";
import { whoIs } from "./who";

/** What the window is about: a run, or only what it did to one record. */
export type RunShown = {
  run: string;
  /** What this person calls the agent. */
  who: string;
  about?: { kind: RecordKind; id: string };
};
type Show = (what: RunShown) => void;

/** How somebody calls an agent. Their own one needs no name beside it. */
export function useAgentName() {
  const { people, members, me } = useSource();
  return ({ person, agent }: Pick<Marked, "person" | "agent">) =>
    members?.get(me)?.username === person.username ? agent : whoIs(people, { person, agent });
}

/** For whoever points at the sign on a value: who changed it, and what was there before. */
export function hintOf(source: Source, kind: string, { value }: Marked, who: string) {
  const { records } = source;
  const fields = records.fields(kind) ?? [];
  const parts = partsOf(changeOf(value), fields, records.words(kind));
  const [part] = parts;
  if (!part || parts.length > 1 || part.did === "added" || part.did === "removed") return who;
  if (!part.before) return `${who}, it was empty`;
  // Nothing asks what another record is called only for this.
  if (part.is.type === "link" && !records.called(part.before)) return who;
  const words = amountIn(part.is, part.before) ?? wordsOf(source, part.is, part.before);
  return words ? `${who}, before: ${words}` : who;
}

/** Everything that is left of a run, such as "changed 12 values on 9 companies and 3 contacts". */
export function useDone() {
  const count = useCounts();
  const placeOf = useKindOrder();
  const lookOf = useLooks();
  const some = (did: RunCount[], key: "records" | "added" | "deleted" | "restored") => {
    const those = did
      .filter((one) => one[key])
      .toSorted((a, b) => placeOf(a.kind) - placeOf(b.kind));
    // What is about the others is one number, such as "5 tasks, notes and files".
    const about = those.filter(({ kind }) => lookOf(kind)?.isBare);
    if (about.length < 2) return inWords(those.map((one) => count(one.kind, one[key])));
    const all = about.reduce((sum, one) => sum + one[key], 0);
    return inWords([
      ...those.filter((one) => !about.includes(one)).map((one) => count(one.kind, one[key])),
      `${all.toLocaleString("en")} ${inWords(about.map(({ kind }) => lookOf(kind)!.many.toLowerCase()))}`,
    ]);
  };
  const valuesOf = (did: RunCount[]) => did.reduce((all, { values }) => all + values, 0);
  const changed = (did: RunCount[]) =>
    `${numbered(valuesOf(did), "value")} on ${some(did, "records")}`;
  const whole = (did: RunCount[]) => {
    const [added, deleted, restored] = [
      some(did, "added"),
      some(did, "deleted"),
      some(did, "restored"),
    ];
    return [
      ...(added ? [`added ${added}`] : []),
      ...(restored ? [`brought back ${restored}`] : []),
      ...(deleted ? [`moved ${deleted} to the trash`] : []),
    ];
  };
  const done = (did: RunCount[]) =>
    inWords([...(valuesOf(did) ? [`changed ${changed(did)}`] : []), ...whole(did)]);
  return {
    done,
    soFar: (did: RunCount[]) => `${whole(did).length ? done(did) : changed(did)} so far`,
  };
}

/** Whether an undo of a run, or of this part of it, is under way. */
export function useUndoing(run: string, part?: PartOfRun) {
  const { records } = useSource();
  return useActs(records).some(
    (act) =>
      act.target === run &&
      !isOver(act) &&
      (!act.part ||
        !part ||
        (act.part.record === part.record &&
          (!act.part.field || !part.field || act.part.field === part.field))),
  );
}

function Line({
  who,
  isWorking,
  className,
  children,
  actions,
}: {
  who: string;
  isWorking: boolean;
  className: string;
  children: ReactNode;
  actions: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  // An undo takes the line away together with its button.
  useHandOn(box, goOnWithPage);
  return (
    <div
      ref={box}
      role="status"
      className={cn(
        "flex shrink-0 items-center gap-2 bg-(--wash) py-(--space-1-5) max-sm:gap-1",
        className,
      )}
    >
      <Bot aria-hidden className={cn("size-4 shrink-0 text-icon", isWorking && "animate-pulse")} />
      <p className="min-w-0 flex-1 text-pretty tabular-nums wrap-anywhere">
        <span className="font-medium">{who}</span> {children}
      </p>
      {actions}
    </div>
  );
}

/** Over the pages, for whoever's agent it was, until they are done with it. */
export function OwnRunLine({ show }: { show: Show }) {
  const { records, canEdit } = useSource();
  const own = useOwnRun(records);
  const isUndoing = useUndoing(own?.run ?? "");
  const { done, soFar } = useDone();
  if (!own) return null;
  const { run, agent, did, isWorking } = own;
  return (
    <Line
      who={agent}
      isWorking={isWorking}
      className="border-b border-hair pr-(--space-2) pl-(--space-4)"
      actions={
        <>
          <Button
            variant="ghost"
            size="sm"
            className="text-foreground max-sm:h-11"
            onClick={() => show({ run, who: agent })}
          >
            Show
          </Button>
          {canEdit && !isWorking && (
            <Button
              variant="outline"
              size="sm"
              className="max-sm:h-11"
              disabled={isUndoing}
              focusableWhenDisabled
              onClick={() => records.undoRun(own)}
            >
              {isUndoing ? "Undoing…" : "Undo all"}
            </Button>
          )}
          {!isWorking && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Keep the changes and put this away"
              title="Keep the changes"
              onClick={() => records.keepRun(run)}
            >
              <X aria-hidden />
            </Button>
          )}
        </>
      }
    >
      {isWorking ? `is at work, ${soFar(did)}` : done(did)}
    </Line>
  );
}

/** On a record, for everybody, as long as something that an agent changed there is news. */
export function RecordRunLine({ kind, id, show }: { kind: RecordKind; id: string; show: Show }) {
  const { records, canEdit } = useSource();
  const line = useRun(records, id);
  const isUndoing = useUndoing(line?.run ?? "", { record: id });
  const nameOf = useAgentName();
  if (!line) return null;
  const { run, values, isWorking } = line;
  const who = nameOf(line);
  return (
    <Line
      who={who}
      isWorking={isWorking}
      className="rounded-lg pr-1.5 pl-(--space-3)"
      actions={
        <>
          <Button
            variant="ghost"
            size="sm"
            className="text-foreground max-sm:h-11"
            onClick={() => show({ run, who, about: { kind, id } })}
          >
            Show
          </Button>
          {canEdit && !isWorking && (
            <Button
              variant="ghost"
              size="sm"
              className="text-foreground max-sm:h-11"
              disabled={isUndoing}
              focusableWhenDisabled
              onClick={() => records.undoPart(run, { kind, record: id })}
            >
              {isUndoing ? "Undoing…" : "Undo"}
            </Button>
          )}
        </>
      }
    >
      changed {numbered(values.length, "value")} here
    </Line>
  );
}

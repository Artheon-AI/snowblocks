import { useId, useRef, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { useUndoLast } from "@/features/records/messages";
import { useSource } from "@/features/records/source";
import { present } from "@/sync/records/columns";
import { useFields } from "@/sync/records/use-records";
import { choiceIn } from "@/sync/records/uses";
import { useUndoKeyIn } from "@/features/records/use-keys";
import { KeptOptions, type NumberOf } from "@/features/records/options/kept-options";
import { lists } from "./why";

/** So many open stages there can be. */
const MOST_OPEN = 20;

const numbers: NumberOf[] = [
  {
    ...{ name: "chance", head: "Chance", unit: "%", digits: 3 },
    label: (stage) => `Chance in ${stage}`,
    read: (typed) => Math.min(100, Number(typed)),
    className: "max-sm:ml-[calc(--spacing(16)+8px)]",
    inputClass: "pr-8",
  },
  {
    ...{ name: "most_days", head: "At most", unit: "days", digits: 4, placeholder: "–" },
    label: (stage) => `Days in ${stage} at most`,
    // None at all and no limit are the same to whoever empties it.
    read: (typed) => Number(typed) || null,
    className: "max-sm:mr-[calc(--spacing(11)+4px)]",
    inputClass: "pr-11",
  },
];

/** What only the Owner and Admins change, for everybody else. */
export const Locked = () => (
  <p className="text-pretty text-text-2">
    Only the Owner and Admins can change these. Ask one of them if something should be different.
  </p>
);

/** Stands there until the fields of a kind are known. */
export function NotYet({
  kind,
  failed,
  what,
}: {
  kind: string;
  failed: boolean;
  /** What could not be loaded, such as "the fields". */
  what: string;
}) {
  const { records } = useSource();
  return failed ? (
    <div role="alert" className="flex flex-col items-start gap-2">
      <p className="text-text-2">Could not load {what}.</p>
      <Button variant="outline" className="max-sm:h-11" onClick={() => void records.learn(kind)}>
        Retry
      </Button>
    </div>
  ) : (
    <p role="status" className="text-text-3">
      Loading…
    </p>
  );
}

/** The stages that a deal goes through and the reasons for losing one. */
export function PipelineSettings({
  locked,
  start,
  bare = false,
}: {
  locked: boolean;
  /** The stage to begin with. */
  start?: string | undefined;
  /** In a window that has the card already. */
  bare?: boolean;
}) {
  const { records } = useSource();
  const { fields, failed } = useFields(records, "deal");
  const box = useRef<HTMLDivElement>(null);
  const undo = useUndoLast();
  useUndoKeyIn(box, locked ? undefined : undo);
  if (!fields) return <NotYet kind="deal" failed={failed} what="the pipeline" />;
  const optionsOf = (field: string) => present(choiceIn(fields, { field })?.options ?? []);
  const stages = optionsOf("stage");
  return (
    <div ref={box} className="flex flex-col gap-(--space-6)">
      {locked && (
        <div className="pb-1">
          <Locked />
        </div>
      )}
      <Block title="Stages" bare={bare}>
        <KeptOptions
          {...{ locked, numbers, start }}
          words={lists.stage}
          label="Stages"
          one="Stage"
          addLabel="Add a stage"
          hasColours
          least={1}
          most={MOST_OPEN}
          options={stages.filter(({ means }) => !means)}
          ends={stages.filter(({ means }) => means)}
        />
      </Block>
      <Block title="Reasons for losing" bare={bare}>
        <KeptOptions
          {...{ locked }}
          words={lists.lost_because}
          label="Reasons"
          one="Reason"
          addLabel="Add a reason"
          least={1}
          options={optionsOf("lost_because")}
        />
      </Block>
    </div>
  );
}

/** One list with its heading. */
export function Block({
  title,
  bare = false,
  children,
}: {
  title: string;
  bare?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  if (bare)
    return (
      <section aria-labelledby={id}>
        <h3 id={id} className="font-semibold">
          {title}
        </h3>
        <div className="pt-(--space-3)">{children}</div>
      </section>
    );
  return (
    <section aria-labelledby={id} className="flex flex-col gap-(--space-3)">
      <h2 id={id} className="type-title w-fit text-lg">
        {title}
      </h2>
      <div className="surface-card rounded-xl px-(--space-4) py-(--space-3)">{children}</div>
    </section>
  );
}

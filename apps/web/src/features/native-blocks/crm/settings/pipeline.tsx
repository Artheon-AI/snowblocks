import { useId, useRef, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { useUndoLast } from "@/features/records/messages";
import { useSource } from "@/features/records/source";
import { offered } from "@/sync/records/columns";
import { useFields } from "@/sync/records/use-records";
import { useUndoKeyIn } from "@/features/native-blocks/crm/use-keys";
import { Options, type NumberOf } from "./options";
import { reasonWords, stageWords, type ListWords } from "./why";

const numbers: NumberOf[] = [
  {
    ...{ name: "chance", head: "Chance", unit: "%", digits: 3 },
    label: (stage) => `Chance in ${stage}`,
    read: (typed) => Math.min(100, Number(typed)),
    className: "max-sm:ml-[calc(--spacing(16)+12px)]",
    inputClass: "pr-8",
  },
  {
    ...{ name: "most_days", head: "At most", unit: "days", digits: 4, placeholder: "–" },
    label: (stage) => `Days in ${stage} at most`,
    // None at all and no limit are the same to whoever empties it.
    read: (typed) => Number(typed) || null,
    className: "max-sm:mr-[calc(--spacing(11)+6px)]",
    inputClass: "pr-11",
  },
];

/** What only the Owner and Admins change, for everybody else. */
export const Locked = () => (
  <p className="text-pretty text-text-2">
    Only the Owner and Admins can change these. Ask one of them if something should be different.
  </p>
);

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
  if (!fields)
    return failed ? (
      <div role="alert" className="flex flex-col items-start gap-2">
        <p className="text-text-2">Could not load the pipeline.</p>
        <Button
          variant="outline"
          className="max-sm:h-11"
          onClick={() => void records.learn("deal")}
        >
          Retry
        </Button>
      </div>
    ) : (
      <p role="status" className="text-text-3">
        Loading…
      </p>
    );
  const optionsOf = ({ field }: ListWords) => {
    const is = fields.find((one) => one.field === field);
    return is?.type === "choice" ? offered(is.options) : [];
  };
  const stages = optionsOf(stageWords);
  return (
    <div ref={box} className="flex flex-col gap-(--space-6)">
      {locked && (
        <div className="pb-1">
          <Locked />
        </div>
      )}
      <Block title="Stages" bare={bare}>
        <div
          aria-hidden
          className="flex items-center gap-1.5 pt-(--space-3) pb-1 text-xs text-text-2 max-sm:hidden"
        >
          <span className="flex-1" />
          {numbers.map(({ head }) => (
            <span key={head} className="w-19 shrink-0 pl-1">
              {head}
            </span>
          ))}
          <span className="w-(--ctl-sm) shrink-0" />
        </div>
        <Options
          {...{ locked, numbers, start }}
          words={stageWords}
          label="Stages"
          nameOf="Name of the stage"
          newName="New stage"
          addLabel="Add a stage"
          hasColours
          least={1}
          options={stages.filter(({ means }) => !means)}
          ends={stages.filter(({ means }) => means)}
        />
      </Block>
      <Block title="Reasons for losing" bare={bare}>
        <Options
          {...{ locked }}
          words={reasonWords}
          label="Reasons"
          nameOf="Reason"
          newName="New reason"
          addLabel="Add a reason"
          least={1}
          options={optionsOf(reasonWords)}
        />
      </Block>
    </div>
  );
}

function Block({ title, bare, children }: { title: string; bare: boolean; children: ReactNode }) {
  const id = useId();
  if (bare)
    return (
      <section aria-labelledby={id}>
        <h3 id={id} className="font-semibold">
          {title}
        </h3>
        {children}
      </section>
    );
  return (
    <section aria-labelledby={id} className="flex flex-col gap-(--space-3)">
      <h2 id={id} className="type-title w-fit text-lg">
        {title}
      </h2>
      <div className="surface-card rounded-xl px-(--space-4) pb-(--space-3)">{children}</div>
    </section>
  );
}

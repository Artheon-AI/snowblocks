// PROTOTYPE ONLY. The pipeline's set-up: its stages with their chance and how long a deal should stay,
// and the reasons for losing. The settings of the CRM show it, and a window over the board.
import { Plus, X } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { Pick, Section } from "../../pages/settings-parts";
import { Question } from "../../shared/form-window";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { told } from "./actions";
import { Dot } from "./marks";
import {
  newId,
  recordsOf,
  removeReason,
  removeStage,
  setConfig,
  TONES,
  useCrm,
  type Option,
  type Stage,
} from "./model";
import { PickTone, useReorder } from "./options-editor";

const count = (many: number) => `${String(many)} ${many === 1 ? "deal" : "deals"}`;

/** Text that is kept when somebody leaves the field, so that one change is one undo. */
function Kept({
  value,
  label,
  onKeep,
  number = false,
  unit,
  disabled,
  placeholder,
  ...rest
}: {
  value: string;
  label: string;
  onKeep: (value: string) => void;
  number?: boolean;
  unit?: string;
  disabled?: boolean;
  placeholder?: string;
  "data-line"?: string;
}) {
  const [text, setText] = useState<string | null>(null);
  const keep = () => {
    if (text !== null && text.trim() !== value && (number || text.trim())) onKeep(text.trim());
    setText(null);
  };
  return (
    <span
      className={cn(
        "relative flex",
        number
          ? // On a phone the numbers of a stage stand under its name.
            "w-19 shrink-0 max-sm:order-1 max-sm:w-auto max-sm:flex-1"
          : "min-w-0 flex-1 max-sm:min-w-[55%]",
        unit === "%" && "max-sm:ml-[calc(var(--ctl-xs)+--spacing(8))]",
        unit === "days" && "max-sm:mr-[calc(var(--ctl-sm)+6px)]",
      )}
    >
      <Input
        {...rest}
        aria-label={label}
        value={text ?? value}
        disabled={disabled}
        placeholder={placeholder}
        autoComplete="off"
        inputMode={number ? "numeric" : "text"}
        onChange={(event) =>
          setText(
            number
              ? event.target.value.replace(/\D/g, "").slice(0, unit === "%" ? 3 : 4)
              : event.target.value,
          )
        }
        onFocus={number ? (event) => event.currentTarget.select() : undefined}
        onBlur={keep}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            keep();
          }
          if (event.key === "Escape" && text !== null) {
            event.stopPropagation();
            setText(null);
          }
        }}
        className={cn(number && "pr-8 text-right tabular-nums", unit === "days" && "pr-11")}
      />
      {unit && (
        <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-text-3">
          {unit}
        </span>
      )}
    </span>
  );
}

const Remove = ({
  name,
  disabled,
  onClick,
}: {
  name: string;
  disabled: boolean;
  onClick: () => void;
}) => (
  <Button
    type="button"
    variant="ghost"
    size="icon-sm"
    aria-label={`Remove ${name}`}
    title="Remove"
    disabled={disabled}
    onClick={onClick}
  >
    <X />
  </Button>
);

type Going = { of: "stage" | "reason"; id: string };

export function DealsSettings({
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
  const data = useCrm();
  const { stages, lostReasons } = data.config.all;
  const [going, setGoing] = useState<Going | null>(null);
  const focus = useRef<string | null>(start ?? null);
  const box = useRef<HTMLDivElement>(null);
  const deals = recordsOf(data, "deal");
  const open = stages.filter((stage) => !stage.end);
  const ends = stages.filter((stage) => stage.end);
  const inStage = (id: string) => deals.filter((deal) => deal.values.stage === id).length;
  const because = (id: string) => deals.filter((deal) => deal.values.lostReason === id).length;
  useLayoutEffect(() => {
    const id = focus.current;
    const input = id
      ? box.current?.querySelector<HTMLInputElement>(`[data-line="${CSS.escape(id)}"]`)
      : undefined;
    if (!input) return;
    input.focus();
    input.select();
    focus.current = null;
  });

  const setStages = (next: Stage[]) =>
    setConfig("Changed the stages", { stages: [...next, ...ends] });
  const setStage = (id: string, patch: Partial<Stage>) =>
    setConfig("Changed a stage", {
      stages: stages.map((stage) => (stage.id === id ? { ...stage, ...patch } : stage)),
    });
  const setReasons = (next: Option[]) =>
    setConfig("Changed the reasons for losing", { lostReasons: next });
  const lines = useReorder(
    open.map((stage) => stage.id),
    (id, to) => {
      const from = open.findIndex((stage) => stage.id === id);
      const stage = open[from];
      if (stage) setStages(open.toSpliced(from, 1).toSpliced(to, 0, stage));
    },
  );
  const reasons = useReorder(
    lostReasons.map((reason) => reason.id),
    (id, to) => {
      const from = lostReasons.findIndex((reason) => reason.id === id);
      const reason = lostReasons[from];
      if (reason) setReasons(lostReasons.toSpliced(from, 1).toSpliced(to, 0, reason));
    },
  );
  const addStage = () => {
    const id = newId("stage");
    const last = open.at(-1);
    setStages([
      ...open,
      {
        id,
        name: "New stage",
        tone: TONES[open.length % 5] ?? "slate",
        chance: last?.chance ?? 50,
      },
    ]);
    focus.current = id;
  };
  const addReason = () => {
    const id = newId("reason");
    setReasons([...lostReasons, { id, name: "New reason" }]);
    focus.current = id;
  };
  const take = (what: Going) => {
    const name = (what.of === "stage" ? stages : lostReasons).find(
      (one) => one.id === what.id,
    )?.name;
    if ((what.of === "stage" ? inStage : because)(what.id) > 0) return setGoing(what);
    told(
      `${name ?? ""} is removed`,
      what.of === "stage" ? removeStage(what.id) : removeReason(what.id),
    );
  };

  const line = "flex items-center gap-1.5 rounded-lg";
  const pipeline = (
    <>
      <div className="flex items-center gap-1.5 pt-(--space-3) pb-1 text-xs text-text-2 max-sm:hidden">
        <span className="flex-1" />
        <span className="w-19 shrink-0 pl-1">Chance</span>
        <span className="w-19 shrink-0 pl-1">At most</span>
        <span className="w-7 shrink-0" />
      </div>
      <ul
        ref={lines.list}
        aria-label="Stages"
        className="flex flex-col gap-1.5 max-sm:pt-(--space-3)"
      >
        {open.map((stage) => (
          <li
            key={stage.id}
            className={cn(
              line,
              "max-sm:flex-wrap max-sm:pb-(--space-2)",
              lines.held === stage.id && "bg-(--wash-on)",
            )}
          >
            {!locked && lines.grip(stage.id, stage.name)}
            <PickTone
              value={stage.tone}
              label={stage.name}
              onPick={(tone) => setStage(stage.id, { tone })}
            />
            <Kept
              data-line={stage.id}
              label="Name of the stage"
              value={stage.name}
              disabled={locked}
              onKeep={(name) => setStage(stage.id, { name })}
            />
            <Kept
              number
              unit="%"
              label={`Chance in ${stage.name}`}
              value={String(stage.chance ?? 0)}
              disabled={locked}
              onKeep={(chance) => setStage(stage.id, { chance: Math.min(100, Number(chance)) })}
            />
            <Kept
              number
              unit="days"
              label={`Days in ${stage.name} at most`}
              value={stage.target === undefined ? "" : String(stage.target)}
              placeholder="–"
              disabled={locked}
              onKeep={(days) => {
                const { target: _target, ...rest } = stage;
                setStages(
                  open.map((one) =>
                    one.id === stage.id
                      ? { ...rest, ...(days ? { target: Number(days) } : {}) }
                      : one,
                  ),
                );
              }}
            />
            <Remove
              name={stage.name}
              disabled={locked || open.length < 2}
              onClick={() => take({ of: "stage", id: stage.id })}
            />
          </li>
        ))}
      </ul>
      <ul aria-label="How a deal ends" className="mt-1.5 flex flex-col gap-1.5">
        {ends.map((stage) => (
          <li key={stage.id} className={line}>
            {!locked && <span className="w-5 shrink-0" />}
            <span className="grid size-(--ctl-xs) shrink-0 place-items-center">
              <Dot tone={stage.tone} className="size-2" />
            </span>
            <Kept
              label={`Name of ${stage.name}`}
              value={stage.name}
              disabled={locked}
              onKeep={(name) => setStage(stage.id, { name })}
            />
            <span className="w-[calc(--spacing(19)*2+6px)] shrink-0 max-sm:hidden" />
            <span className="w-(--ctl-sm) shrink-0" />
          </li>
        ))}
      </ul>
      {!locked && <Add label="Add a stage" onClick={addStage} />}
    </>
  );
  const why = (
    <>
      <ul ref={reasons.list} aria-label="Reasons" className="flex flex-col gap-1.5 pt-(--space-3)">
        {lostReasons.map((reason) => (
          <li key={reason.id} className={cn(line, reasons.held === reason.id && "bg-(--wash-on)")}>
            {!locked && reasons.grip(reason.id, reason.name)}
            <Kept
              data-line={reason.id}
              label="Reason"
              value={reason.name}
              disabled={locked}
              onKeep={(name) =>
                setReasons(
                  lostReasons.map((one) => (one.id === reason.id ? { ...one, name } : one)),
                )
              }
            />
            <Remove
              name={reason.name}
              disabled={locked || lostReasons.length < 2}
              onClick={() => take({ of: "reason", id: reason.id })}
            />
          </li>
        ))}
      </ul>
      {!locked && <Add label="Add a reason" onClick={addReason} />}
    </>
  );
  return (
    <div ref={box} className="flex flex-col gap-(--space-6)">
      <Block title="Stages" bare={bare}>
        {pipeline}
      </Block>
      <Block title="Reasons for losing" bare={bare}>
        {why}
      </Block>
      {going && (
        <Leaving
          name={
            (going.of === "stage" ? stages : lostReasons).find((one) => one.id === going.id)
              ?.name ?? ""
          }
          many={(going.of === "stage" ? inStage : because)(going.id)}
          others={(going.of === "stage" ? open : lostReasons).filter((one) => one.id !== going.id)}
          first={
            going.of === "stage"
              ? (open[open.findIndex((stage) => stage.id === going.id) - 1] ?? open[1])?.id
              : undefined
          }
          label={going.of === "stage" ? "Its deals go to" : "Its deals get the reason"}
          close={() => setGoing(null)}
          onLeave={(to, text) => {
            const name = (going.of === "stage" ? stages : lostReasons).find(
              (one) => one.id === going.id,
            )?.name;
            setGoing(null);
            told(
              `${name ?? ""} is removed`,
              going.of === "stage" ? removeStage(going.id, to) : removeReason(going.id, to),
              text,
            );
          }}
        />
      )}
    </div>
  );
}

function Block({ title, bare, children }: { title: string; bare: boolean; children: ReactNode }) {
  if (!bare)
    return (
      <Section title={title}>
        <div className="pb-(--space-3)">{children}</div>
      </Section>
    );
  return (
    <section aria-label={title}>
      <h3 className="font-semibold">{title}</h3>
      {children}
    </section>
  );
}

const Add = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <Button
    type="button"
    variant="ghost"
    size="sm"
    className="mt-1.5 font-normal text-text-2"
    onClick={onClick}
  >
    <Plus data-icon="inline-start" />
    {label}
  </Button>
);

/** Deals never lose their stage or their reason with it: they get another one. */
function Leaving({
  name,
  many,
  others,
  first,
  label,
  close,
  onLeave,
}: {
  name: string;
  many: number;
  others: Option[];
  first: string | undefined;
  label: string;
  close: () => void;
  onLeave: (to: string, text: string) => void;
}) {
  const [to, setTo] = useState(first ?? others[0]?.id ?? "");
  return (
    // Its answer is not the answer of the window under it.
    <div onSubmit={(event) => event.stopPropagation()}>
      <Question
        over
        title={`Remove ${name}?`}
        text={`${count(many)} ${many === 1 ? "has" : "have"} it now.`}
        action="Remove"
        destructive
        close={close}
        onConfirm={() =>
          onLeave(to, `${count(many)} moved to ${others.find((one) => one.id === to)?.name ?? ""}`)
        }
      >
        <label className="flex items-center justify-between gap-3">
          {label}
          <Pick
            label={label}
            value={to}
            onChange={setTo}
            options={others.map((one) => ({ value: one.id, label: one.name }))}
          />
        </label>
      </Question>
    </div>
  );
}

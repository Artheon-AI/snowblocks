import { useId, useState } from "react";

import { Popover, PopoverContent } from "@/components/ui/popover";
import { DeletedField } from "@/features/records/fields/deleted";
import { yesOrNo } from "@/features/records/offer";
import { PickMany } from "@/features/records/picker";
import { invalid } from "@/features/records/refused";
import { amountIn } from "@/features/records/sentence";
import { useSource, wordsOf } from "@/features/records/source";
import { Value } from "@/features/records/value";
import { linesOf, textOf } from "@/sync/records/columns";
import { isSeveral, ownType, readValue } from "@/sync/records/reading";
import type { Field } from "@/sync/records/types";
import { useGoneField } from "@/sync/records/use-records";
import { Chosen, DayField, Labelled, Line, Opener, type LineProps } from "./fields";
import type { Draft } from "./making";
import { ownText } from "./own-values";

/**
 * The fields that the window asks for, in the order in which they were made. Whatever stood there
 * once stays, so that nothing that somebody typed goes, and nothing below their hands jumps.
 */
function useAsked(fields: Field[] | undefined) {
  const [seen, setSeen] = useState<Field[]>([]);
  const now = (fields ?? []).filter((is) => ownType(is));
  const all = [
    ...seen.map((one) => now.find(({ field }) => field === one.field) ?? one),
    ...now.filter(({ ask, field }) => ask && !seen.some((one) => one.field === field)),
  ];
  if (all.length !== seen.length || all.some((one, at) => one !== seen[at])) setSeen(all);
  return all.map((is) => ({ is, isGone: !!fields && !now.includes(is) }));
}

/** What the team wants to know of every new record, two in a row. */
export function AskedFields({
  kind,
  fields,
  draft,
  change,
  wrong,
  say,
  readOnly,
}: {
  /** Of which records they are fields. */
  kind: string;
  fields: Field[] | undefined;
  draft: Draft;
  /** Somebody typed or chose something else. */
  change: (field: string, text: string) => void;
  wrong: Partial<Record<string, string | undefined>>;
  /** Say what is wrong with a field, which stays until somebody changes it. */
  say: (field: string, why: string) => void;
  readOnly: boolean;
}) {
  const asked = useAsked(fields);
  if (!asked.length) return null;
  return (
    <div className="grid grid-cols-2 gap-x-(--space-3) gap-y-(--space-4)">
      {asked.map(({ is, isGone }) => (
        <AskedField
          key={is.field}
          {...{ kind, is, isGone }}
          name={is.field}
          label={is.name}
          value={ownText(draft, is.field)}
          change={(text) => change(is.field, text)}
          // Whatever was wrong with it does not matter any more.
          wrong={isGone ? undefined : wrong[is.field]}
          refuse={(why) => say(is.field, why)}
          readOnly={readOnly || isGone}
        />
      ))}
    </div>
  );
}

const keyboards = { link: "url", number: "decimal", money: "decimal" } as const;

/** One of them, which takes a value as a cell does. */
function AskedField({
  kind,
  is,
  isGone,
  refuse,
  ...line
}: LineProps & { kind: string; is: Field; isGone: boolean; refuse: (why: string) => void }) {
  const source = useSource();
  const { value, change } = line;
  const known = useGoneField(source.records, { kind, column: is.field });
  const gone = known ?? { kind, field: is };
  const hint = isGone && <DeletedField {...{ gone }} text={wordsOf(source, is, value)} />;
  if (isSeveral(is)) return <Several {...line} {...{ is, hint }} />;
  if (is.type === "date")
    return <DayField {...line} {...{ hint }} empty="None" nothing="No date" />;
  if (is.type === "yes_no")
    return <Chosen {...line} {...{ hint }} is={yesOrNo} nothing="Leave empty" />;
  const type = ownType(is);
  if (is.type === "choice" || is.type === "person" || type === "rating")
    return (
      <Chosen
        {...line}
        {...{ is, hint }}
        nothing={is.type === "person" ? "Nobody" : "Leave empty"}
      />
    );
  return (
    <Line
      {...line}
      {...{ hint }}
      inputMode={keyboards[type as keyof typeof keyboards]}
      // It then says what was understood, such as "18,000" for "18k", or why nothing was.
      onBlur={() => {
        if (line.readOnly || !value.trim()) return;
        const read = readValue(is, value);
        if (read === undefined) return refuse(invalid(is, value));
        if (is.type !== "number" && is.type !== "money") return;
        const text = textOf(read);
        const said = amountIn(is, text) ?? wordsOf(source, is, text);
        if (JSON.stringify(readValue(is, said)) === JSON.stringify(read) && said !== value)
          change(said);
      }}
    />
  );
}

/** Several choices, which stand beside each other. */
function Several({
  name,
  label,
  value,
  change,
  wrong,
  hint,
  readOnly,
  is,
}: LineProps & { is: Field }) {
  const id = useId();
  const [isOpen, setOpen] = useState(false);
  return (
    <Labelled {...{ id, label, wrong, hint }}>
      <Popover open={isOpen && !readOnly} onOpenChange={setOpen}>
        <Opener {...{ id, name }} disabled={readOnly} aria-invalid={!!wrong}>
          {value ? (
            <Value is={is} text={value} />
          ) : (
            <span className="truncate text-text-3">None</span>
          )}
        </Opener>
        <PopoverContent aria-label={label} className="w-(--anchor-width) min-w-56">
          <PickMany
            sets
            {...{ is, label }}
            value={linesOf(value)}
            most={is.most ?? 1}
            pick={(all) => change(all.join("\n"))}
          />
        </PopoverContent>
      </Popover>
    </Labelled>
  );
}

import { useRef, useState } from "react";

import { useSource } from "@/features/records/source";
import { LONGEST_NAME } from "@/sync/records/option-name";
import type { SeenOption } from "@/sync/records/types";
import { useUses } from "@/sync/records/use-records";
import { FormName, OptionsEditor } from "./editor";
import { Leaving, type Going } from "./leaving";
import { doubles, freshRow, type Draft, type Row } from "./rows";
import { whyNot, type ListWords } from "./words";

/** The options of a field in its form, which saves all of them together. */
export function FormOptions({
  draft,
  change,
  words,
  disabled,
  removing = [],
  ask,
}: {
  draft: Draft;
  change: (next: (draft: Draft) => Draft) => void;
  words: ListWords;
  disabled: boolean;
  /** Those whose records get another one at the moment. */
  removing?: string[];
  /** Ask what the records of this one get, which the server would not remove without that. */
  ask?: { going: Going; close: () => void } | undefined;
}) {
  const { records } = useSource();
  const box = useRef<HTMLDivElement>(null);
  const isNew = !draft.saw.length;
  const uses = useUses(records, isNew ? [] : words.places);
  /** The line in which they type. Nobody is told of a name before it is finished. */
  const [typing, setTyping] = useState<string>();
  const [asking, setAsking] = useState<Going>();
  const [counting, setCounting] = useState<string>();
  const rows = draft.rows.map((row) =>
    removing.includes(row.id) ? { ...row, removing: true } : row,
  );
  const taken = doubles(draft);
  const going = asking ?? ask?.going;

  const set = (key: string, says: Partial<Row>) =>
    change((now) => ({
      ...now,
      rows: now.rows.map((one) => (one.key === key ? { ...one, ...says } : one)),
    }));
  const drop = ({ id, name, colour }: SeenOption, to?: string) =>
    change((now) => ({
      ...now,
      rows: now.rows.filter((one) => one.id !== id),
      // What was there has a line in the answer, also once it goes.
      ...(now.saw.some((one) => one.id === id) && {
        going: [
          ...now.going.filter((one) => one.id !== id),
          { id, name, colour, ...(to && { to }) },
        ],
      }),
    }));
  async function remove(row: Row) {
    const was = draft.saw.find(({ id }) => id === row.id);
    if (row.isNew || !was) return drop(row);
    setCounting(row.id);
    const found = await records.usesOf(words.places[0]!, row.id);
    setCounting(undefined);
    // Without an answer the server says it when this is saved.
    if (!found?.records) return drop(was);
    setAsking({ option: was, at: rows.indexOf(row), problem: "option_used", ...found });
  }
  const why = (row: Row) => {
    const { key, name, theirs, isGone } = row;
    if (isGone) return "Somebody removed it meanwhile. This adds it again.";
    if (theirs) return `Somebody changed this to ${theirs} meanwhile.`;
    if (typing === key) return undefined;
    if (taken.includes(row.id)) return whyNot({ problem: "option_name_taken" }, words, { name });
    if (name.trim().length > LONGEST_NAME) return whyNot({ problem: "invalid_name" }, words);
    return !row.isNew && !name.trim() ? "Give it a name, or remove it." : undefined;
  };
  const close = () => {
    setAsking(undefined);
    ask?.close();
  };
  return (
    <>
      <OptionsEditor
        {...{ box, disabled, uses }}
        lines={rows}
        label="Options"
        title="Options"
        one="Option"
        addLabel="Add an option"
        hasColours
        leaving={counting}
        place={(_, order) =>
          change((now) => ({
            ...now,
            rows: order.flatMap((key) => now.rows.find((one) => one.key === key) ?? []),
          }))
        }
        recolour={({ key }, colour) => set(key, { colour })}
        add={(at, names, isInstead) => {
          const more = names.map((name, index) => freshRow(rows.length + index, name));
          const empty = isInstead ? rows[at - 1] : undefined;
          change((now) => ({
            ...now,
            rows: empty
              ? now.rows.toSpliced(at - 1, 1, { ...empty, name: names[0]! }, ...more.slice(1))
              : now.rows.toSpliced(at, 0, ...more),
          }));
          return more.at(-1)!.key;
        }}
        remove={(row) => void remove(row)}
        nameField={(row, { next, ...given }) => (
          <FormName
            {...given}
            value={row.name}
            disabled={disabled}
            aria-invalid={!!why(row)}
            aria-describedby={why(row) ? `why-${row.key}` : undefined}
            change={(name) => {
              setTyping(row.key);
              set(row.key, { name });
            }}
            onBlur={() => setTyping(undefined)}
            next={() => {
              setTyping(undefined);
              if (!taken.includes(row.id)) next();
            }}
          />
        )}
        note={(row) =>
          why(row) && (
            <p
              id={`why-${row.key}`}
              role={row.theirs || row.isGone ? "status" : "alert"}
              className="w-full px-1 pb-1 text-pretty wrap-anywhere text-destructive"
            >
              {why(row)}
            </p>
          )
        }
      />
      <Leaving
        {...{ going, words, close }}
        others={rows.filter(
          ({ id, name }) => id !== going?.option.id && name.trim() && !removing.includes(id),
        )}
        canBeEmpty
        remove={(to) => {
          if (going) drop(going.option, to);
          close();
        }}
        finalFocus={() => box.current?.querySelector<HTMLElement>("[data-add]") ?? true}
      />
    </>
  );
}

import { useId, useState } from "react";

import { Alert } from "@/components/form-window";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { inWords } from "@/features/records/changes";
import { useCounts } from "@/features/records/record-mark";
import { useSource } from "@/features/records/source";
import type { RecordsOfPage } from "@/sync/records/records";
import type { Option, OptionRefused } from "@/sync/records/types";
import { useActs } from "@/sync/records/use-records";
import { countOf, whyNot, type ListWords } from "./words";

/** An option that records have, where it stood, and which one they are offered first. */
export type Going = OptionRefused & {
  option: Pick<Option, "id" | "name" | "colour">;
  at: number;
  /** How many of each kind have it, where that can be several. */
  kinds?: [kind: string, count: number][] | undefined;
  /** Why it is still there after they chose. */
  why?: OptionRefused;
};
/** What the records of an option get that say nothing in this field then. */
export const NONE = "none";

/** How many of each kind have an option. Nothing where that is clear, or if nobody answers. */
export async function kindsOf(
  records: RecordsOfPage,
  { places, rest }: ListWords,
  id: string,
  all: number,
): Promise<Going["kinds"]> {
  if (places.length < 2 && !rest) return undefined;
  const found = await Promise.all(places.map((place) => records.usesOf(place, id)));
  const kinds = found.flatMap((one, at): [string, number][] =>
    one ? [[places[at]!.kind, one.records]] : [],
  );
  const counted = kinds.reduce((sum, [, count]) => sum + count, 0);
  const isWhole = kinds.length === places.length && (rest ? counted <= all : counted === all);
  if (!isWhole) return undefined;
  const more: [string, number][] = rest ? [[rest, all - counted]] : [];
  return [...kinds, ...more].filter(([, count]) => count > 0);
}

/** Records do not lose their option without a word: somebody says what they get. */
export function Leaving({
  going,
  finalFocus,
  close,
  isBusy = false,
  ...rest
}: {
  going: Going | undefined;
  others: Pick<Option, "id" | "name" | "colour">[];
  words: ListWords;
  /** The field can say nothing at all. */
  canBeEmpty: boolean;
  /** It is on its way. */
  isBusy?: boolean;
  close: () => void;
  /** `to` is the ID of another one, or "none". */
  remove: (to: string) => void;
  /** What gets the keyboard once this is over. */
  finalFocus: (left: Going) => HTMLElement | boolean;
}) {
  const { records } = useSource();
  const isUnknown = useActs(records).some(
    ({ what, state }) => what.did === "option" && what.what === "removed" && state === "unknown",
  );
  /** While it fades out it says what it said. */
  const [last, setLast] = useState(going);
  if (going && going !== last) setLast(going);
  const mayClose = !isBusy || isUnknown;
  return (
    <AlertDialog open={!!going} onOpenChange={(open) => !open && mayClose && close()}>
      {last && (
        <AlertDialogContent finalFocus={() => finalFocus(last)}>
          <Question key={last.option.id} {...{ isBusy, isUnknown, close, ...rest }} going={last} />
        </AlertDialogContent>
      )}
    </AlertDialog>
  );
}

function Question({
  going: { option, records = 0, trashed = 0, to: first, kinds, why },
  others,
  words,
  canBeEmpty,
  isBusy = false,
  isUnknown,
  close,
  remove,
}: Omit<Parameters<typeof Leaving>[0], "going" | "finalFocus"> & {
  going: Going;
  isUnknown: boolean;
}) {
  const counts = useCounts();
  const choices = [
    ...others.map(({ id, name }) => ({ value: id, label: name })),
    ...(canBeEmpty ? [{ value: NONE, label: "Leave it empty" }] : []),
  ];
  const [chosen, choose] = useState(first ?? "");
  // The one that they chose can be gone meanwhile.
  const to = choices.find(({ value }) => value === chosen) ?? choices[0];
  const id = useId();
  const have = records === 1 ? "has" : "have";
  const all = kinds
    ? inWords(kinds.map(([kind, count]) => counts(kind, count)))
    : countOf(words, records, counts);
  const [only] = kinds ?? words.places.map(({ kind }): [string, number] => [kind, 0]);
  const isOfOne = (kinds?.length ?? (words.rest ? 2 : words.places.length)) === 1;
  // "2 companies" without its number.
  const many = isOfOne && only ? counts(only[0], 2).replace(/^\S+ /, "") : "records";
  const asks = words.asks ?? `Its ${many} get`;
  return (
    <>
      <AlertDialogTitle>Remove {option.name}?</AlertDialogTitle>
      <AlertDialogDescription>
        {trashed && trashed === records
          ? `${all} in the trash ${have} it.`
          : `${all} ${have} it now${trashed ? `, ${trashed.toLocaleString("en")} of them in the trash` : ""}.`}
      </AlertDialogDescription>
      <div className="flex items-center justify-between gap-3 py-(--space-2)">
        <span id={id}>{asks}</span>
        {choices.length < 8 ? (
          <Select
            value={to?.value ?? ""}
            items={choices}
            readOnly={isBusy}
            onValueChange={(next) => next && choose(next)}
          >
            <SelectTrigger aria-labelledby={id} className="max-w-1/2">
              <span className="min-w-0 truncate">
                <SelectValue />
              </span>
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {choices.map(({ value, label }) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        ) : (
          <Combobox
            items={choices}
            value={to?.value ?? ""}
            choose={choose}
            search={`Find another ${words.one}`}
            readOnly={isBusy}
            aria-labelledby={id}
            aria-busy={isBusy}
            className="max-w-1/2"
          />
        )}
      </div>
      {why && !isBusy && <Alert>{whyNot(why, words, { counts })}</Alert>}
      {isBusy && isUnknown && (
        <Alert>Could not confirm that it is removed. This goes on once there is an answer.</Alert>
      )}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          className="max-sm:h-11 max-sm:flex-1"
          disabled={isBusy && !isUnknown}
          onClick={close}
        >
          {isBusy && isUnknown ? "Close" : "Cancel"}
        </Button>
        <Button
          type="button"
          variant="destructive"
          className="max-sm:h-11 max-sm:flex-1"
          disabled={isBusy}
          focusableWhenDisabled
          onClick={() => to && remove(to.value)}
        >
          {isBusy ? "Removing…" : "Remove"}
        </Button>
      </div>
    </>
  );
}

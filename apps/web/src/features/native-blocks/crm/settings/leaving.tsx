import { useId, useState } from "react";

import { Alert } from "@/components/form-window";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useSource } from "@/features/records/source";
import type { Option, OptionRefused } from "@/sync/records/types";
import { useActs } from "@/sync/records/use-records";
import { deals, whyNot, type ListWords } from "./why";

/** An option that records have, where it stood, and which one they are offered first. */
export type Going = OptionRefused & {
  option: Option;
  at: number;
  /** Why it is still there after they chose. */
  why?: OptionRefused;
};

/** Records never lose their option with it: they get another one. */
export function Leaving({
  going,
  finalFocus,
  close,
  isBusy,
  ...rest
}: {
  going: Going | undefined;
  others: Option[];
  words: ListWords;
  /** It is on its way. */
  isBusy: boolean;
  close: () => void;
  remove: (to: Option) => void;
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
  going: { option, records = 0, trashed = 0, to: first, why },
  others,
  words,
  isBusy,
  isUnknown,
  close,
  remove,
}: Omit<Parameters<typeof Leaving>[0], "going" | "finalFocus"> & {
  going: Going;
  isUnknown: boolean;
}) {
  const [chosen, choose] = useState(first ?? others[0]?.id ?? "");
  // The one that they chose can be gone meanwhile.
  const to = others.find(({ id }) => id === chosen) ?? others[0];
  const id = useId();
  const have = records === 1 ? "has" : "have";
  const asks = words.list === "stage" ? "Its deals go to" : `Its deals get the ${words.one}`;
  return (
    <>
      <AlertDialogTitle>Remove {option.name}?</AlertDialogTitle>
      <AlertDialogDescription>
        {trashed && trashed === records
          ? `${deals(records)} in the trash ${have} it.`
          : `${deals(records)} ${have} it now${trashed ? `, ${trashed.toLocaleString("en")} of them in the trash` : ""}.`}
      </AlertDialogDescription>
      <div className="flex items-center justify-between gap-3 py-(--space-2)">
        <span id={id}>{asks}</span>
        <Select
          value={to?.id ?? ""}
          items={others.map(({ id, name }) => ({ value: id, label: name }))}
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
              {others.map((one) => (
                <SelectItem key={one.id} value={one.id}>
                  {one.name}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
      {why && !isBusy && <Alert>{whyNot(why, words)}</Alert>}
      {isBusy && isUnknown && (
        <Alert>Could not confirm that it is removed. This goes on once there is an answer.</Alert>
      )}
      <div className="flex justify-end gap-2">
        <Button
          variant="outline"
          className="max-sm:h-11 max-sm:flex-1"
          disabled={isBusy && !isUnknown}
          onClick={close}
        >
          {isBusy && isUnknown ? "Close" : "Cancel"}
        </Button>
        <Button
          variant="destructive"
          className="max-sm:h-11 max-sm:flex-1"
          disabled={isBusy}
          focusableWhenDisabled
          onClick={() => to && remove(to)}
        >
          {isBusy ? "Removing…" : "Remove"}
        </Button>
      </div>
    </>
  );
}

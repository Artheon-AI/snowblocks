import type { People } from "@/components/person";
import { Button } from "@/components/ui/button";
import { readMoney, sayAmount, type Money, type Refused } from "@/lib/amounts";
import { linesOf } from "@/sync/records/columns";
import type { At, Cell } from "@/sync/records/edits";
import type { Column, FieldType } from "@/sync/records/types";
import { useSource, wordsOf } from "./source";
import { whoIs } from "./who";

/** Whether a cell waits for its person. */
export const needsYou = ({ state }: Cell) =>
  state === "conflict" || state === "refused" || state === "unknown";

/** What is wrong with an amount that somebody typed, by what was read of it. */
export function refusedMoney(currencies: string[], read: Money | Refused) {
  if (read === "too_much") return `${sayAmount("999999999999.99", currencies[0])} is the most.`;
  if (read === "months") return "It can be for 1 to 240 months.";
  if (typeof read !== "string" && read.currency && !currencies.includes(read.currency))
    return `This workspace has amounts in ${new Intl.ListFormat("en-GB").format(currencies)}.`;
  return "Not an amount.";
}
/** What is wrong with a value that the server refused. */
export function invalid(is: FieldType, text = "") {
  switch (is.type) {
    case "text":
      return `This does not fit. ${is.longest.toLocaleString("en")} characters are the most.`;
    case "number":
      return is.whole ? "This is not a whole number." : "This is not a number.";
    case "money":
      return refusedMoney(is.currencies, readMoney(text));
    case "date":
      return "This is not a day.";
    case "email":
      return "This is not an email address.";
    case "phone":
      return "This is not a phone number.";
    case "domain":
      return "This is not the domain of one company.";
    case "website":
      return "This is not a web address.";
    case "profile":
      return "This is not the address of a LinkedIn profile.";
    default:
      return "This cannot be saved. Choose another one.";
  }
}

/** The team took the option away that somebody chose. */
export const removed = (label: string) =>
  `This ${label === "Lost because" ? "reason" : label.toLowerCase()} was removed. Choose another one.`;

/** Why the text of a cell is not saved. */
export function reasonFor(
  { state, problem, by, saved, has, text }: Cell,
  { is, needed, isOne, label, needs }: Column,
  words: (text: string) => string,
  people: People,
  /** What it says to whoever emptied it, if something else is empty too. */
  together?: string,
) {
  if (state === "unknown") return "Could not confirm that this was saved.";
  if (state === "conflict") {
    const [who, what] = [by && whoIs(people, by), isOne ? "removed" : "emptied"];
    if (!saved) return who ? `${who} ${what} this` : `This was ${what}`;
    return who ? `${who} changed this to ${words(saved)}` : `This was changed to ${words(saved)}`;
  }
  switch (problem) {
    case "restored":
      return saved
        ? `The workspace was restored. This is ${words(saved)} again.`
        : "The workspace was restored. This is empty again.";
    case "taken":
      return `${has || "Another record"} has this already.`;
    case "invalid":
      if (!text && together) return together;
      return needed && !text ? `${label} cannot be empty.` : invalid(is, text);
    case "too_many":
      return "This has as many as it can have. Remove one first.";
    case "missing":
      return "This is not there any more.";
    case "removed":
      return removed(label);
    case "nowhere":
      return `A ${label.toLowerCase()} needs a ${needs}.`;
    case "trashed":
      return "This is in the trash.";
    case "erased":
      return "Somebody in this was just erased. Take their name out of your text and save it again.";
    default:
      return "This was not accepted. Check your access and try again.";
  }
}

/** Below a cell whose text is not saved: why, and what they can do about it. */
export function Notice({
  at,
  cell,
  column,
  done,
}: {
  at: At;
  cell: Cell;
  column: Column;
  /** They chose, so the keyboard goes back to where it was. `typing` goes on with their text. */
  done: (typing: boolean) => void;
}) {
  const source = useSource();
  const { records } = source;
  const words = (text: string) =>
    (column.isAll ? linesOf(text) : [text])
      .map((one) => wordsOf(source, column.is, one))
      .join(", ");
  const chooses =
    cell.state === "conflict" || (cell.state === "refused" && cell.problem === "restored");
  const act =
    (what: () => void, typing = false) =>
    () => {
      what();
      done(typing);
    };
  return (
    <div className="flex cursor-default flex-col gap-2 text-sm font-normal whitespace-normal">
      <p role="status" className="text-pretty wrap-anywhere">
        {reasonFor(cell, column, words, source.people, records.together(at))}
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        {cell.state === "unknown" ? (
          <Button
            variant="outline"
            size="sm"
            className="max-sm:h-11"
            onClick={act(records.askAgain)}
          >
            Try again
          </Button>
        ) : (
          <Button
            variant={chooses ? "outline" : "ghost"}
            size="sm"
            className="max-sm:h-11"
            onClick={act(() => records.useSaved(at))}
          >
            {chooses ? "Use saved" : "Discard"}
          </Button>
        )}
        {chooses && (
          <Button
            variant="outline"
            size="sm"
            className="max-sm:h-11"
            onClick={act(() => records.keepMine(at), true)}
          >
            Keep mine
          </Button>
        )}
      </div>
    </div>
  );
}

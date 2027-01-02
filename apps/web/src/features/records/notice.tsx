import type { People } from "@/components/person";
import { Button } from "@/components/ui/button";
import { linesOf } from "@/sync/records/columns";
import type { At, Cell } from "@/sync/records/edits";
import type { Column } from "@/sync/records/types";
import { useGoneField } from "@/sync/records/use-records";
import { small } from "./changes";
import { DeletedField } from "./fields/deleted";
import { invalid, onlyReads, removed, whyNoOption } from "./refused";
import { useRemoved } from "./removed";
import { useSource, wordsOf } from "./source";
import { whoIs } from "./who";

/** Whether a cell waits for its person. */
export const needsYou = ({ state }: Cell) =>
  state === "conflict" || state === "refused" || state === "unknown";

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
    case "only_reads":
      return onlyReads;
    case "removed":
      return removed(label);
    case "nowhere":
      return `A ${small(label)} needs a ${needs}.`;
    case "trashed":
      return "This is in the trash.";
    case "erased":
      return "Somebody in this was just erased. Take their name out of your text and save it again.";
    default:
      if (whyNoOption(problem)) return whyNoOption(problem)!;
      return "This was not accepted. Check your access and try again.";
  }
}

/** Below a cell whose text is not saved: why, and what they can do about it. */
export function Notice(props: NoticeProps) {
  const { at, cell, done } = props;
  const { records } = useSource();
  const words = useWordsOf(props);
  const gone = useGoneField(records, at);
  if (cell.problem !== "field_gone" || !gone) return <Why {...props} words={words} />;
  const discard = () => {
    records.useSaved(at);
    done(false);
  };
  return <DeletedField {...{ gone, discard }} text={words(cell.text)} />;
}
type NoticeProps = {
  at: At;
  cell: Cell;
  column: Column;
  /** The text of the cell in words, where it is not one value. */
  says?: ((text: string) => string) | undefined;
  /** They chose, so the keyboard goes back to where it was. `typing` goes on with their text. */
  done: (typing: boolean) => void;
};
function useWordsOf({ column, says }: NoticeProps) {
  const source = useSource();
  return (
    says ??
    ((text: string) =>
      (column.isAll ? linesOf(text) : [text])
        .map((one) => wordsOf(source, column.is, one))
        .join(", "))
  );
}
function Why({ at, cell, column, words, done }: NoticeProps & { words: (text: string) => string }) {
  const { records, people } = useSource();
  const chooses =
    cell.state === "conflict" || (cell.state === "refused" && cell.problem === "restored");
  const isRemoved = cell.state === "refused" && cell.problem === "removed";
  const gone = useRemoved(isRemoved ? column.is : undefined, cell.text, column.label);
  const act =
    (what: () => void, typing = false) =>
    () => {
      what();
      done(typing);
    };
  return (
    <div className="flex cursor-default flex-col gap-2 text-sm font-normal whitespace-normal">
      <p role="status" className="text-pretty wrap-anywhere">
        {isRemoved ? gone : reasonFor(cell, column, words, people, records.together(at))}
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

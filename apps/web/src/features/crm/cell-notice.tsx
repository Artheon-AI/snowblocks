import { Button } from "@/components/ui/button";
import type { At, Cell } from "@/sync/records/edits";
import type { RecordsOfPage } from "@/sync/records/records";

/** Whether a cell waits for its person. */
export const needsYou = ({ state }: Cell) =>
  state === "conflict" || state === "refused" || state === "unknown";

/** Why the text of a cell is not saved. */
export function reasonFor({ state, problem, who, saved, has }: Cell) {
  if (state === "unknown") return "Could not confirm that this was saved.";
  if (state === "conflict") {
    if (!saved) return who ? `${who} emptied this` : "This was emptied";
    return who ? `${who} changed this to ${saved}` : "This was changed to " + saved;
  }
  switch (problem) {
    case "restored":
      return saved
        ? `The workspace was restored. This is ${saved} again.`
        : "The workspace was restored. This is empty again.";
    case "taken":
      return `${has || "Another contact"} has this already.`;
    case "invalid":
      return "This cannot be saved. Check how it is written.";
    case "missing":
      return "This contact is not there any more.";
    case "trashed":
      return "This contact is in the trash.";
    default:
      return "This was not accepted. Check your access and try again.";
  }
}

/** Below a cell whose text is not saved: why, and what they can do about it. */
export function CellNotice({
  records,
  at,
  cell,
  done,
}: {
  records: RecordsOfPage;
  at: At;
  cell: Cell;
  /** They chose, so the keyboard goes back to where it was. `typing` goes on with their text. */
  done: (typing: boolean) => void;
}) {
  const chooses =
    cell.state === "conflict" || (cell.state === "refused" && cell.problem === "restored");
  const act =
    (what: () => void, typing = false) =>
    () => {
      what();
      done(typing);
    };
  return (
    <div className="flex w-72 max-w-[calc(100vw-2rem)] cursor-default flex-col gap-2 rounded-xl border border-hair-2 bg-popover p-3 text-sm font-normal whitespace-normal shadow-(--sh-toast)">
      <p role="status" className="text-pretty wrap-anywhere">
        {reasonFor(cell)}
      </p>
      <div className="flex justify-end gap-2">
        {cell.state === "unknown" ? (
          <Button variant="outline" size="sm" onClick={act(records.askAgain)}>
            Try again
          </Button>
        ) : (
          <Button
            variant={chooses ? "outline" : "ghost"}
            size="sm"
            onClick={act(() => records.useSaved(at))}
          >
            {chooses ? "Use saved" : "Discard"}
          </Button>
        )}
        {chooses && (
          <Button variant="outline" size="sm" onClick={act(() => records.keepMine(at), true)}>
            Keep mine
          </Button>
        )}
      </div>
    </div>
  );
}

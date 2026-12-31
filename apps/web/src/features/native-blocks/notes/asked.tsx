import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { useSource } from "@/features/records/source";
import type { Choice, Question } from "@/sync/records/together";
import type { NameOf } from "./names";
import { NoteText } from "./note-text";

export function Choose({
  choices,
  choose,
}: {
  choices: Choice[];
  choose: (choice: Choice) => void;
}) {
  const names = { saved: "Use saved", mine: "Keep mine", both: "Keep both" };
  return (
    <div className="flex flex-wrap gap-2">
      {choices.map((choice) => (
        <Button
          key={choice}
          variant="outline"
          size="sm"
          className="max-sm:h-11"
          onClick={() => choose(choice)}
        >
          {names[choice]}
        </Button>
      ))}
    </div>
  );
}
/** What waits for this person, below what it is about. */
export const Asked = ({ about, children }: { about: string; children: ReactNode }) => (
  <div
    role="group"
    aria-label={about}
    className="my-(--space-2) flex cursor-default flex-col gap-2 rounded-lg border border-hair bg-card p-(--space-3) text-sm font-normal whitespace-normal"
  >
    {children}
  </div>
);
/** A line that somebody else changed too. */
export function AskedLine({
  question: { saved, mine },
  nameOf,
  choose,
}: {
  question: Question;
  nameOf: NameOf;
  choose: (choice: Choice) => void;
}) {
  const says =
    saved === undefined
      ? "Somebody else removed this line."
      : mine === undefined
        ? "You removed a line here. Somebody else changed it to:"
        : "Somebody else changed this line to:";
  return (
    <Asked about="Two versions of a line">
      <p role="status" className="text-text-2">
        {says}
      </p>
      {/* Alone it would be the first of its list. */}
      {saved !== undefined && <NoteText text={saved.replace(/^\d{1,2}\. /, "")} nameOf={nameOf} />}
      <Choose
        // Of a line and none there is no both.
        choices={
          saved === undefined || mine === undefined ? ["saved", "mine"] : ["saved", "mine", "both"]
        }
        choose={choose}
      />
    </Asked>
  );
}

/** The database went back to a copy, and nobody but this person knows which text counts. */
export function Restored({ id, nameOf }: { id: string; nameOf: NameOf }) {
  const { writing } = useSource().records;
  const [title, text] = [writing.saved(id, "title"), writing.saved(id, "text")];
  return (
    <Asked about="Two versions of the note">
      <p role="status" className="text-text-2">
        The workspace was restored. The saved note is this one again:
      </p>
      <p className="type-title wrap-anywhere">{title || "Untitled"}</p>
      {text ? <NoteText {...{ text, nameOf }} /> : <p className="text-text-3">Empty</p>}
      <Choose
        choices={["saved", "mine"]}
        choose={(is) => writing.chooseAll(id, is === "saved" ? is : "mine")}
      />
    </Asked>
  );
}

import { Bot } from "lucide-react";

import { OwnMark } from "@/components/own-mark";
import { calledAmong, PersonPicture } from "@/components/person";
import { personIn, useSource } from "@/features/records/source";
import { whoIs } from "@/features/records/who";
import { cn } from "@/lib/utils";

/** Whose task it is: their picture, or an empty round mark. The tooltip has the name. */
export function OwnerOf({ owner }: { owner: string | null | undefined }) {
  const source = useSource();
  const found = owner ? personIn(source, owner) : undefined;
  if (!found)
    return (
      <span
        role="img"
        aria-label="Nobody"
        title="Nobody"
        className="size-5 shrink-0 rounded-full border border-dashed border-hair-3"
      />
    );
  const name = `${calledAmong(source.people, found.person)}${found.left ? " (left)" : ""}`;
  return (
    <span className="flex shrink-0 items-center gap-1.5" title={name}>
      {found.left && (
        <span aria-hidden className="text-xs text-text-3">
          left
        </span>
      )}
      <span role="img" aria-label={name} className={cn("shrink-0", found.left && "opacity-60")}>
        <PersonPicture person={found.person} className="size-5 text-[0.625rem]" />
      </span>
    </span>
  );
}

/** The mark of whoever added a task and is no person: an agent, or Snowblocks itself. */
export function AddedBy({
  by,
  agent,
}: {
  by: string | null | undefined;
  agent: string | null | undefined;
}) {
  const source = useSource();
  if (by && !agent) return null;
  const person = by ? personIn(source, by)?.person : undefined;
  // Who it works for is on its way.
  if (by && !person) return null;
  const name = whoIs(source.people, { person: person ?? null, agent: agent ?? null });
  return (
    <span
      role="img"
      aria-label={`Added by ${name}`}
      title={`Added by ${name}`}
      className="grid size-5 shrink-0 place-items-center rounded-full border border-hair-2 bg-card text-icon"
    >
      {person ? <Bot aria-hidden className="size-3" /> : <OwnMark className="size-2.5" />}
    </span>
  );
}

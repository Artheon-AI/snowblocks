import { useState } from "react";

import { calledAmong, PersonPicture } from "@/components/person";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PickMany } from "@/features/records/picker";
import { personIn, useSource } from "@/features/records/source";
import { Face, whoIs } from "@/features/records/who";
import { cn } from "@/lib/utils";
import { useColumn } from "@/sync/records/use-records";

function useOwner(owner: string | null | undefined) {
  const source = useSource();
  const found = owner ? personIn(source, owner) : undefined;
  const name = found
    ? `${calledAmong(source.people, found.person)}${found.left ? " (left)" : ""}`
    : "Nobody";
  return { found, name };
}

/** Whose task it is: their picture, or an empty round mark. The tooltip has the name. */
export function OwnerOf({
  owner,
  hint,
}: {
  owner: string | null | undefined;
  /** What a press does, for whoever can give it to somebody else. */
  hint?: string;
}) {
  const { found, name } = useOwner(owner);
  const title = hint ? `${hint}, now ${name}` : name;
  if (!found)
    return (
      <span
        role="img"
        aria-label={name}
        title={title}
        className="size-5 shrink-0 rounded-full border border-dashed border-hair-3"
      />
    );
  return (
    <span className="flex shrink-0 items-center gap-1.5" title={title}>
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

/** The same for whoever can give the task to somebody else. */
export function OwnerButton({
  id,
  owner,
  align = "end",
}: {
  id: string;
  owner: string | null | undefined;
  align?: "start" | "end";
}) {
  const { records } = useSource();
  const { name } = useOwner(owner);
  const [isOpen, setOpen] = useState(false);
  const at = { kind: "task", id, column: "owner" };
  const is = useColumn(records, at)?.is;
  if (!is) return <OwnerOf owner={owner} />;
  const now = owner ?? "";
  return (
    <Popover open={isOpen} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label="Assign"
        aria-description={name}
        className="relative rounded-full max-sm:after:absolute max-sm:after:-inset-2.5"
      >
        <OwnerOf owner={owner} hint="Assign" />
      </PopoverTrigger>
      <PopoverContent {...{ align }} aria-label="Owner" className="w-52">
        <PickMany
          sets
          {...{ is }}
          label="Owner"
          value={now ? [now] : []}
          most={2}
          pick={(all) => {
            setOpen(false);
            const next = all.find((one) => one !== now);
            if (next) records.set(at, next);
          }}
        />
      </PopoverContent>
    </Popover>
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
  const entry = { person: person ?? null, agent: agent ?? null };
  const said = `Added by ${whoIs(source.people, entry)}`;
  return (
    <span role="img" aria-label={said} title={said} className="shrink-0">
      <Face entry={entry} />
    </span>
  );
}

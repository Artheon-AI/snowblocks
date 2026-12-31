import { useState } from "react";

import { calledAmong, PersonPicture } from "@/components/person";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PickMany } from "@/features/records/picker";
import { personIn, useSource } from "@/features/records/source";
import { Face, whoIs } from "@/features/records/who";
import { cn } from "@/lib/utils";
import { useColumn } from "@/sync/records/use-records";

/** Whose task it is: their picture, or an empty round mark. The tooltip has the name. */
export function OwnerOf({
  owner,
  isPlain = false,
}: {
  owner: string | null | undefined;
  /** The tooltip is that of the button around it. */
  isPlain?: boolean;
}) {
  const source = useSource();
  const found = owner ? personIn(source, owner) : undefined;
  if (!found)
    return (
      <span
        role="img"
        aria-label="Nobody"
        title={isPlain ? undefined : "Nobody"}
        className="size-5 shrink-0 rounded-full border border-dashed border-hair-3"
      />
    );
  const name = `${calledAmong(source.people, found.person)}${found.left ? " (left)" : ""}`;
  return (
    <span className="flex shrink-0 items-center gap-1.5" title={isPlain ? undefined : name}>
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
export function OwnerButton({ id, owner }: { id: string; owner: string | null | undefined }) {
  const { records } = useSource();
  const [isOpen, setOpen] = useState(false);
  const at = { kind: "task", id, column: "owner" };
  const is = useColumn(records, at)?.is;
  if (!is) return <OwnerOf owner={owner} />;
  const now = owner ?? "";
  return (
    <Popover open={isOpen} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label="Assign"
        title="Assign"
        className="relative rounded-full max-sm:after:absolute max-sm:after:-inset-2.5"
      >
        <OwnerOf owner={owner} isPlain />
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Owner" className="w-52">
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

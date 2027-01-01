import { Dialog } from "@base-ui/react/dialog";
import { useState, useSyncExternalStore } from "react";

import { FormWindow } from "@/components/form-window";
import { Button } from "@/components/ui/button";
import { Scrim } from "@/components/window";
import { LeftNote, NotSaved, waitsFor } from "@/features/native-blocks/notes/not-saved";
import { useSource } from "@/features/records/source";
import { LeftNotes, useLeft, type LeftProps } from "./left-notes";

/**
 * Notes of this person that are not saved and never will be by themselves: somebody has to choose,
 * look through them or take them elsewhere. The ones that only wait for a connection say nothing.
 */
export function WaitingNotes({ open, ...access }: LeftProps & { open: (id: string) => void }) {
  const { writing } = useSource().records;
  const left = useLeft(access);
  const needing = useSyncExternalStore(writing.watchLeft, () => writing.needing());
  const ids = needing ? needing.split(" ") : [];
  const all = [...left, ...ids].join(" ");
  const count = left.length + ids.length;
  const [isOpen, setOpen] = useState(false);
  /** Those that they know of and want to see another time. */
  const [known, setKnown] = useState("");
  const says = count === 1 ? "A note is not saved" : `${String(count)} notes are not saved`;
  return (
    <>
      <div role="status" className="contents">
        {count > 0 && !isOpen && all !== known && (
          <section
            aria-label="Notes that are not saved"
            className="pointer-events-auto flex flex-col gap-2 rounded-xl border border-hair-2 bg-popover p-3 shadow-(--sh-toast)"
          >
            <div className="flex flex-col gap-0.5">
              <p className="font-medium">{says}</p>
              <p className="text-pretty text-text-2">What you wrote is still here.</p>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" className="max-sm:h-11" onClick={() => setKnown(all)}>
                Later
              </Button>
              <Button variant="outline" className="max-sm:h-11" onClick={() => setOpen(true)}>
                Look
              </Button>
            </div>
          </section>
        )}
      </div>
      <Dialog.Root open={isOpen && count > 0} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Scrim />
          <FormWindow title={says} closes className="max-w-lg">
            <div className="flex flex-col">
              {ids.map((id) => (
                <Waiting
                  key={id}
                  id={id}
                  open={() => {
                    setOpen(false);
                    open(id);
                  }}
                />
              ))}
              <LeftNotes keys={left} />
            </div>
          </FormWindow>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

/** One in this workspace. Whoever can still write in it goes there. */
function Waiting({ id, open }: { id: string; open: () => void }) {
  const { records, canEdit } = useSource();
  const { writing } = records;
  const state = useSyncExternalStore(
    (changed) => writing.watch(id, changed),
    () => writing.state(id),
  );
  const [title, text] = ["title", "text"].map((field) => writing.text(id, field) ?? "");
  if (state.isGone || state.problem === "trashed") return <LeftNote id={id} />;
  if (!canEdit)
    return (
      <NotSaved
        about="What you wrote in a note"
        why="You can only read here now."
        texts={{ title: writing.wrote(id, "title"), text: writing.wrote(id, "text") }}
        discard={() => writing.discard(id)}
      />
    );
  return (
    <div className="flex items-center gap-3 border-b border-hair py-(--space-3) last:border-b-0">
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{title || "Untitled"}</p>
        <p className="text-pretty text-text-2">{waitsFor(state, text!)}</p>
      </div>
      <Button variant="outline" size="sm" className="max-sm:h-11" onClick={open}>
        Open
      </Button>
    </div>
  );
}

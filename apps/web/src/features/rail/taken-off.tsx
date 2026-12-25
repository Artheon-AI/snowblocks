import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";

export type TakenOff = {
  id: string;
  /** Missing once the block is on the rail again, or removed from the workspace. */
  name: string | undefined;
  undo: () => void;
  forget: () => void;
};
const LONG_ENOUGH = 10_000;

/** Says that a block is off the rail and offers Undo, for a while. */
export function TakenOffNotice({ taken: { id, name, undo, forget } }: { taken: TakenOff }) {
  /** Whoever points at it or has the keyboard in it is not done with it. */
  const [held, setHeld] = useState({ pointer: false, keyboard: false });
  const isHeld = held.pointer || held.keyboard;
  useEffect(() => {
    if (isHeld) return;
    const timer = setTimeout(forget, LONG_ENOUGH);
    return () => clearTimeout(timer);
    // Another block starts it again, and another function to forget it does not.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [id, isHeld]);
  if (name === undefined) return null;
  return (
    <section
      aria-label="Off your rail"
      onPointerEnter={() => setHeld((now) => ({ ...now, pointer: true }))}
      onPointerLeave={() => setHeld((now) => ({ ...now, pointer: false }))}
      onFocus={() => setHeld((now) => ({ ...now, keyboard: true }))}
      onBlur={() => setHeld((now) => ({ ...now, keyboard: false }))}
      className="pointer-events-auto flex flex-col gap-2 rounded-xl border border-hair-2 bg-popover p-3 shadow-(--sh-toast)"
    >
      <div className="flex flex-col gap-0.5">
        <p className="font-medium wrap-anywhere">{name} is off your rail</p>
        <p className="text-pretty text-text-2">
          Search still finds it, and the plus on your rail puts it back.
        </p>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" className="max-sm:h-11" onClick={forget}>
          Dismiss
        </Button>
        <Button variant="outline" className="max-sm:h-11" onClick={undo}>
          Undo
        </Button>
      </div>
    </section>
  );
}

import { GripVertical } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";

/** The order of a short list, which somebody changes with a grip on each line. */
export function useReorder(ids: string[], place: (id: string, to: number) => void) {
  const list = useRef<HTMLUListElement>(null);
  const [held, hold] = useState<string>();
  const move = (id: string, to: number) => {
    const at = Math.max(0, Math.min(ids.length - 1, to));
    if (ids[at] !== id) place(id, at);
  };
  return { list, held, gripOf: (id: string) => ({ id, ids, list, held, hold, move }) };
}

/** Drags its line to another place. The arrow keys do the same. */
export function Grip({
  name,
  of: { id, ids, list, held, hold, move },
}: {
  name: string;
  of: {
    id: string;
    ids: string[];
    list: RefObject<HTMLUListElement | null>;
    held: string | undefined;
    hold: (id?: string) => void;
    move: (id: string, to: number) => void;
  };
}) {
  function keydown(event: KeyboardEvent) {
    const by = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!by) return;
    event.preventDefault();
    event.stopPropagation();
    move(id, ids.indexOf(id) + by);
  }
  function drag({ clientY }: PointerEvent) {
    if (held !== id) return;
    const to = [...(list.current?.children ?? [])].findIndex((line) => {
      const { top, bottom } = line.getBoundingClientRect();
      return clientY >= top && clientY <= bottom;
    });
    if (to >= 0) move(id, to);
  }
  return (
    <button
      type="button"
      aria-label={`Move ${name} with the arrow keys`}
      title="Drag to move"
      onKeyDown={keydown}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        hold(id);
      }}
      onPointerMove={drag}
      onPointerUp={() => hold()}
      onPointerCancel={() => hold()}
      className="grid h-(--ctl-sm) w-5 shrink-0 cursor-grab touch-none place-items-center rounded-md text-icon hover:text-foreground active:cursor-grabbing max-sm:h-11 max-sm:w-8"
    >
      <GripVertical aria-hidden className="size-3.5" />
    </button>
  );
}

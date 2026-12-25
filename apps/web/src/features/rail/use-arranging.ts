import { useLayoutEffect, useRef, useState } from "react";

import type { WorkspaceBlocks } from "@/features/blocks/use-blocks";
import type { Navigation } from "@/features/tabs/use-navigation";
import { putBack, type Act } from "@/sync/layout";
import { arrangeWith, whereabouts } from "./arrange";
import type { TakenOff } from "./taken-off";

/** What this person does to their own rail, what is said about it, and Undo. */
export function useArranging(list: WorkspaceBlocks, nav: Navigation) {
  /** Where they put something last. It is only said while that is so. */
  const [placed, setPlaced] = useState<{ id: string; words: string | undefined }>();
  const arrange = arrangeWith(list, nav, (id, words) => setPlaced({ id, words }));
  const { rail } = arrange;
  const isThere = placed && whereabouts(rail, list.blocks ?? [], placed.id) === placed.words;

  /** The block that they took off last, until the notice about it goes. */
  const [taken, setTaken] = useState<{ id: string; undo: Act }>();
  const block =
    taken && rail.off.includes(taken.id) && list.blocks?.find((b) => b.block_id === taken.id);
  /** Undo gives the keyboard to the tile, as soon as that is there again. */
  const returning = useRef<string>(undefined);
  useLayoutEffect(() => {
    if (!returning.current) return;
    const tiles = document.querySelectorAll<HTMLElement>(
      `nav [data-drag="${CSS.escape(returning.current)}"]`,
    );
    const tile = Array.from(tiles).find((one) => one.checkVisibility());
    if (!tile) return;
    returning.current = undefined;
    // Someone quick may already be using another control.
    if (!document.activeElement?.closest("a, button, input")) tile.focus();
  });
  const forget = () => setTaken(undefined);
  const notice: TakenOff | undefined = taken && {
    id: taken.id,
    name: block ? block.name : undefined,
    undo() {
      returning.current = taken.id;
      arrange.back(taken.id, taken.undo);
      forget();
    },
    forget,
  };
  return {
    ...arrange,
    takeOff(id: string) {
      setTaken({ id, undo: putBack(rail.entries, id) });
      arrange.takeOff(id);
    },
    /** For whoever cannot see it. */
    said: isThere ? placed.words : undefined,
    notice,
  };
}

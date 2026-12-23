import type { ReactNode } from "react";

import { BlockMark } from "@/components/station/blocks";
import type { Shown } from "@/components/station/pending";
import { places } from "@/components/station/places";
import { blockIn, type Place } from "@/lib/place";

/** How a place is named in a tab and in the phone's list of tabs. */
export function placeLook(
  place: Place,
  blocks: Shown[] | undefined,
): { title: string; icon: ReactNode } {
  const id = blockIn(place);
  if (!id) {
    const { title, icon: Icon } = places[place as keyof typeof places];
    return { title, icon: <Icon aria-hidden /> };
  }
  const block = blocks?.find((b) => b.block_id === id);
  if (block) return { title: block.name, icon: <BlockMark block={block} /> };
  return {
    title: blocks ? "Unavailable block" : "Block",
    icon: <span aria-hidden className="size-4 shrink-0 rounded-xs bg-(--wash-press)" />,
  };
}

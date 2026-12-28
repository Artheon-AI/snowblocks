import { History } from "lucide-react";
import type { ReactNode } from "react";

import { BlockMark } from "@/features/blocks/block-mark";
import { recordKinds } from "@/features/crm/kinds";
import { RecordMark } from "@/features/records/record-mark";
import type { Names } from "@/features/tabs/use-names";
import { blockIn, changesIn, recordIn, type Place } from "@/lib/place";
import type { Shown } from "@/sync/edits";
import { places } from "./places";

/** How a place is named in a tab, in the list of tabs and at the top of a phone. */
export function placeLook(
  place: Place,
  blocks: Shown[] | undefined,
  names: Names,
): { title: string; icon: ReactNode } {
  const record = recordIn(place);
  if (record) {
    const { one } = recordKinds[record.kind];
    const name = names.get(place);
    const isGone = names.has(place) && name === undefined;
    return {
      title: name ?? (isGone ? `Unavailable ${one.toLowerCase()}` : one),
      icon: <RecordMark kind={record.kind} name={name} />,
    };
  }
  if (changesIn(place)) return { title: "Changes", icon: <History aria-hidden /> };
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

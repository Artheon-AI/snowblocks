import { History } from "lucide-react";
import type { ReactNode } from "react";

import crmMark from "@/assets/marks/crm.svg";
import { Mark } from "@/components/mark";
import { BlockMark } from "@/features/blocks/block-mark";
import { recordKinds } from "@/features/native-blocks/crm/kinds";
import { RecordMark } from "@/features/records/record-mark";
import type { Names } from "@/features/tabs/use-names";
import { blockIn, changesIn, pageOf, recordIn, type Place } from "@/lib/place";
import { cn } from "@/lib/utils";
import type { Shown } from "@/sync/edits";
import { crm, places, sectionOf } from "./places";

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
      icon: <RecordMark kind={record.kind} name={name} className="size-4 text-[9px]" />,
    };
  }
  if (changesIn(place)) return { title: "Changes", icon: <History aria-hidden /> };
  const id = blockIn(place);
  if (!id) {
    const { title, icon: Icon } = places[pageOf(place) as keyof typeof places];
    return { title, icon: <Icon aria-hidden /> };
  }
  const block = blocks?.find((b) => b.block_id === id);
  if (block) return { title: block.name, icon: <BlockMark block={block} /> };
  return {
    title: blocks ? "Unavailable block" : "Block",
    icon: <span aria-hidden className="size-4 shrink-0 rounded-xs bg-(--wash-press)" />,
  };
}
/** The sign of the CRM on its tile, in the size of an icon. */
export const CrmIcon = ({ className }: { className?: string }) => (
  <span
    aria-hidden
    data-c="blue"
    className={cn("tile grid size-4 shrink-0 place-items-center rounded-xs", className)}
  >
    <Mark src={crmMark} className="size-2.5" />
  </span>
);
/** The same in a tab, where every page of the CRM has its sign. */
export function tabLook(...[place, blocks, names]: Parameters<typeof placeLook>) {
  const look = placeLook(place, blocks, names);
  return sectionOf(place)?.section === crm ? { ...look, icon: <CrmIcon /> } : look;
}

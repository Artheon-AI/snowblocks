import { Maximize2, PanelRight, PlusSquare } from "lucide-react";

import { MenuItem } from "@/components/menu";
import { useNarrow } from "@/lib/narrow";
import type { RecordKind } from "@/lib/place";
import type { Query } from "@/sync/records/types";
import { useOf } from "@/sync/records/use-records";
import { useSource } from "./source";
import { goneFrom } from "./way";

/**
 * The first lines of every menu of a record: the ways to open it. The one in which it is open
 * already is not offered again.
 */
export function OpenItems({
  kind,
  id,
  from,
  isOpenAs,
}: {
  kind: RecordKind;
  id: string;
  /** The list that somebody can go on through. */
  from?: Query | undefined;
  isOpenAs?: "page" | "peek";
}) {
  const { records, open, beside } = useSource();
  // One in the trash stands only on its page.
  const isGone = useOf(records, id, () => !!goneFrom(records, id));
  const isNarrow = useNarrow();
  return (
    <>
      {isOpenAs !== "page" && (
        <MenuItem onClick={() => open(kind, id, { from })}>
          <Maximize2 aria-hidden /> Open
        </MenuItem>
      )}
      <MenuItem onClick={() => open(kind, id, { separate: true, from })}>
        <PlusSquare aria-hidden /> Open in new tab
      </MenuItem>
      {!isOpenAs && !isNarrow && !isGone && (
        <MenuItem onClick={() => beside(kind, id, { from })}>
          <PanelRight aria-hidden /> Open beside
        </MenuItem>
      )}
    </>
  );
}

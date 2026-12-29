import { Maximize2, PanelRight, PlusSquare } from "lucide-react";

import { MenuItem } from "@/components/menu";
import { useNarrow } from "@/lib/narrow";
import type { RecordKind } from "@/lib/place";
import type { Query } from "@/sync/records/types";
import { useSource } from "./source";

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
  const { open } = useSource();
  const isNarrow = useNarrow();
  return (
    <>
      {isOpenAs !== "page" && (
        <MenuItem onClick={() => open(kind, id, { as: "page", from })}>
          <Maximize2 aria-hidden /> Open
        </MenuItem>
      )}
      <MenuItem onClick={() => open(kind, id, { separate: true, from })}>
        <PlusSquare aria-hidden /> Open in new tab
      </MenuItem>
      {!isOpenAs && !isNarrow && (
        <MenuItem onClick={() => open(kind, id, { as: "side", from })}>
          <PanelRight aria-hidden /> Open beside
        </MenuItem>
      )}
    </>
  );
}

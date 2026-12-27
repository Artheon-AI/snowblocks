// PROTOTYPE ONLY. The first lines of every menu of a record: the ways to open it. They stand in the
// menu of a right press and in one behind three dots alike, with the icons a peek has for the same.
import { Maximize2, PanelRight, PlusSquare } from "lucide-react";

import { openRecord, useDevice } from "../../nav";
import { ContextMenuItem } from "../../ui/context-menu";

export function OpenItems({
  of: ref,
  from,
}: {
  of: string;
  /** Where the record is open already, which is not offered again. */
  from?: "peek" | "page" | "modal";
}) {
  // A phone has no room for two.
  const phone = useDevice() === "phone";
  return (
    <>
      {from !== "page" && (
        <ContextMenuItem onClick={() => openRecord(ref, { force: "page" })}>
          <Maximize2 /> Open
        </ContextMenuItem>
      )}
      <ContextMenuItem onClick={() => openRecord(ref, { newTab: true })}>
        <PlusSquare /> Open in new tab
      </ContextMenuItem>
      {from === undefined && !phone && (
        <ContextMenuItem onClick={() => openRecord(ref, { force: "peek" })}>
          <PanelRight /> Open beside
        </ContextMenuItem>
      )}
    </>
  );
}

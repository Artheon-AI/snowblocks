import { Menu } from "@base-ui/react/menu";
import { Copy, Link2, Maximize2, PanelTop, Trash2 } from "lucide-react";
import { useState } from "react";

import { MenuItem, MenuRule, menuSurface } from "@/components/menu";
import { useSource } from "@/features/records/source";
import { goneFrom } from "@/features/records/way";
import { useInstanceOrigin } from "@/lib/desktop";
import { recordPlace, type RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import type { Query } from "@/sync/records/types";
import { useOf } from "@/sync/records/use-records";

/** The row that a menu is about, and where it opens: at a cell, or where the pointer is. */
export type MenuAt = { id: string; anchor: Element | { getBoundingClientRect: () => DOMRect } };

/** What can be done with one row. */
export function RowMenu({
  kind,
  query,
  at,
  close,
  say,
}: {
  kind: RecordKind;
  /** The list that somebody goes through who opens the record. */
  query: Query;
  /** Missing while it is closed. */
  at: MenuAt | undefined;
  /** The table has the keyboard then. */
  close: () => void;
  /** Something that did not work. */
  say: (what: string) => void;
}) {
  const { records, canEdit, open } = useSource();
  const origin = useInstanceOrigin();
  // It stays the same while the menu fades out.
  const [last, setLast] = useState(at);
  if (at && at !== last) setLast(at);
  const isGone = useOf(records, last?.id ?? "", () => !!last && !!goneFrom(records, last.id));
  if (!last) return null;
  const { id, anchor } = last;
  const link = `${origin}${window.location.pathname}?page=${recordPlace(kind, id)}`;
  const copy = (text: string) =>
    void navigator.clipboard.writeText(text).catch(() => say("Could not copy it."));
  return (
    <Menu.Root open={!!at} onOpenChange={(isOpen) => !isOpen && close()}>
      <Menu.Portal>
        <Menu.Positioner
          anchor={anchor}
          align="start"
          sideOffset={4}
          collisionPadding={8}
          className="z-50"
        >
          <Menu.Popup
            aria-label="Row"
            finalFocus={false}
            className={cn(menuSurface, "outline-none")}
          >
            <MenuItem onClick={() => open(kind, id, { from: query })}>
              <Maximize2 aria-hidden /> Open
            </MenuItem>
            <MenuItem onClick={() => open(kind, id, { from: query, separate: true })}>
              <PanelTop aria-hidden /> Open in new tab
            </MenuItem>
            <MenuRule />
            <MenuItem onClick={() => copy(records.called(id) ?? "")}>
              <Copy aria-hidden /> Copy name
            </MenuItem>
            <MenuItem onClick={() => copy(link)}>
              <Link2 aria-hidden /> Copy link
            </MenuItem>
            {canEdit && !isGone && (
              <>
                <MenuRule />
                <MenuItem onClick={() => records.delete({ kind, id })}>
                  <Trash2 aria-hidden /> Delete
                </MenuItem>
              </>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

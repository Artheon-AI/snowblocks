import { Menu } from "@base-ui/react/menu";
import { Copy, Trash2 } from "lucide-react";
import { useState } from "react";

import { MenuItem, MenuRule, menuSurface } from "@/components/menu";
import { OpenItems } from "@/features/records/open-items";
import { useSource } from "@/features/records/source";
import { goneFrom } from "@/features/records/way";
import type { RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import { MOST_AT_ONCE } from "@/sync/records/acts";
import type { Query } from "@/sync/records/types";
import { useOf } from "@/sync/records/use-records";

/** The rows that a menu is about, and where it opens: at a cell, or where the pointer is. */
export type MenuAt = {
  ids: string[];
  anchor: Element | { getBoundingClientRect: () => DOMRect };
};

/** What can be done with a row, or with all that are ticked. */
export function RowMenu({
  kind,
  many,
  query,
  at,
  close,
  say,
  remove,
}: {
  kind: RecordKind;
  /** What several of them are called. */
  many: string;
  /** The list that somebody goes through who opens the record. */
  query: Query;
  /** Missing while it is closed. */
  at: MenuAt | undefined;
  /** The table has the keyboard then. */
  close: () => void;
  /** Something that did not work. */
  say: (what: string) => void;
  /** Delete several, as one change. */
  remove: (ids: string[]) => void;
}) {
  const { records, canEdit } = useSource();
  // It stays the same while the menu fades out.
  const [last, setLast] = useState(at);
  if (at && at !== last) setLast(at);
  const [id = "", ...others] = last?.ids ?? [];
  const isGone = useOf(records, id, () => !!id && !!goneFrom(records, id));
  if (!last) return null;
  const count = others.length + 1;
  return (
    <Menu.Root open={!!at} onOpenChange={(isOpen) => !isOpen && close()}>
      <Menu.Portal>
        <Menu.Positioner
          anchor={last.anchor}
          align="start"
          sideOffset={4}
          collisionPadding={8}
          className="z-50"
        >
          <Menu.Popup
            aria-label={count > 1 ? "Selected rows" : "Row"}
            finalFocus={false}
            className={cn(menuSurface, "w-52 outline-none")}
          >
            {count === 1 && (
              <>
                <OpenItems {...{ kind, id }} from={query} />
                <MenuRule />
                <MenuItem
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(records.called(id) ?? "")
                      .catch(() => say("Could not copy it."))
                  }
                >
                  <Copy aria-hidden /> Copy name
                </MenuItem>
                {canEdit && !isGone && <MenuRule />}
              </>
            )}
            {canEdit && !isGone && (
              <MenuItem
                tone="danger"
                disabled={count > MOST_AT_ONCE}
                onClick={() => (count > 1 ? remove(last.ids) : records.delete({ kind, id }))}
              >
                <Trash2 aria-hidden /> Delete
                {count > 1 && ` ${count.toLocaleString("en")} ${many.toLowerCase()}`}
              </MenuItem>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

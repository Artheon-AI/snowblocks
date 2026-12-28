import { Dialog } from "@base-ui/react/dialog";
import { Menu } from "@base-ui/react/menu";
import { History, MoreHorizontal } from "lucide-react";
import { useRef, useState } from "react";

import { MenuItem, menuSurface } from "@/components/menu";
import { Close, Scrim, Window } from "@/components/window";
import type { At } from "@/sync/records/edits";
import { useFields } from "@/sync/records/use-records";
import { Activity } from "./activity";
import { partOfEditor } from "./leaving";
import { useSource } from "./source";

/** What can be done with a line in the details, beside changing it. */
export function LineMenu({ at, label }: { at: At; label: string }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Menu.Root>
        <Menu.Trigger
          ref={trigger}
          aria-label={`More about ${label.toLowerCase()}`}
          className="absolute top-[calc(var(--row-h)/2)] right-0 grid size-(--ctl-sm) -translate-y-1/2 place-items-center rounded-md text-icon group-hover/line:opacity-100 hover:bg-(--wash-on) hover:text-foreground focus-visible:opacity-100 data-popup-open:opacity-100 max-sm:top-5.5 max-sm:-right-1 max-sm:size-11 pointer-fine:opacity-0"
        >
          <MoreHorizontal aria-hidden className="size-4" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner align="end" sideOffset={4} collisionPadding={8} className="z-50">
            <Menu.Popup {...partOfEditor} className={menuSurface}>
              <MenuItem onClick={() => setOpen(true)}>
                <History aria-hidden /> History
              </MenuItem>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Scrim />
          <Window finalFocus={trigger} className="max-w-lg [--window-h:32rem]">
            <header className="flex h-(--head-h) shrink-0 items-center justify-between border-b border-hair px-(--space-4)">
              <Dialog.Title className="font-semibold">
                History of {label.toLowerCase()}
              </Dialog.Title>
              <Close label="Close" className="-mr-2" />
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto p-(--space-4)">
              <HistoryOf at={at} restored={() => setOpen(false)} />
            </div>
          </Window>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
function HistoryOf({ at, restored }: { at: At; restored: () => void }) {
  const { records } = useSource();
  const { fields } = useFields(records, at.kind);
  if (!fields) return null;
  const { of, main, fields: own } = records.column(at)!;
  const about = { kind: at.kind, id: at.id, fields: of ? [of, ...(main ? [main] : [])] : own };
  return (
    <Activity
      {...{ about, restored }}
      empty={`This has not changed since the ${at.kind} was added.`}
    />
  );
}

import { Dialog } from "@base-ui/react/dialog";
import { CircleHelp } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { Rail } from "@/features/rail/rail";
import { currentTile, tile } from "@/features/rail/rail-blocks";
import { cn } from "@/lib/utils";
import { help, type Section } from "./places";

/** The rail of a narrow window, with the pages of a section beside it. */
export function PhoneMenu({
  rail,
  here,
  shown,
  show,
  pages,
  finalFocus,
}: {
  rail: ComponentProps<typeof Rail>;
  /** The section of the page that is open. */
  here: Section | undefined;
  /** Whether the list of pages is open. */
  shown: boolean;
  show: (shown: boolean) => void;
  pages: ReactNode;
  finalFocus: () => HTMLElement | null;
}) {
  return (
    <Dialog.Popup
      finalFocus={finalFocus}
      className="window-top fixed inset-y-0 left-0 flex max-w-[calc(100vw-2rem)] bg-frame shadow-(--sh-pop)"
    >
      <Dialog.Title className="sr-only">Navigation</Dialog.Title>
      <div className="flex pt-2">
        <Rail
          {...rail}
          oneTab
          help={
            <button
              type="button"
              aria-label="Help"
              aria-expanded={shown}
              aria-current={here === help ? "page" : undefined}
              className={cn(tile, currentTile)}
              onClick={() => show(!shown)}
            >
              <CircleHelp />
            </button>
          }
        />
      </div>
      {shown && <div className="flex w-60 min-w-0">{pages}</div>}
    </Dialog.Popup>
  );
}

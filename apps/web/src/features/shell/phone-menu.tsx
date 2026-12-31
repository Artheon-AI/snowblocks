import { Dialog } from "@base-ui/react/dialog";
import { CircleHelp } from "lucide-react";
import { useRef, type ComponentProps, type ReactNode } from "react";

import { Rail } from "@/features/rail/rail";
import { currentTile, tile } from "@/features/rail/rail-blocks";
import { cn } from "@/lib/utils";
import { help, type Section } from "./places";

/** The rail of a narrow window, with the pages of a section beside it. */
export function PhoneMenu({
  rail,
  here,
  listed,
  list,
  pages,
  notice,
  finalFocus,
}: {
  rail: ComponentProps<typeof Rail>;
  /** The section of the page that is open. */
  here: Section | undefined;
  /** The section whose pages are listed. */
  listed: Section | undefined;
  list: (section: Section | undefined) => void;
  pages: ReactNode;
  /** About what they just did to the rail, which would be behind this otherwise. */
  notice: ReactNode;
  finalFocus: () => HTMLElement | null;
}) {
  const popup = useRef<HTMLDivElement>(null);
  return (
    <Dialog.Popup
      ref={popup}
      // A window that opened from here has the keyboard already.
      finalFocus={() => {
        const other = document.activeElement?.closest('[role="dialog"]');
        return other && other !== popup.current ? false : finalFocus();
      }}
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
              aria-expanded={listed === help}
              aria-current={here === help ? "page" : undefined}
              className={cn(tile, currentTile)}
              onClick={() => list(listed === help ? undefined : help)}
            >
              <CircleHelp />
            </button>
          }
        />
      </div>
      {listed && <div className="flex w-60 min-w-0">{pages}</div>}
      {notice && <div className="fixed inset-x-2 bottom-2 flex flex-col">{notice}</div>}
    </Dialog.Popup>
  );
}

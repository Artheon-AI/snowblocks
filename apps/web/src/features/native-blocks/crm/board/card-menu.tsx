import { ContextMenu } from "@base-ui/react/context-menu";
import { Menu } from "@base-ui/react/menu";
import { MoreHorizontal } from "lucide-react";
import type { ReactElement, ReactNode, SyntheticEvent } from "react";

import { menuSurface } from "@/components/menu";
import { buttonVariants } from "@/components/ui/button";
import { OpenItems } from "@/features/records/open-items";
import type { RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import type { Query } from "@/sync/records/types";
import { fieldOn } from "@/features/native-blocks/crm/tasks/step-field";
import { ChangeItems } from "./move-menu";

type Of = {
  kind: RecordKind;
  id: string;
  /** The board that somebody goes through who opens it. */
  from: Query;
};
const surface = cn(menuSurface, "w-52 outline-none");
/** The keys go on from the card, whatever opened the menu, or in the line that it opened there. */
const toCard = (id: string) => () => fieldOn(id) ?? document.getElementById(`card-${id}`);

/** What can be done with a card, behind its three dots and under a right press alike. */
const CardItems = ({ kind, id, from }: Of) => (
  <>
    <OpenItems {...{ kind, id, from }} />
    <ChangeItems {...{ kind, id }} />
  </>
);

const stop = (event: SyntheticEvent) => event.stopPropagation();
/** The menu is a part of the card for React, and a press in it is none on the card. */
const apart = { onClick: stop, onContextMenu: stop, onPointerDown: stop, onKeyDown: stop };

/** The three dots of a card. */
export function CardMenu({ name, ...of }: Of & { name: string }) {
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger
        aria-label={`More for ${name}`}
        onClick={stop}
        className={cn(buttonVariants({ variant: "tool", size: "icon-xs" }), "[&_svg]:size-4")}
      >
        <MoreHorizontal aria-hidden />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner
          align="end"
          sideOffset={4}
          collisionPadding={8}
          className="z-50"
          {...apart}
        >
          <Menu.Popup finalFocus={toCard(of.id)} className={surface}>
            <CardItems {...of} />
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/** The same under a right press on the card. */
export function CardContextMenu({
  card,
  children,
  ...of
}: Of & { card: ReactElement; children: ReactNode }) {
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger
        render={card}
        // A finger that rests on a card is about to scroll, and has the button for this.
        onTouchStart={(event) => event.preventBaseUIHandler()}
      >
        {children}
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Positioner collisionPadding={8} className="z-50">
          <ContextMenu.Popup finalFocus={toCard(of.id)} className={surface}>
            <CardItems {...of} />
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

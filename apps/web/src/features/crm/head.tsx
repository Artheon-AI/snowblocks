import { Menu } from "@base-ui/react/menu";
import { Link, MoreHorizontal, SquareArrowOutUpRight, Trash2 } from "lucide-react";
import type { ReactNode } from "react";

import { useCopy } from "@/components/copy";
import { MenuItem, MenuRule, menuSurface } from "@/components/menu";
import { Place } from "@/features/records/place";
import { RecordLink } from "@/features/records/record-link";
import { RecordMark } from "@/features/records/record-mark";
import { useShown, useSource } from "@/features/records/source";
import { useInstanceOrigin } from "@/lib/desktop";
import { recordPlace, type RecordKind } from "@/lib/place";
import { cellOf } from "@/sync/records/columns";
import { useCell, useOf } from "@/sync/records/use-records";
import { recordKinds } from "./kinds";

/** Who or what the page is about. */
export function Head({ kind, id, stepper }: { kind: RecordKind; id: string; stepper: ReactNode }) {
  const { records, canEdit, open } = useSource();
  const name = useOf(records, id, () => records.called(id));
  const page = `${useInstanceOrigin()}${window.location.pathname}?page=${recordPlace(kind, id)}`;
  const { said, copy } = useCopy(page);
  return (
    <div className="flex min-w-0 items-start gap-3">
      <RecordMark {...{ kind, name }} className="size-10 text-base max-sm:size-11" />
      <div className="flex min-w-0 flex-1 flex-col">
        <h2 className="-ml-2 text-lg leading-snug font-semibold sm:text-xl">
          <Place key={id} at={{ kind, id, column: "name" }} label="name" empty="No name" />
        </h2>
        <p className="text-pretty wrap-anywhere text-text-2">
          {kind === "contact" ? <WhatTheyDo id={id} /> : <Domain id={id} />}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {stepper}
        <span role="status" className="text-xs text-text-2 empty:hidden">
          {said}
        </span>
        <Menu.Root>
          <Menu.Trigger
            aria-label={`More for this ${recordKinds[kind].one.toLowerCase()}`}
            className="grid size-(--ctl-sm) place-items-center rounded-md text-icon hover:bg-(--wash-on) hover:text-foreground max-sm:size-11"
          >
            <MoreHorizontal aria-hidden className="size-4" />
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Positioner align="end" sideOffset={4} collisionPadding={8} className="z-50">
              <Menu.Popup className={menuSurface}>
                <MenuItem onClick={copy}>
                  <Link aria-hidden /> Copy link
                </MenuItem>
                <MenuItem onClick={() => open(kind, id, { separate: true })}>
                  <SquareArrowOutUpRight aria-hidden /> Open in new tab
                </MenuItem>
                {canEdit && (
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
      </div>
    </div>
  );
}

/** Such as "Adviser at Berg", where Berg leads to its page. */
function WhatTheyDo({ id }: { id: string }) {
  const { records } = useSource();
  const at = { kind: "contact", id, column: "companies" };
  const company = useShown(records.column(at)!.is, useCell(records, at).text);
  const title = useCell(records, { ...at, column: cellOf.title("companies") }).text;
  if (!company) return "Contact";
  return (
    <>
      {title && `${title} at `}
      <RecordLink kind="company" id={company} />
    </>
  );
}
function Domain({ id }: { id: string }) {
  const { records } = useSource();
  return useCell(records, { kind: "company", id, column: "domains" }).text || "Company";
}

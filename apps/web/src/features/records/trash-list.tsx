import { Menu } from "@base-ui/react/menu";
import { MoreHorizontal, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { MenuItem, menuSurface } from "@/components/menu";
import { Button } from "@/components/ui/button";
import { daysLeft } from "@/lib/dates";
import type { RecordKind } from "@/lib/place";
import type { Query } from "@/sync/records/types";
import { useCell, useFields, useList, useOf } from "@/sync/records/use-records";
import { EraseQuestion, RestoreButton } from "./erase";
import { RecordLines } from "./record-lines";
import { RecordMark } from "./record-mark";
import { NameOf, useRecordLink } from "./record-link";
import { useSource } from "./source";

const inTrash = (kind: RecordKind): Query => ({ kind, trash: true });

/** How many of a kind are in the trash. Nothing while nobody knows, and for none. */
export function TrashCount({ kind }: { kind: RecordKind }) {
  const { count } = useList(useSource().records, inTrash(kind));
  if (!count) return null;
  return (
    <span className="text-xs font-normal text-text-2 tabular-nums">
      {count.toLocaleString("en")}
    </span>
  );
}

type About = {
  kind: RecordKind;
  /** The cell that says more about a record than its name. */
  below: string;
  /** What stays when one is erased. */
  stays: string | undefined;
};

/** What was deleted of a kind, the last one first, with the way back. */
export function TrashList({ many, ...about }: About & { many: string }) {
  const { records } = useSource();
  const { kind } = about;
  const { list, ids, count, failed } = useList(records, inTrash(kind));
  const { fields, failed: hasNoFields } = useFields(records, kind);
  const box = useRef<HTMLDivElement>(null);
  // The row with the button that had the keyboard is gone.
  useEffect(() => {
    if (document.activeElement === document.body) box.current?.focus({ preventScroll: true });
  }, [ids]);
  const isKnown = count !== undefined && !!fields;
  if (!isKnown && (failed || hasNoFields))
    return (
      <div className="flex items-center justify-between gap-2">
        <p role="alert">Could not load the trash</p>
        <Button
          variant="outline"
          size="sm"
          className="max-sm:h-11"
          onClick={() => {
            list.retry();
            if (!fields) void records.learn(kind);
          }}
        >
          Retry
        </Button>
      </div>
    );
  if (!isKnown || !count)
    return (
      <p role="status" className="text-text-2">
        {isKnown ? `No ${many.toLowerCase()} in the trash` : "Loading the trash…"}
      </p>
    );
  return (
    <div ref={box} tabIndex={-1} className="outline-none">
      <RecordLines
        label={`${many} in the trash`}
        {...{ list, ids }}
        length={Math.max(count, ids.length)}
        height="h-(--item-h) max-sm:h-16"
        line={(id) => <Line {...about} id={id} />}
      />
    </div>
  );
}

function Line({ kind, id, below, stays }: About & { id: string }) {
  const { records, canEdit, canErase } = useSource();
  const name = useOf(records, id, () => records.called(id));
  const trashedAt = useOf(records, id, () => records.get(id)?.trashed_at ?? undefined);
  const more = useCell(records, { kind, id, column: below }).text;
  const left = trashedAt && daysLeft(trashedAt);
  return (
    <div className="flex h-full items-center gap-(--space-2) px-(--space-1)">
      <a
        {...useRecordLink(kind, id)}
        className="flex h-full min-w-0 flex-1 items-center gap-(--space-2-5) -outline-offset-2 hover:bg-(--wash-hover)"
      >
        <RecordMark kind={kind} name={name} className="size-7 text-xs" />
        <span className="flex min-w-0 flex-1 flex-col">
          <NameOf id={id} className="truncate font-medium" />
          <span className="truncate text-text-2 max-sm:hidden">
            {name !== undefined && more !== name && more}
          </span>
          <span className="truncate text-text-2 sm:hidden">{left}</span>
        </span>
        <span className="shrink-0 px-(--space-2) text-text-2 tabular-nums max-sm:hidden">
          {left}
        </span>
      </a>
      {canEdit && <RestoreButton {...{ kind, id, name }} />}
      {canErase && <More {...{ kind, id, stays, name }} />}
    </div>
  );
}

function More({
  kind,
  id,
  stays,
  name = "",
}: Omit<About, "below"> & { id: string; name: string | undefined }) {
  const [isAsking, ask] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Menu.Root>
        <Menu.Trigger
          ref={button}
          aria-label={`More for ${name}`}
          className="grid size-(--ctl-sm) shrink-0 place-items-center rounded-md text-icon hover:bg-(--wash-on) hover:text-foreground max-sm:size-11"
        >
          <MoreHorizontal aria-hidden className="size-4" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner align="end" sideOffset={4} collisionPadding={8} className="z-50">
            <Menu.Popup className={menuSurface}>
              <MenuItem onClick={() => ask(true)}>
                <Trash2 aria-hidden /> Erase now
              </MenuItem>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      <EraseQuestion
        {...{ kind, id, stays }}
        isOpen={isAsking}
        close={() => ask(false)}
        opener={button}
      />
    </>
  );
}

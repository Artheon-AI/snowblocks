import { Input } from "@base-ui/react/input";
import { useEffect, useMemo, useRef, useState, type ComponentProps } from "react";

import { field, FormWindow } from "@/components/form-window";
import { Button } from "@/components/ui/button";
import { EraseQuestion, RestoreButton, useErasing } from "@/features/records/erase";
import { NameOf } from "@/features/records/record-link";
import { RecordMark } from "@/features/records/record-mark";
import { useSource } from "@/features/records/source";
import { usePaused } from "@/features/records/table/search";
import { daysLeft, isAlmostErased } from "@/lib/dates";
import { everyKind, type KindName } from "@/lib/kinds";
import { useClock } from "@/lib/today";
import { cn } from "@/lib/utils";
import type { Query } from "@/sync/records/types";
import { useLists, useOf, useShown } from "@/sync/records/use-records";
import { allKinds } from "./kinds";

/** So many stand in the window at once. Whoever looks for another one types its name. */
const MOST = 200;
/** From so many on there is something to find. */
const MANY = 8;

/** The deleted ones of every kind. */
const inTrash = (search = "") =>
  everyKind.map((kind): Query => ({ kind, trash: true, ...(search && { search }) }));
const sum = (lists: { count?: number }[]) => lists.reduce((all, { count = 0 }) => all + count, 0);
/** How much of every kind is in the trash. Nothing until that is known. */
export function useTrashCount() {
  const { records } = useSource();
  const lists = useLists(records, inTrash());
  return lists.some(({ count }) => count === undefined) ? undefined : sum(lists);
}

/** Everything that somebody deleted, for as long as it can be brought back. */
export function TrashWindow({
  close,
  finalFocus,
}: { close: () => void } & Pick<ComponentProps<typeof FormWindow>, "finalFocus">) {
  const { records } = useSource();
  const [text, setText] = useState("");
  const search = usePaused(text.trim());
  const all = useTrashCount();
  const lists = useLists(records, inTrash(search));
  const window = useRef<HTMLDivElement>(null);
  const ids = useMemo(() => lists.flatMap(({ ids }) => ids.slice(0, MOST)), [lists]);
  useShown(records, ids);
  useEffect(() => {
    lists.forEach(({ list }) => void list.reach(MOST));
  }, [lists]);
  const items = useNewest(ids);
  const isKnown = lists.every(({ count }) => count !== undefined);
  const count = sum(lists);
  // The row with the button that had the keyboard is gone.
  useEffect(() => {
    if (document.activeElement === document.body) window.current?.focus({ preventScroll: true });
  }, [items]);
  return (
    <FormWindow title="Trash" isSheet {...{ finalFocus }} initialFocus={window}>
      <div
        ref={window}
        tabIndex={-1}
        className="flex min-h-0 flex-col gap-(--space-4) outline-none"
      >
        {((all !== undefined && all > MANY) || !!text) && (
          <Input
            type="search"
            aria-label="Find in the trash"
            placeholder="Find"
            autoComplete="off"
            value={text}
            onValueChange={setText}
            className={cn(field, "w-full")}
          />
        )}
        {all === 0 ? (
          <p role="status" className="text-text-2">
            Nothing is in the trash.
          </p>
        ) : !isKnown && lists.some(({ failed }) => failed) ? (
          <div className="flex items-center justify-between gap-2">
            <p role="alert">Could not load the trash.</p>
            <Button
              variant="outline"
              size="sm"
              className="max-sm:h-11"
              onClick={() => lists.forEach(({ list }) => list.retry())}
            >
              Retry
            </Button>
          </div>
        ) : !isKnown ? (
          <p role="status" className="text-text-2">
            Loading…
          </p>
        ) : (
          <ul
            aria-label="In the trash"
            className="flex max-h-[60dvh] flex-col divide-y divide-hair overflow-y-auto"
          >
            {items.map(({ kind, id, trashedAt }) => (
              <Line key={id} {...{ kind, id, trashedAt }} leave={close} />
            ))}
            {count > items.length && (
              <li className="py-3 text-text-2">
                {items.length
                  ? `The last ${items.length.toLocaleString("en")} of ${count.toLocaleString("en")}. Find the others by name.`
                  : "Loading…"}
              </li>
            )}
            {count === 0 && (
              <li role="status" className="py-3 text-text-2">
                Nothing found
              </li>
            )}
          </ul>
        )}
      </div>
      <Button className="self-end max-sm:h-11" onClick={close}>
        Done
      </Button>
    </FormWindow>
  );
}

type Item = { kind: KindName; id: string; trashedAt: string };
/** Those of these that are read, the one that was deleted last first. */
function useNewest(ids: string[]) {
  const { records } = useSource();
  const [items, setItems] = useState<Item[]>([]);
  useEffect(() => {
    const read = () => {
      const now = ids.flatMap((id): Item[] => {
        const record = records.get(id);
        return record?.trashed_at
          ? [{ kind: record.kind as KindName, id, trashedAt: record.trashed_at }]
          : [];
      });
      setItems(now.toSorted((a, b) => b.trashedAt.localeCompare(a.trashedAt)).slice(0, MOST));
    };
    read();
    const stops = ids.map((id) => records.watch(id, read));
    return () => stops.forEach((stop) => stop());
  }, [records, ids]);
  return items;
}

function Line({ kind, id, trashedAt, leave }: Item & { leave: () => void }) {
  const { records, canEdit, canErase } = useSource();
  const name = useOf(records, id, () => records.called(id));
  const [isAsking, ask] = useState(false);
  const isErasing = !!useErasing(id);
  const button = useRef<HTMLButtonElement>(null);
  const { one, goes, stays } = allKinds[kind];
  const left = useClock(() => daysLeft(trashedAt));
  return (
    <li className="flex min-h-(--item-h) items-center gap-2.5 py-1.5">
      <RecordMark {...{ kind, name }} className="size-7 text-xs" />
      <span className="flex min-w-0 flex-1 flex-col">
        <NameOf id={id} className="truncate font-medium" />
        <span className="truncate text-text-2">
          {one},{" "}
          <span className={cn("tabular-nums", isAlmostErased(trashedAt) && "text-destructive")}>
            {left.toLowerCase()}
          </span>
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1">
        {canErase && (
          <>
            <Button
              ref={button}
              variant="tool"
              size="sm"
              className="max-sm:h-11"
              aria-label={`Erase ${name ?? "it"} now`}
              aria-disabled={isErasing}
              onClick={() => !isErasing && ask(true)}
            >
              {isErasing ? "Erasing…" : "Erase now"}
            </Button>
            <EraseQuestion
              {...{ kind, id, goes, stays, leave }}
              isOpen={isAsking}
              close={() => ask(false)}
              opener={button}
            />
          </>
        )}
        {canEdit && <RestoreButton {...{ kind, id, name }} />}
      </span>
    </li>
  );
}

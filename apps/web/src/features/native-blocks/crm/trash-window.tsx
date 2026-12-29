import { Input } from "@base-ui/react/input";
import { useEffect, useMemo, useRef, useState, type ComponentProps } from "react";

import { field, FormWindow } from "@/components/form-window";
import { Button } from "@/components/ui/button";
import { EraseQuestion, RestoreButton } from "@/features/records/erase";
import { NameOf } from "@/features/records/record-link";
import { RecordMark } from "@/features/records/record-mark";
import { useSource } from "@/features/records/source";
import { usePaused } from "@/features/records/table/search";
import { daysLeft, isAlmostErased } from "@/lib/dates";
import type { RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import type { Query } from "@/sync/records/types";
import { useList, useOf, useShown } from "@/sync/records/use-records";
import { recordKinds } from "./kinds";

/** So many stand in the window at once. Whoever looks for another one types its name. */
const MOST = 200;
/** From so many on there is something to find. */
const MANY = 8;

const inTrash = (kind: RecordKind, search = ""): Query => ({
  kind,
  trash: true,
  ...(search && { search }),
});
/** How many records of all kinds are in the trash. Nothing until that is known. */
export function useTrashCount() {
  const { records } = useSource();
  const contacts = useList(records, inTrash("contact"));
  const companies = useList(records, inTrash("company"));
  if (contacts.count === undefined || companies.count === undefined) return undefined;
  return contacts.count + companies.count;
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
  const contacts = useList(records, inTrash("contact", search));
  const companies = useList(records, inTrash("company", search));
  const lists = [contacts, companies];
  const window = useRef<HTMLDivElement>(null);
  const ids = useMemo(
    () => [...contacts.ids.slice(0, MOST), ...companies.ids.slice(0, MOST)],
    [contacts.ids, companies.ids],
  );
  useShown(records, ids);
  useEffect(() => {
    void contacts.list.reach(MOST);
    void companies.list.reach(MOST);
  }, [contacts.list, companies.list, ids]);
  const items = useNewest(ids);
  const isKnown = lists.every(({ count }) => count !== undefined);
  const count = (contacts.count ?? 0) + (companies.count ?? 0);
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
            aria-label="Deleted records"
            className="flex max-h-[60dvh] flex-col divide-y divide-hair overflow-y-auto"
          >
            {items.map(({ kind, id, trashedAt }) => (
              <Line key={id} {...{ kind, id, trashedAt }} />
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
      <Button className="self-end max-sm:h-11 max-sm:w-full" onClick={close}>
        Done
      </Button>
    </FormWindow>
  );
}

type Item = { kind: RecordKind; id: string; trashedAt: string };
/** Those of these that are read, the one that was deleted last first. */
function useNewest(ids: string[]) {
  const { records } = useSource();
  const [items, setItems] = useState<Item[]>([]);
  useEffect(() => {
    const read = () => {
      const now = ids.flatMap((id): Item[] => {
        const record = records.get(id);
        return record?.trashed_at
          ? [{ kind: record.kind as RecordKind, id, trashedAt: record.trashed_at }]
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

function Line({ kind, id, trashedAt }: Item) {
  const { records, canEdit, canErase } = useSource();
  const name = useOf(records, id, () => records.called(id));
  const [isAsking, ask] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const { one, stays } = recordKinds[kind];
  return (
    <li className="flex min-h-(--item-h) items-center gap-2.5 py-1.5 max-sm:flex-wrap">
      <RecordMark {...{ kind, name }} className="size-7 text-xs" />
      <span className="flex min-w-0 flex-1 flex-col">
        <NameOf id={id} className="truncate font-medium" />
        <span className="truncate text-text-2">
          {one},{" "}
          <span className={cn("tabular-nums", isAlmostErased(trashedAt) && "text-destructive")}>
            {daysLeft(trashedAt).toLowerCase()}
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
              onClick={() => ask(true)}
            >
              Erase now
            </Button>
            <EraseQuestion
              {...{ kind, id, stays }}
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

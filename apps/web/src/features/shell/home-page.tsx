import { Search } from "lucide-react";
import type { ReactNode } from "react";

import { Keys } from "@/components/keys";
import { type Person } from "@/components/person";
import { Button } from "@/components/ui/button";
import { hostOf, progressNames } from "@/features/blocks/catalog";
import type { WorkspaceBlocks } from "@/features/blocks/use-blocks";
import { recordKinds } from "@/features/native-blocks/crm/kinds";
import type { Navigation } from "@/features/tabs/use-navigation";
import { dayFor, dayLabel } from "@/lib/days";
import { blockIn, recordIn, type Place, type RecordKind } from "@/lib/place";
import { useTodayHere } from "@/lib/today";
import type { RecordsOfPage } from "@/sync/records/records";
import { useOf } from "@/sync/records/use-records";
import { CrmIcon, placeLook } from "./place-look";
import { crm, sectionOf } from "./places";

export function HomePage({
  person,
  name,
  arrived,
  add,
  search,
  recent,
  visited,
  names,
  list,
  pick,
}: {
  person: Person;
  name: string;
  /** Whether they joined or created this workspace just now. */
  arrived: boolean;
  add: () => void;
  search: () => void;
  recent: Navigation["recent"];
  visited: Navigation["visited"];
  names: Navigation["names"];
  list: WorkspaceBlocks;
  pick: Navigation["go"];
}) {
  return (
    <div className="page-scroll @container min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-5 sm:px-8">
        <div className="mx-auto my-auto flex w-full max-w-[36rem] flex-col gap-10 pt-10 pb-[max(12vh,2.5rem)]">
          <div className="flex flex-col items-center gap-8">
            <h2 className="max-w-full text-center text-[calc(var(--fs-display)*0.82)] leading-[1.1] font-(--fw-display) tracking-(--track-display) text-balance wrap-anywhere @xl:text-[length:var(--fs-display)]">
              {arrived ? `Welcome to ${name}, ${person.name}` : `Welcome back, ${person.name}`}
            </h2>
            <button
              type="button"
              onClick={search}
              className="press flex h-13 w-full items-center gap-3 rounded-2xl border border-hair-2 bg-card pr-3.5 pl-4 text-left text-base text-text-3 shadow-(--sh-raise) hover:border-hair-3"
            >
              <Search aria-hidden className="size-[1.125rem] shrink-0 text-icon" />
              <span className="min-w-0 flex-1 truncate">Search {name}</span>
              <span aria-hidden className="flex max-sm:hidden">
                <Keys keys={["mod", "K"]} />
              </span>
            </button>
          </div>
          <Recent {...{ recent, visited, names, list, pick, add }} />
        </div>
      </div>
    </div>
  );
}
/** What kind of record it is, or that somebody deleted it. */
function KindOf({ records, kind, id }: { records: RecordsOfPage; kind: RecordKind; id: string }) {
  const isTrashed = useOf(records, id, () => !!records.get(id)?.trashed_at);
  return isTrashed ? "In the trash" : recordKinds[kind].one;
}
/** What this person opened last here. Each place is described by its own record. */
function Recent({
  recent,
  visited,
  names,
  list,
  pick,
  add,
}: Pick<Parameters<typeof HomePage>[0], "recent" | "visited" | "names" | "list" | "pick" | "add">) {
  const today = useTodayHere();
  const cards = recent.flatMap((place): { place: Place; note: ReactNode }[] => {
    const record = recordIn(place);
    if (record) {
      if (!names.has(place)) return [{ place, note: undefined }];
      if (names.get(place) === undefined) return [];
      return [{ place, note: <KindOf {...record} records={list.records!} /> }];
    }
    const id = blockIn(place);
    if (id === undefined) {
      const section = sectionOf(place)?.section;
      const at = section === crm && visited[place];
      const day = at && dayLabel(dayFor(new Date(at)), today);
      return [{ place, note: [section?.title, day].filter(Boolean).join(" · ") }];
    }
    if (list.gone(id)) return [];
    const block = list.blocks?.find((b) => b.block_id === id);
    return [
      { place, note: block && (block.progress ? progressNames[block.progress] : hostOf(block)) },
    ];
  });
  if (!cards.length)
    return list.blocks?.length !== 0 ? (
      <p className="text-center text-text-3">No recent places yet.</p>
    ) : (
      <div className="flex flex-col items-center gap-3 text-center text-text-2">
        <p>No apps yet.</p>
        <Button variant="outline" className="max-sm:h-11" onClick={add}>
          Add an app
        </Button>
      </div>
    );
  // A block or record that is not in the list yet is still on its way, or could not be read.
  const missing = cards.some((card) => card.note === undefined);
  const known = list.failed ? cards.filter((card) => card.note !== undefined) : cards;
  return (
    <section aria-labelledby="recent" className="flex flex-col gap-2">
      <h3 id="recent" className="px-1 text-xs font-medium text-text-3">
        Recently visited
      </h3>
      {missing && !list.failed && (
        <p role="status" className="sr-only">
          Loading recent places…
        </p>
      )}
      {known.length > 0 && (
        <ul className="grid grid-cols-2 gap-2 @xl:grid-cols-3">
          {known.map(({ place, note }) => {
            if (note === undefined)
              return <li key={place} aria-hidden className="skeleton h-22 rounded-xl" />;
            const { title, icon } = placeLook(place, list.blocks, names);
            const isOfCrm = !recordIn(place) && sectionOf(place)?.section === crm;
            return (
              // Two columns on a phone, so four cards.
              <li key={place} className="nth-[n+5]:@max-xl:hidden">
                <button
                  type="button"
                  onClick={(event) => pick(place, event.metaKey || event.ctrlKey)}
                  className="press flex h-22 w-full flex-col justify-between rounded-xl bg-(--wash) p-3 text-left hover:bg-(--wash-on) [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-icon"
                >
                  {isOfCrm ? <CrmIcon /> : icon}
                  <span className="flex w-full min-w-0 flex-col gap-0.5">
                    <span className="truncate font-medium">{title}</span>
                    <span className="truncate text-xs text-text-2">{note}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {missing && list.failed && (
        <div role="alert" className="flex flex-wrap items-center gap-3 px-1 text-text-2">
          <p>Could not load your recent places.</p>
          <Button
            variant="outline"
            className="max-sm:h-11"
            disabled={list.checking}
            focusableWhenDisabled
            onClick={list.refresh}
          >
            Retry
          </Button>
        </div>
      )}
    </section>
  );
}

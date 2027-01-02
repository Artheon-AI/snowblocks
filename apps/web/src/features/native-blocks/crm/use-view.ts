import { useEffect, useMemo, useRef, useState } from "react";

import { useSay } from "@/features/records/messages";
import { useSource } from "@/features/records/source";
import { askedOf } from "@/features/records/table/chip";
import {
  askedWith,
  isBlank,
  MOST,
  ownOf,
  valuesOf,
  type Filter,
} from "@/features/records/table/condition";
import { tooMany, type Unfinished } from "@/features/records/table/filter";
import type { Shown, TableLayout } from "@/features/records/table/layout";
import { usePaused } from "@/features/records/table/search";
import type { Asked } from "@/features/records/table/views";
import type { Spot } from "@/features/records/way-back";
import { useNarrow } from "@/lib/narrow";
import type { RecordKind } from "@/lib/place";
import type { Query } from "@/sync/records/types";
import { useFields, useLists } from "@/sync/records/use-records";
import { useCrm } from "./around";
import { chosenOf } from "./board/card-shows";
import { filtersOf } from "./deal-views";
import { draftFor } from "./draft";
import { recordKinds } from "./kinds";
import { byName, nameNow, startColumns } from "./tables";
import { useAllFields, useNeeded } from "./use-all-fields";
import { searched } from "@/features/records/table/use-finds";
import { useFind, useKeys } from "@/features/records/use-keys";

export type ViewProps = {
  kind: RecordKind;
  /** Which tab of the page it is, if the page has any. */
  view?: string | undefined;
  /** What this person made of the table or the board. */
  layout: TableLayout | undefined;
  arrange: (change: TableLayout) => void;
  /** What this tab looks for in it. */
  asked: Asked;
  ask: (change: Partial<Asked>) => void;
};

/** What a text asks for, as the same object while it is the same text. */
const useQuery = (text: string) => useMemo(() => JSON.parse(text) as Query, [text]);
const isEqual = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

export type PageProps = {
  /** Where they were in it when they left it. */
  start: Spot | undefined;
  leave: (spot: Spot) => void;
  /** The record of this kind that is open over it. */
  opened: string | undefined;
  /** Missing while nothing is open over it. */
  closePeek: (() => void) | undefined;
  /** Opens the window with what was deleted. */
  trash: () => void;
  /** Go to another tab of the page. */
  showView: (view: string) => void;
};

/**
 * What somebody looks at on the page of a kind, however it is shown: which records, in which order
 * and with which columns, by the view and by what they changed.
 */
export function useView({ kind, view: name, layout = {}, arrange, asked, ask }: ViewProps) {
  const { records } = useSource();
  const { add, follow } = useCrm();
  const say = useSay();
  const isNarrow = useNarrow();
  const { views, board } = recordKinds[kind];
  const view = views?.[name ?? ""];
  // Somebody can add, change or delete one while this is open.
  const { fields = [] } = useFields(records, kind);
  useAllFields(records, useNeeded(records, kind));
  const isBoard = !!board && (layout.board ?? !!view?.isBoard);
  const columnOf = (column: string) => records.column({ kind, column });
  // A field can be gone since, and the name always leads.
  const known = (all: Shown[] = []) =>
    all.map((one) => ({ ...one, name: nameNow(one.name) })).filter(({ name }) => columnOf(name));
  const kept = known(layout.columns);
  const columns = kept[0]?.name === "name" ? kept : known(startColumns(kind, view));
  const fieldsOf = records.cellsOf(kind).map((name) => columnOf(name)!.by);
  const usual = view ? (view.sort ? [view.sort] : []) : [byName];
  const sort = (layout.sort ?? usual).filter(({ field }) => fieldsOf.includes(field));
  const { isAny = false, only } = asked;
  /** What the view asks for until somebody changes it. */
  const ofView = filtersOf(view?.where ?? [], fields);
  const filters = asked.filters ?? ofView;
  // A board has places for what has ended, so it does not say that the view leaves that out.
  const isHidden = (one: Filter) =>
    isBoard && one.field === board && one.is === "is_not" && ofView.some((of) => isEqual(of, one));
  const chips = filters.filter((one) => !isHidden(one));
  const search = usePaused(asked.search);
  /** Nobody goes from cell to cell on a phone or a board, so the search leaves out the rest. */
  const hides = isNarrow || isBoard || only;
  const conditions = usePaused(
    JSON.stringify(askedWith(filters, isAny, (field) => askedOf(records, kind, field))),
  );
  const [first, ...others] = sort;
  // The instance does this by itself, and everyone who opens the table shares that answer. On a
  // board it is another order than none.
  const isUsual =
    !first || (!isBoard && first.field === "name" && !first.descending && !others.length);
  const shown = isBoard
    ? {}
    : { shown: searched(records, kind, columns).map((name) => columnOf(name)!.by) };
  const wanted = JSON.stringify({
    ...{ kind, ...(JSON.parse(conditions) as ReturnType<typeof askedWith>) },
    ...(isBoard && { board: true }),
    ...(!isUsual && { sort }),
    ...(hides && search && { search, ...shown }),
  });
  const query = useQuery(wanted);
  useEffect(() => follow(kind, query, name), [follow, kind, query, name]);

  // Where one of several is enough, a new one needs none of them.
  const told = isAny && ownOf(filters).length > 1 ? {} : valuesOf(filters);
  const canStart = (field: string) =>
    !!askedOf(records, kind, field) && !fields.find((is) => is.field === field)?.made;
  /** What a new one starts with here. */
  const begins = draftFor(
    kind,
    Object.fromEntries(Object.entries(told).filter(([field]) => canStart(field))),
    records,
  );
  const addOne = add ? () => add(kind, begins) : undefined;
  const [wantsSearch, setWantsSearch] = useState<object>();
  const openSearch = () => setWantsSearch({});
  const [isChoosing, choose] = useState(false);
  /** A condition without a value. It is gone once somebody leaves it, or the page. */
  const [unfinished, setUnfinished] = useState<Unfinished & { kind: string }>();
  /** The condition that was added last, until it stands there. */
  const [added, setAdded] = useState<string>();
  const filterButton = useRef<HTMLButtonElement>(null);
  function addFilter(filter: Filter) {
    if (filters.length >= MOST) return say(tooMany);
    if (isBlank(filter)) setUnfinished({ kind, filter, at: chips.length, isNew: true });
    else {
      setAdded(filter.id);
      ask({ filters: [...filters, filter] });
    }
  }
  useKeys({ n: addOne, "/": () => choose(true) });
  useFind(openSearch);
  return {
    ...{
      kind,
      view,
      isBoard,
      isNarrow,
      columns,
      sort,
      arrange,
      asked,
      ask,
      query,
      ofView,
      filters,
    },
    ...{ isAny, search, hides, conditions, begins, addOne, addFilter, wantsSearch, filterButton },
    ...{ isChoosing, choose },
    chips,
    changeChips: (next: Filter[]) => ask({ filters: [...filters.filter(isHidden), ...next] }),
    turned: layout.turned ?? [],
    /** What a card of the board shows, once they chose it. */
    card: chosenOf(layout),
    /** From the first letter of another search on, what is there is that of the last one. */
    isTyping: hides && search !== asked.search,
    /** They look for something else than the view does. */
    isChanged: !isEqual(filters, ofView),
    unfinished: unfinished?.kind === kind ? unfinished : undefined,
    added,
    settle: () => setAdded(undefined),
    setUnfinished: (next: Unfinished | undefined) => setUnfinished(next && { kind, ...next }),
    clearSearch: () => {
      ask({ search: "", only: false });
      openSearch();
    },
    /** Those of the view stay, or it would show what does not belong in it. */
    removeFilters: () => {
      ask({ filters: undefined, isAny: false });
      setTimeout(() => filterButton.current?.focus());
    },
  };
}
export type Looking = ReturnType<typeof useView>;

/** Whether there are none of them at all. What a view asks for can leave out all that there are. */
export function useIsEmpty(
  { kind, ofView, isChanged, hides, search }: Looking,
  /** How many it shows. */
  count: number | undefined,
) {
  const { records } = useSource();
  const isPlain = count === 0 && !isChanged && !(hides && search);
  const [all] = useLists(records, isPlain && ofView.length ? [{ kind }] : []);
  return isPlain && (!ofView.length || all?.count === 0);
}

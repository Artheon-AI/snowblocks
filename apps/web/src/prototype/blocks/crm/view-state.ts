// PROTOTYPE ONLY. Which view each page shows, what was changed in it and not saved yet, and what
// is typed in its search. The header, the toolbar, the page list and the table all read it here.
// The open view stands in the address as `crmView`, so a link leads to it.
import { useMemo, useSyncExternalStore } from "react";

import { store, useProto } from "../../state";
import { setTweak } from "../../tweaks";
import { useCrm, type Data, type PageId, type View } from "./model";
import { viewsOf } from "./schema";

type State = {
  /** The open view, by workspace and page. */
  open: Record<string, string>;
  /** Views as they were changed here, by workspace and view. */
  drafts: Record<string, View>;
  search: Record<string, string>;
};
let state: State = { open: {}, drafts: {}, search: {} };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
};
const useViews = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );

const without = <T>(all: Record<string, T>, key: string) => {
  const { [key]: _gone, ...rest } = all;
  return rest;
};

const SAME: (keyof View)[] = ["filters", "sort", "columns", "calcs", "layout"];
export const changed = (a: View, b: View): boolean =>
  SAME.some((key) => JSON.stringify(a[key]) !== JSON.stringify(b[key]));

export type ViewState = {
  views: View[];
  /** The view as it is saved, and as it stands on the page. */
  saved: View;
  view: View;
  dirty: boolean;
  search: string;
  change: (patch: Partial<View>) => void;
  discard: () => void;
  open: (id: string) => void;
  setSearch: (text: string) => void;
};

const FALLBACK = (page: PageId): View => ({
  id: `${page}-none`,
  page,
  name: "All",
  scope: "everyone",
  layout: "table",
  filters: [],
  sort: [],
  columns: [{ field: "name" }],
  calcs: {},
  order: 0,
});

export function useView(page: PageId): ViewState {
  const data: Data = useCrm();
  const ws = useProto((s) => s.ws);
  const linked = useProto((s) => s.tweaks.crmView);
  const { open, drafts, search } = useViews();
  return useMemo(() => {
    const views = viewsOf(data, page);
    const pick = (id: string | undefined) => views.find((view) => view.id === id);
    const saved = pick(linked) ?? pick(open[`${ws}/${page}`]) ?? views[0] ?? FALLBACK(page);
    const key = `${ws}/${saved.id}`;
    const view = drafts[key] ?? saved;
    return {
      views,
      saved,
      view,
      dirty: changed(view, saved),
      search: search[`${ws}/${page}`] ?? "",
      change: (patch) =>
        set({ drafts: { ...state.drafts, [key]: { ...(state.drafts[key] ?? saved), ...patch } } }),
      discard: () => set({ drafts: without(state.drafts, key) }),
      open: (id) => {
        set({ open: { ...state.open, [`${ws}/${page}`]: id } });
        setTweak("crmView", id === views[0]?.id ? "" : id);
      },
      setSearch: (text) => set({ search: { ...state.search, [`${ws}/${page}`]: text } }),
    };
  }, [data, page, ws, linked, open, drafts, search]);
}

/** Open a page at one of its views, from the page list or from Results. */
export function rememberView(page: PageId, id: string): void {
  set({ open: { ...state.open, [`${store.get().ws}/${page}`]: id } });
  setTweak("crmView", id);
}

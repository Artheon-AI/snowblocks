// PROTOTYPE ONLY. Which view each page shows, what was changed in it and not saved yet, and what
// is typed in its search. The tabs, the toolbar and the table all read it here.
// The open view stands in the address as `crmView`, so a link leads to it.
import { useMemo, useSyncExternalStore } from "react";

import { store, useProto } from "../../state";
import { setTweak } from "../../tweaks";
import { useCrm, type Data, type PageId, type View } from "./model";
import { finished } from "./query";
import { viewsOf } from "./schema";

type State = {
  /** The open view, by workspace and page. */
  open: Record<string, string>;
  /** Views as they were changed here, by workspace and view. */
  drafts: Record<string, View>;
  search: Record<string, string>;
  /** Pages whose search hides what it does not find. */
  only: Record<string, boolean>;
};
let state: State = { open: {}, drafts: {}, search: {}, only: {} };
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

const SAME: (keyof View)[] = [
  "filters",
  "match",
  "sort",
  "columns",
  "calcs",
  "layout",
  "group",
  "card",
];
const said = (view: View, key: keyof View) =>
  JSON.stringify((key === "filters" ? finished(view.filters) : view[key]) ?? null);
/** A filter that asks nothing yet changes nothing. */
export const changed = (a: View, b: View): boolean =>
  SAME.some((key) => said(a, key) !== said(b, key));

export type ViewState = {
  views: View[];
  /** The view as it is saved, and as it stands on the page. */
  saved: View;
  view: View;
  dirty: boolean;
  /** The views, by id, with changes nobody saved yet. */
  unsaved: Set<string>;
  search: string;
  only: boolean;
  change: (patch: Partial<View>) => void;
  discard: () => void;
  open: (id: string) => void;
  setSearch: (text: string) => void;
  setOnly: (only: boolean) => void;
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
  const { open, drafts, search, only } = useViews();
  return useMemo(() => {
    const views = viewsOf(data, page);
    const pick = (id: string | undefined) => views.find((view) => view.id === id);
    const first = pick(data.config.all.first?.[page]) ?? views[0];
    const saved = pick(linked) ?? pick(open[`${ws}/${page}`]) ?? first ?? FALLBACK(page);
    const key = `${ws}/${saved.id}`;
    const view = drafts[key] ?? saved;
    return {
      views,
      saved,
      view,
      dirty: changed(view, saved),
      unsaved: new Set(
        views.flatMap((one) => {
          const draft = drafts[`${ws}/${one.id}`];
          return draft && changed(draft, one) ? [one.id] : [];
        }),
      ),
      search: search[`${ws}/${page}`] ?? "",
      only: only[`${ws}/${page}`] ?? false,
      change: (patch) =>
        set({ drafts: { ...state.drafts, [key]: { ...(state.drafts[key] ?? saved), ...patch } } }),
      discard: () => set({ drafts: without(state.drafts, key) }),
      open: (id) => {
        set({ open: { ...state.open, [`${ws}/${page}`]: id } });
        setTweak("crmView", id === first?.id ? "" : id);
      },
      setSearch: (text) => set({ search: { ...state.search, [`${ws}/${page}`]: text } }),
      setOnly: (on) => set({ only: { ...state.only, [`${ws}/${page}`]: on } }),
    };
  }, [data, page, ws, linked, open, drafts, search, only]);
}

/** Open a view with other filters, as Results does. It can be kept or discarded like any change. */
export function openViewWith(view: View, patch: Partial<View>): void {
  const key = `${store.get().ws}/${view.id}`;
  set({
    drafts: { ...state.drafts, [key]: { ...view, ...patch } },
    search: without(state.search, `${store.get().ws}/${view.page}`),
  });
  rememberView(view.page, view.id);
}

/** Open a page at one of its views, from search or from Results. */
export function rememberView(page: PageId, id: string): void {
  set({ open: { ...state.open, [`${store.get().ws}/${page}`]: id } });
  setTweak("crmView", id);
}

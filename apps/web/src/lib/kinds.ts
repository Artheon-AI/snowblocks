/**
 * What there is for one kind of record: a page with all of them in a table, a page for each one,
 * and a window in which somebody adds one.
 */
type Has = "table" | "page" | "window";

/**
 * Every kind of record, in the order in which people see them, with what there is for it. This is
 * the only place that says so. The menus, the search, the list of pages and the links follow from
 * it, and the types name what a kind needs for each. One without anything is still in the trash, in
 * the history, in what an agent did and in messages, by its name.
 */
const has = {
  company: ["table", "page", "window"],
  contact: ["table", "page", "window"],
  deal: ["table", "page", "window"],
  task: ["window"],
  note: ["window"],
  file: [],
} as const satisfies Record<string, readonly Has[]>;

export type KindName = keyof typeof has;
/** The kinds that have this. */
export type KindWith<What extends Has> = {
  [Kind in KindName]: What extends (typeof has)[Kind][number] ? Kind : never;
}[KindName];

export const everyKind = Object.keys(has) as KindName[];
const doesHave = (kind: string, what: Has) =>
  Object.hasOwn(has, kind) && (has[kind as KindName] as readonly Has[]).includes(what);
export const kindsWith = <What extends Has>(what: What) =>
  everyKind.filter((kind) => doesHave(kind, what)) as KindWith<What>[];
/** Whether each of this kind has a page, so that a link can lead there. */
export const hasPage = (kind: string): kind is KindWith<"page"> => doesHave(kind, "page");

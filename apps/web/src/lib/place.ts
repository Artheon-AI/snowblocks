import { uuid } from "@snowblocks/api-client";

import { kindsWith, type KindWith } from "./kinds";

/** The page with all records of a kind, for every kind that has one, see `lib/kinds.ts`. */
export const recordPages = {
  company: "crm-companies",
  contact: "crm-contacts",
  deal: "crm-deals",
} as const satisfies Record<KindWith<"table">, string>;
/** The kinds of which each record has a page of its own. */
export type RecordKind = KindWith<"page">;
export type RecordsPlace = (typeof recordPages)[RecordKind];
const pages = Object.entries(recordPages) as [RecordKind, RecordsPlace][];
/** The tabs of a page that shows its records in several ways, in their order. */
export const pageViews = {
  "crm-deals": ["pipeline", "open", "renewals", "won", "lost"],
} as const satisfies Partial<Record<RecordsPlace, readonly string[]>>;
type Viewed = keyof typeof pageViews;
export type ViewOf<Page extends Viewed> = (typeof pageViews)[Page][number];
/** One of these tabs has a place of its own. The page alone is the first of them. */
type ViewPlace = { [Page in Viewed]: `${Page}-${ViewOf<Page>}` }[Viewed];
const viewPlaces = new Map<string, { page: RecordsPlace; view: string }>(
  Object.entries(pageViews).flatMap(([page, views]) =>
    views.map((view) => [`${page}-${view}`, { page: page as RecordsPlace, view }] as const),
  ),
);

export type Place =
  | "home"
  | "start"
  | "help"
  | "shortcuts"
  // The CRM is in every workspace, so its pages are always there.
  | RecordsPlace
  | ViewPlace
  | "crm-tasks"
  | "crm-notes"
  | "crm-changes"
  | `crm-changes-${string}`
  | `block-${string}`
  | `record-${RecordKind}-${string}`
  | `record-note-${string}`;
export function isPlace(value: unknown): value is Place {
  return (
    value === "home" ||
    value === "start" ||
    value === "help" ||
    value === "shortcuts" ||
    value === "crm-tasks" ||
    value === "crm-notes" ||
    value === "crm-changes" ||
    pages.some(([, page]) => page === value) ||
    (typeof value === "string" &&
      (viewPlaces.has(value) ||
        (value.startsWith("block-") && uuid.test(value.slice(6))) ||
        !!recordIn(value) ||
        !!noteIn(value) ||
        !!changesIn(value)))
  );
}
/** A block keeps its place when its name or destination changes. */
export const blockPlace = (id: string): Place => `block-${id}`;
export const blockIn = (place: Place) => (place.startsWith("block-") ? place.slice(6) : undefined);
/** A record keeps its place too, whatever it is called. */
export const recordPlace = (kind: RecordKind, id: string): Place => `record-${kind}-${id}`;
const record = new RegExp(`^record-(${kindsWith("page").join("|")})-(.*)$`, "s");
export function recordIn(place: string): { kind: RecordKind; id: string } | undefined {
  const [, kind, id = ""] = record.exec(place) ?? [];
  return kind && uuid.test(id) ? { kind: kind as RecordKind, id } : undefined;
}
/** A note is open on the page with all of them, whoever leads there. */
export const notePlace = (id: string): Place => `record-note-${id}`;
export function noteIn(place: string) {
  const [, id = ""] = /^record-note-(.*)$/s.exec(place) ?? [];
  return uuid.test(id) ? id : undefined;
}
/** Only the pages that show records can have one over them. */
export const isUnderRecords = (place: Place) => /^(crm|record)-/.test(place);
/** The page that a tab of it belongs to. Any other place is one itself. */
export const pageOf = (place: Place): Place =>
  noteIn(place) ? "crm-notes" : (viewPlaces.get(place)?.page ?? place);
/** Which tab of its page it is, if the place says one. */
export const viewIn = (place: Place) => viewPlaces.get(place)?.view;
export const viewPlace = (page: RecordsPlace, view: string) => `${page}-${view}` as Place;
/** The kind of which a page has all records. */
export const listedOn = (place: Place) => pages.find(([, page]) => page === pageOf(place))?.[0];
/** The record that is open beside a page, as far as what an address or a device says can be read. */
export const readPeek = (over: Place, place: unknown): Place | undefined =>
  isUnderRecords(over) && isPlace(place) && recordIn(place) ? place : undefined;
/** One change or one run of the CRM. Without an ID it is everything that changed there. */
export const changesPlace = (id: string): Place => (id ? `crm-changes-${id}` : "crm-changes");
export function changesIn(place: string) {
  const [, id = ""] = /^crm-changes-(.*)$/s.exec(place) ?? [];
  return uuid.test(id) ? id : undefined;
}

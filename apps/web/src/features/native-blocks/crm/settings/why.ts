import { recordKinds } from "@/features/native-blocks/crm/kinds";
import { wordsOfOwn, type ListWords } from "@/features/records/options/words";
import type { RecordKind } from "@/lib/place";
import type { RecordsOfPage } from "@/sync/records/records";

const inOne = (kind: RecordKind, field: string) => ({ places: [{ kind, field }] });
/**
 * The lists that come with the CRM, which only the Owner and Admins change. Another list needs its
 * words here and nothing else.
 */
export const lists = {
  stage: {
    ...{ list: "stage", one: "stage", many: "open stages", ...inOne("deal", "stage") },
    ...{ changed: "a stage", arranged: "the stages", asks: "Its deals go to" },
  },
  lost_because: {
    ...{ list: "lost_because", one: "reason", many: "reasons", ...inOne("deal", "lost_because") },
    ...{ changed: "the reasons for losing", arranged: "the reasons for losing" },
    asks: "Its deals get the reason",
  },
  status: {
    ...{ list: "status", one: "status", many: "statuses", ...inOne("company", "status") },
    // A contact without a company keeps one of its own, which is nowhere else.
    ...{ changed: "a status", arranged: "the statuses", rest: "contact" },
  },
  industry: {
    ...{ list: "industry", one: "industry", many: "industries", ...inOne("company", "industry") },
    ...{ changed: "an industry", arranged: "the industries" },
  },
  source: {
    ...{ list: "source", one: "source", many: "sources" },
    places: ["company", "contact", "deal"].map((kind) => ({ kind, field: "source" })),
    ...{ changed: "a source", arranged: "the sources" },
  },
  type: {
    ...{ list: "type", one: "type", many: "types", ...inOne("deal", "type") },
    ...{ changed: "a type of deal", arranged: "the types of deals" },
  },
  role: {
    ...{ list: "role", one: "role", many: "roles", ...inOne("deal", "contacts.role") },
    ...{ changed: "a role", arranged: "the roles" },
  },
} satisfies Record<string, ListWords>;

/** The words of any list, also of a field that the team added. */
export const wordsOf = (records: RecordsOfPage | undefined, list: string): ListWords =>
  list in lists
    ? lists[list as keyof typeof lists]
    : records && list.includes(".")
      ? wordsOfOwn(records, list)
      : {
          ...{ list, one: "option", many: "options", places: [] },
          changed: "an option",
          arranged: "the options",
        };

/** "6 deals" */
export const counted = (kind: string, count: number) => {
  const { one, many } = recordKinds[kind as RecordKind] ?? { one: "record", many: "records" };
  return `${count.toLocaleString("en")} ${(count === 1 ? one : many).toLowerCase()}`;
};
export const deals = (count: number) => counted("deal", count);

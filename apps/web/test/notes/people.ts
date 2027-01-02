import type { components } from "@snowblocks/api-client";

import { contactFields } from "../native-blocks/crm/contact-fields";
import { kinds } from "@/features/native-blocks/crm/kinds";
import { createRecords } from "@/sync/records/records";
import type { Field, RecordData } from "@/sync/records/types";

type Member = Pick<components["schemas"]["Person"], "name" | "username"> & { account_id: string };
const uuid = (at: number) => `019b7000-1111-7222-8333-${String(at).padStart(12, "0")}`;
/** The one of whom the notes of the test speak. */
export const ines = "019b7000-1111-7222-8333-444455556666";
export const members: Member[] = [
  { name: "Mara Voss", username: "mara", account_id: uuid(1) },
  { name: "Ines Novak", username: "ines", account_id: uuid(2) },
  { name: "Sam Lind", username: "sam", account_id: uuid(3) },
  { name: "Sam Lind", username: "sam2", account_id: uuid(4) },
];
const company = (at: number, name: string) =>
  ({ kind: "company", id: uuid(at), version: 1, name }) as RecordData;
const companies = [
  company(20, "Berg Interiors"),
  company(21, "Halden Robotics"),
  company(22, "Inestor"),
];
const contact = (id: string, name: string, at?: RecordData) =>
  ({
    ...{ kind: "contact", id, version: 1, name },
    ...(at && { companies: [{ id: at.id }], main_company: at.id }),
  }) as unknown as RecordData;
const contacts = [
  contact(ines, "Ines Castell", companies[0]),
  contact(uuid(11), "Ines Castell", companies[1]),
  contact(uuid(12), "Mara Ines Holm"),
];
const deals = [{ kind: "deal", id: uuid(30), version: 1, name: "Berg Interiors" } as RecordData];
const all = { contact: contacts, company: companies, deal: deals };
export const nameOfId = (id: string) =>
  [...contacts, ...companies, ...deals].find((one) => one.id === id)?.name ??
  members.find((one) => one.account_id === id)?.name;

const about = { needed: false, made: false, operators: [] };
const fields: Record<string, Field[]> = {
  contact: contactFields,
  company: [
    { field: "location", name: "Location", ...about, type: "text", longest: 200, lines: false },
  ],
  deal: [{ field: "company", name: "Company", ...about, type: "link", kind: "company" } as Field],
};

/** Records whose answers the test can hold back, or take away. */
export function makeRecords() {
  const server = { holds: false, fails: false, asked: [] as string[], held: [] as (() => void)[] };
  const point = { revision: 5, mark: "five" };
  const nothing = () => Promise.resolve(undefined);
  const named = (name: string, text: string) =>
    text
      .toLowerCase()
      .split(/\s+/)
      .every((word) =>
        name
          .toLowerCase()
          .split(" ")
          .some((part) => part.startsWith(word)),
      );
  const records = createRecords(
    kinds,
    {
      ...{ ids: nothing, hits: nothing, board: nothing, column: nothing, similar: nothing },
      ...{
        change: nothing,
        option: nothing,
        field: nothing,
        put: nothing,
        save: nothing,
        add: nothing,
      },
      ...{
        keepRun: nothing,
        large: nothing,
        job: nothing,
        stopJob: nothing,
        trashedFields: nothing,
        countedFields: nothing,
        mentions: nothing,
        stays: nothing,
        subjects: nothing,
        erase: nothing,
      },
      ...{ history: nothing, run: nothing, undo: nothing, move: nothing },
      fields: (kind) => Promise.resolve(fields[kind] ?? []),
      async list({ kind, named: text = "" }) {
        server.asked.push(`${kind} ${text}`.trim());
        if (server.holds) await new Promise<void>((done) => server.held.push(done));
        if (server.fails) return undefined;
        const first = (one: RecordData) =>
          one.name?.toLowerCase().startsWith(text.toLowerCase().split(" ")[0]!) ? 0 : 1;
        const those = all[kind as keyof typeof all]
          .filter((one) => named(one.name ?? "", text))
          .toSorted((a, b) => first(a) - first(b));
        return {
          ...{ ...point, linked: companies, people: [], records: those },
          ...{ count: those.length, next: null, depends_on: [kind] },
        };
      },
      read: (ids) =>
        Promise.resolve({
          ...{ ...point, linked: companies, people: [] },
          records: [...contacts, ...companies, ...deals].filter(({ id }) => ids.includes(id)),
        }),
    },
    { restored: () => {}, unsaved: () => {} },
  );
  return { records, server };
}

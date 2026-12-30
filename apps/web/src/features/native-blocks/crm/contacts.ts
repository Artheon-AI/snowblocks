import type { Column, EditField, Kind, RecordData } from "@/sync/records/types";

type Contact = RecordData & { first_name?: string; last_name?: string };

const changed = (all: EditField[]) => all.filter(({ saw, want }) => saw !== want);
/**
 * A name is typed as one and saved as two, divided at the first space. A part that was not touched
 * stays as it was, so the first name of "Mary Ann Lee" is not cut when only the last one changes.
 */
function split(name: string, { first_name: first = "", last_name: last = "" }: Contact) {
  if (first && name === first) return [first, ""];
  if (first && name.startsWith(`${first} `)) return [first, name.slice(first.length).trim()];
  if (last && name.endsWith(` ${last}`)) return [name.slice(0, -last.length).trim(), last];
  const [, begin = "", rest = ""] = /^(\S*)\s*(.*)$/s.exec(name)!;
  return [begin, rest];
}
const name: Column = {
  label: "Contact",
  is: { type: "text", longest: 200, lines: false },
  fields: ["first_name", "last_name"],
  ...{ by: "name", asks: "name" },
  read: ({ first_name = "", last_name = "" }: Contact) => `${first_name} ${last_name}`.trim(),
  edit(saw: Contact, want) {
    const [first, last] = split(want.trim(), saw);
    return changed([
      { field: "first_name", saw: saw.first_name ?? null, want: first || null },
      { field: "last_name", saw: saw.last_name ?? null, want: last || null },
    ]);
  },
};

export const contacts: Kind = {
  name: "contact",
  columns: { name },
  labels: { main_email: "Email", main_phone: "Phone", main_company: "Company" },
  beside: "main_company",
  links: ["companies"],
  joins: ["deal"],
  follows: ["deal"],
  workedOut: ["open_deals"],
  aside: (column) =>
    column === "open_deals" ? { hint: "The sum of the open deals they are in" } : undefined,
  borrows: { status: { through: "main_company", kind: "company" } },
};

import type { Column, EditField, Kind, RecordData } from "@/sync/records/types";

type Contact = RecordData & {
  first_name?: string;
  last_name?: string;
  /** The address to write to, which is one of `emails`. */
  main_email?: string;
  emails?: string[];
};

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
  fields: ["first_name", "last_name"],
  read: ({ first_name = "", last_name = "" }: Contact) => `${first_name} ${last_name}`.trim(),
  edit(saw: Contact, want) {
    const [first, last] = split(want.trim(), saw);
    return changed([
      { field: "first_name", saw: saw.first_name ?? null, want: first || null },
      { field: "last_name", saw: saw.last_name ?? null, want: last || null },
    ]);
  },
};

const isSame = (one: string, other: string) => one.toLowerCase() === other.toLowerCase();
/** The main address. An edit puts another one in its place, and leaves the others alone. */
const email: Column = {
  label: "Email",
  fields: ["main_email"],
  read: ({ main_email = "" }: Contact) => main_email,
  edit({ main_email, emails = [] }: Contact, want) {
    const [old, next] = [main_email ?? null, want.trim() || null];
    if (old === next) return [];
    const main = { field: "main_email", saw: old, want: next };
    // Another spelling is the same address.
    if (old && next && isSame(old, next)) return [{ field: "emails", saw: old, want: next }, main];
    const there = next && emails.find((one) => isSame(one, next));
    return [
      ...(old ? [{ field: "emails", saw: old, want: null }] : []),
      ...(next ? [{ field: "emails", saw: there ?? null, want: next }] : []),
      main,
    ];
  },
};

export const contacts: Kind = {
  name: "contact",
  columns: { name, email },
  links: ["companies"],
};

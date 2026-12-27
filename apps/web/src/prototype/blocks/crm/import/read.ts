// PROTOTYPE ONLY. Reading a file or pasted lines, and finding out what each row would do.
import {
  blank,
  recordsOf,
  same,
  type Data,
  type Field,
  type Kind,
  type NewRecord,
  type Rec,
  type Value,
} from "../model";
import { fieldsOf } from "../schema";
import { readValue } from "../values";

export type Sheet = { head: string[]; rows: string[][] };

/** Commas, semicolons or tabs, with quoted cells. */
export function readSheet(text: string): Sheet {
  const [line = ""] = text.split("\n", 1);
  const by = ["\t", ";", ","].find((mark) => line.includes(mark)) ?? ",";
  const rows: string[][] = [[]];
  let cell = "";
  let quoted = false;
  const all = text.replaceAll("\r", "").trimEnd();
  for (let i = 0; i < all.length; i += 1) {
    const char = all[i];
    if (quoted) {
      if (char === '"' && all[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell === "") quoted = true;
    else if (char === by || char === "\n") {
      rows.at(-1)?.push(cell.trim());
      cell = "";
      if (char === "\n") rows.push([]);
    } else cell += char;
  }
  rows.at(-1)?.push(cell.trim());
  const [head = [], ...rest] = rows;
  // "Ines Castell <ines@halden.example>" or bare addresses, one on each line.
  if (!head.some((name) => match(name)) && all.includes("@")) return readPeople(all);
  return { head, rows: rest.filter((row) => row.some(Boolean)) };
}

function readPeople(text: string): Sheet {
  const rows = text.split(/[\n;]+/).flatMap((line) => {
    const email = /[^\s<>,]+@[^\s<>,]+/.exec(line)?.[0] ?? "";
    const name = line
      .replace(email, "")
      .replace(/[<>,"]/g, " ")
      .trim();
    const said = email
      .split("@")[0]
      ?.split(/[._-]/)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1));
    return email || name ? [[name || (said?.join(" ") ?? ""), email]] : [];
  });
  return { head: ["Name", "Email"], rows };
}

const WORDS: Record<string, string> = {
  "full name": "name",
  "company name": "name",
  organisation: "company",
  organization: "company",
  account: "company",
  website: "domain",
  domain: "domain",
  url: "domain",
  "e-mail": "email",
  mail: "email",
  "email address": "email",
  telephone: "phone",
  mobile: "phone",
  role: "title",
  position: "title",
  "job title": "title",
  size: "employees",
  staff: "employees",
  city: "place",
  location: "place",
  sector: "industry",
  amount: "value",
  name: "name",
};
const match = (name: string) =>
  WORDS[name.toLowerCase()] ??
  (/^(email|phone|title|industry|employees|company|status|deal|value)$/i.test(name)
    ? name.toLowerCase()
    : undefined);

/** The field for each column, or nothing. */
export function guess(data: Data, kind: Kind, head: string[]): (string | null)[] {
  const fields = importable(data, kind);
  const taken = new Set<string>();
  return head.map((name) => {
    const said = name.toLowerCase();
    const found =
      fields.find((field) => field.name.toLowerCase() === said) ??
      fields.find((field) => field.id === match(name));
    if (!found || taken.has(found.id)) return null;
    taken.add(found.id);
    return found.id;
  });
}
export const importable = (data: Data, kind: Kind): Field[] =>
  fieldsOf(data, kind).filter(
    (field) =>
      !field.computed && !["contacts", "lostReason", "tryAgain", "pausedUntil"].includes(field.id),
  );

export type Plan = {
  made: NewRecord[];
  changed: { ref: string; name: string; values: Record<string, Value> }[];
  same: string[];
  failed: { row: number; text: string }[];
};

/** An email makes a contact the same one, a website a company. Otherwise its name does. */
export function planOf(
  data: Data,
  kind: Kind,
  sheet: Sheet,
  columns: (string | null)[],
  overwrite: boolean,
): Plan {
  const plan: Plan = { made: [], changed: [], same: [], failed: [] };
  const there = recordsOf(data, kind);
  const key = kind === "person" ? "email" : "domain";
  const byKey = new Map<string, Rec>();
  const byName = new Map<string, Rec>();
  for (const rec of there) {
    const own = rec.values[key];
    if (typeof own === "string" && own) byKey.set(own.toLowerCase(), rec);
    byName.set(rec.name.toLowerCase(), rec);
  }
  const companies = new Map(
    recordsOf(data, "company").map((rec) => [rec.name.toLowerCase(), rec.ref]),
  );
  const fields = fieldsOf(data, kind);
  const seen = new Set<string>();
  sheet.rows.forEach((row, index) => {
    const values: Record<string, Value> = {};
    let name = "";
    let wrong = "";
    columns.forEach((id, at) => {
      const text = row[at]?.trim() ?? "";
      const field = fields.find((one) => one.id === id);
      if (!field || !text) return;
      if (field.id === "name") name = text;
      else if (field.type === "record")
        values[field.id] = companies.get(text.toLowerCase()) ?? null;
      else if (field.options) {
        const option = field.options.find((one) => one.name.toLowerCase() === text.toLowerCase());
        if (option) values[field.id] = option.id;
      } else if (field.type !== "user") {
        const read = readValue(
          field,
          field.id === "domain" ? text.replace(/^https?:\/\/(www\.)?|\/$/g, "") : text,
        );
        if (read === undefined) wrong = `${field.name} “${text}” cannot be read`;
        else values[field.id] = read;
      }
    });
    const own = String(values[key] ?? "").toLowerCase();
    const id = own || name.toLowerCase();
    if (!name && !own) wrong = "It has no name";
    if (wrong) return plan.failed.push({ row: index + 2, text: wrong });
    if (seen.has(id)) return plan.same.push(name || own);
    seen.add(id);
    const found =
      (own ? byKey.get(own) : undefined) ??
      (own && kind === "person" ? undefined : byName.get(name.toLowerCase()));
    if (!found)
      return plan.made.push({
        kind,
        name: name || own,
        values: { ...values, source: values.source ?? "Import" },
      });
    const fresh = Object.fromEntries(
      Object.entries(values).filter(([field, value]) => {
        const now = found.values[field];
        return !blank(value) && !same(now, value) && (overwrite || blank(now));
      }),
    );
    return Object.keys(fresh).length > 0
      ? plan.changed.push({ ref: found.ref, name: found.name, values: fresh })
      : plan.same.push(found.name);
  });
  return plan;
}

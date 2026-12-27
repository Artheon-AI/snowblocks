// PROTOTYPE ONLY. Names somebody pastes on their first visit: one a line, with an email address, a
// company, both or neither.
import { emailsOf } from "../many";
import { recordsOf, type Data, type NewRecord } from "../model";

export type Person = { name: string; email: string; company: string; domain: string };

const EMAIL = /[^\s<>,;"]+@[^\s<>,;"]+\.[^\s<>,;"]+/;
/** Addresses that say nothing about where somebody works. */
const PRIVATE = /^(gmail|outlook|hotmail|yahoo|icloud|proton|me)\./;
const title = (text: string) =>
  text
    .split(/[\s._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");

export function readNames(text: string): Person[] {
  const seen = new Set<string>();
  return text.split(/\n+/).flatMap((line): Person[] => {
    const email = EMAIL.exec(line)?.[0]?.toLowerCase() ?? "";
    const [first = "", second = ""] = line
      .replace(EMAIL, "")
      .split(/[,;\t]|\s[-–]\s/)
      .map((part) => part.replace(/[<>"]/g, " ").trim())
      .filter(Boolean);
    // The first line of a spreadsheet names its columns.
    if (!email && /^(full |first )?name$/i.test(first)) return [];
    const [user = "", at = ""] = email.split("@");
    const name = first || title(user);
    const domain = at && !PRIVATE.test(at) ? at : "";
    const id = email || name.toLowerCase();
    if (!name || seen.has(id)) return [];
    seen.add(id);
    return [{ name, email, company: second || title(domain.split(".").at(-2) ?? ""), domain }];
  });
}

/** What has to be made for them, without those who are there already. */
export function recordsFor(data: Data, people: Person[]): NewRecord[] {
  const companies = recordsOf(data, "company");
  const emails = new Set(recordsOf(data, "person").flatMap(emailsOf));
  const made: NewRecord[] = [];
  const places = new Map<string, string>();
  for (const { name, email, company, domain } of people) {
    if (email && emails.has(email)) continue;
    const key = domain || company.toLowerCase();
    let ref = places.get(key);
    if (company && !ref) {
      const there = companies.find(
        (rec) =>
          (domain && rec.values.domain === domain) ||
          rec.name.toLowerCase() === company.toLowerCase(),
      );
      ref = there?.ref ?? `#${String(made.length)}`;
      if (!there) made.push({ kind: "company", name: company, values: domain ? { domain } : {} });
      places.set(key, ref);
    }
    made.push({
      kind: "person",
      name,
      values: { ...(email ? { email } : {}), ...(ref ? { company: ref } : {}) },
    });
  }
  return made;
}

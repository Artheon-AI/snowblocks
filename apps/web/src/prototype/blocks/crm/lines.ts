// PROTOTYPE ONLY. Pasted lines as records. Each line may hold a name, an email address, a website, a
// company and an amount in any order, because what a value looks like says which it is.
import { twinOf } from "./duplicates";
import { recordsOf, type Data, type Kind, type NewRecord, type Rec, type Value } from "./model";
import { companyDomain, domainIn, emailIn, nameOfDomain, nameOfEmail, plainName } from "./naming";

export type ReadLine = {
  name: string;
  /** An email address, a website or an amount. */
  detail: string;
  company: string;
  domain: string;
  values: Record<string, Value>;
  there?: Rec;
  /** Why it is not added: the same as a line above it, or an address that is not one. */
  not?: "Twice" | "Cannot be read" | undefined;
};

const AMOUNT = /^[^\d\s]{0,3}\s?\d[\d\s.,]*k?\s?[^\d\s]{0,3}$/;
const HEAD = /^(full |first |company |deal )?(name|company|contact|deal|email|e-mail|website)$/i;

export function readLines(data: Data, kind: Kind, text: string): ReadLine[] {
  const seen = new Set<string>();
  return text.split(/\r?\n/).flatMap((line, index): ReadLine[] => {
    if (!line.trim()) return [];
    const parts = line
      .split(line.includes("\t") ? "\t" : /[,;]/)
      .map((part) => part.replace(/["]/g, "").trim())
      .filter(Boolean);
    if (index === 0 && parts.some((part) => HEAD.test(part))) return [];
    let email = "";
    let domain = "";
    let amount: number | undefined;
    const words: string[] = [];
    for (const part of parts) {
      const mail = emailIn(part);
      const site = domainIn(part);
      if (mail) {
        email = mail;
        const rest = part.replace(new RegExp(mail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), "");
        const said = rest.replace(/[<>()]/g, " ").trim();
        if (said) words.push(said);
      } else if (site) domain = site;
      else if (kind === "deal" && AMOUNT.test(part))
        amount =
          Number(part.replace(/[^\d.]/g, "")) * (/k\s?[^\d]*$/i.test(part) ? 1000 : 1) || undefined;
      else words.push(part);
    }
    const [first = "", second = ""] = words;
    if (kind === "company") {
      const site = domain || (email && companyDomain(email)) || "";
      const name = first || nameOfDomain(site);
      if (!name) return [];
      return [entry(name, site, "", site, site ? { domain: site } : {})];
    }
    if (kind === "deal") {
      const value = amount === undefined ? {} : { value: { once: amount, monthly: 0, months: 12 } };
      return first
        ? [entry(first, amount ? amount.toLocaleString("en-GB") : "", second, "", value)]
        : [];
    }
    const site = domain || (email && companyDomain(email)) || "";
    const name = first || nameOfEmail(email);
    return name
      ? [entry(name, email, second || nameOfDomain(site), site, email ? { email } : {})]
      : [];
  });

  function entry(
    name: string,
    detail: string,
    company: string,
    domain: string,
    values: Record<string, Value>,
  ): ReadLine {
    const key = (kind === "deal" ? `${name}@${company}` : detail || name).toLowerCase();
    const again = seen.has(key);
    seen.add(key);
    const there = twinOf(data, kind, name, values)?.rec;
    const not = again ? "Twice" : name.includes("@") ? "Cannot be read" : undefined;
    return { name, detail, company, domain, values, ...(there ? { there } : {}), not };
  }
}

/** What has to be made for them, new companies included, and those who are there already. */
export function planLines(
  data: Data,
  kind: Kind,
  lines: ReadLine[],
): { records: NewRecord[]; refs: string[]; companies: number } {
  const known = recordsOf(data, "company");
  const byName = new Map(known.map((rec) => [plainName(rec.name), rec.ref]));
  const byDomain = new Map(known.map((rec) => [String(rec.values.domain ?? ""), rec.ref]));
  const records: NewRecord[] = [];
  const refs: string[] = [];
  let companies = 0;
  for (const line of lines) {
    if (line.not) continue;
    if (line.there) {
      refs.push(line.there.ref);
      continue;
    }
    let company: string | undefined;
    if (kind !== "company" && line.company) {
      const plain = plainName(line.company);
      company = (line.domain && byDomain.get(line.domain)) || byName.get(plain);
      if (!company) {
        company = `#${String(records.length)}`;
        records.push({
          kind: "company",
          name: line.company,
          values: line.domain ? { domain: line.domain } : {},
        });
        companies += 1;
        byName.set(plain, company);
        if (line.domain) byDomain.set(line.domain, company);
      }
    }
    refs.push(`#${String(records.length)}`);
    records.push({
      kind,
      name: line.name,
      values: { ...line.values, ...(company ? { company } : {}) },
    });
  }
  return { records, refs, companies };
}

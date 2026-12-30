/** A word that stands in an address, as a name is written. */
const inTitle = (words: string) =>
  words
    .split(/[\s._-]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");

/** Parts of an ending that businesses in one country share. The server has the same ones. */
const shared = /^(ac|com?|edu|gov?|gv|net?|org?|plc)$/;
/** Mailboxes that belong to a job, so their address names nobody. */
const jobs =
  /^(admin|accounts?|billing|careers|contact|enquir(y|ies)|hello|help|hi|info|invoices?|jobs|mail|marketing|no-?reply|office|orders|post|press|sales|service|support|team|webmaster)$/;

/** The host of a website in any form that somebody pastes. Nothing if it is none. */
export function domainIn(text: string): string | undefined {
  const host = text
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[/?#].*$/, "")
    .replace(/:\d+$/, "");
  return /^[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)*\.\p{L}{2,}$/u.test(host) ? host : undefined;
}
/** The first email address in a text. */
export const emailIn = (text: string): string | undefined =>
  /[^\s<>,;"@]+@[^\s<>,;"@]+\.[^\s<>,;"@]+/.exec(text)?.[0];

/** What the server calls a company by its domain: "halden-robotics.example" is Halden Robotics. */
export function nameOfDomain(domain: string): string {
  const labels = domain.split(".");
  const last = labels.pop()!;
  if (last.length === 2 && labels.length > 1 && shared.test(labels.at(-1)!)) labels.pop();
  return inTitle(labels.at(-1) ?? last);
}
/** Who writes from an address: "ines.castell@…" is Ines Castell. Empty when it names nobody. */
export function nameOfEmail(email: string): string {
  const box = email.split("@")[0]!.replace(/\+.*$/, "").replace(/\d+/g, "");
  return jobs.test(box.toLowerCase()) ? "" : inTitle(box);
}

/** What one typed line says about a new record: its name, and what stands beside it. */
export type Read = { name: string; email?: string; website?: string };
/** A company says its name or its website. */
export function readCompany(line: string): Read | undefined {
  const said = line.trim();
  const domain = domainIn(said);
  if (domain) return { name: nameOfDomain(domain), website: said };
  return said ? { name: said } : undefined;
}
/** A contact says a name, an address or both. */
export function readContact(line: string): Read | undefined {
  const said = line.trim();
  if (!said) return undefined;
  const email = emailIn(said);
  if (!email) return { name: said };
  // As a mail program copies it: "Ines Castell <ines@…>".
  const beside = said
    .replace(email, "")
    .replace(/[<>,;"]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return { name: beside || nameOfEmail(email), email };
}

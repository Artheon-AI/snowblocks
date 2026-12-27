// PROTOTYPE ONLY. Names out of addresses: "halden-robotics.example" is Halden Robotics, and
// "ines.castell@…" is Ines Castell. So one line is often enough for a new record.

const title = (words: string) =>
  words
    .split(/[\s._-]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");

/** The address of a website in any form somebody pastes, or nothing. */
export function domainIn(text: string): string | undefined {
  const said = text
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[/?#].*$/, "");
  return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(said) ? said : undefined;
}
export const emailIn = (text: string): string | undefined =>
  /[^\s<>,;"]+@[^\s<>,;"]+\.[^\s<>,;"]+/.exec(text)?.[0]?.toLowerCase();

export const nameOfDomain = (domain: string): string => title(domain.split(".")[0] ?? "");
export const nameOfEmail = (email: string): string =>
  title((email.split("@")[0] ?? "").replace(/\+.*$/, "").replace(/\d+/g, ""));

/** Mailboxes of private people say nothing about a company. */
const PRIVATE =
  /^(gmail|googlemail|outlook|hotmail|live|icloud|me|yahoo|proton|protonmail|gmx|web|aol|seznam|mail)\./;
/** The website of the company somebody writes from. */
export function companyDomain(email: string): string | undefined {
  const domain = email.split("@")[1];
  return domain && !PRIVATE.test(domain) ? domainIn(domain) : undefined;
}

/** "Halden Robotics B.V." and "halden robotics" are one company. */
export const plainName = (name: string): string =>
  name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[.,']/g, "")
    .replace(/&/g, " and ")
    .replace(
      /\b(ltd|limited|llc|inc|gmbh|ag|bv|nv|ab|as|aps|oy|sa|srl|sro|plc|co|group|the)\b/g,
      " ",
    )
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

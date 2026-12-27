// PROTOTYPE ONLY. Who wrote, met or may read something, as the tabs of a record name them.
import { PEOPLE } from "../../../data";
import { around } from "../derive";
import { MY_ID, recordIn, type Data, type Email, type Rec, type Who } from "../model";

/** A member by username or a contact by ref, as someone who does things. */
export const partyOf = (data: Data, who: string): Who => ({
  type: "person",
  name: PEOPLE.find((person) => person.id === who)?.name ?? recordIn(data, who)?.name ?? who,
});
export const isContact = (who: string): boolean => who.includes(":");
export const firstOf = (data: Data, who: string): string =>
  partyOf(data, who).name.split(" ")[0] ?? "";

/** "Ines, Ruben and 2 more". */
export function namesOf(data: Data, all: string[], many = 3): string {
  const names = all.map((who) => firstOf(data, who));
  if (names.length > many)
    return `${names.slice(0, many - 1).join(", ")} and ${String(names.length - many + 1)} more`;
  return names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;
}

/** Your own mail, and what somebody shared. */
export const canRead = (email: Email): boolean => email.mailbox === MY_ID || email.shared === "all";

/** Whom an email from this page goes to: the contact, or those of the company or deal. */
export function peopleOf(data: Data, rec: Rec): Rec[] {
  return rec.kind === "person" ? [rec] : around(data, rec.ref).contacts;
}
/** The one on this page somebody spoke with last, or the first. */
export function nearestOf(data: Data, rec: Rec): Rec | undefined {
  const people = peopleOf(data, rec);
  return [...people].sort((a, b) =>
    (around(data, b.ref).last ?? "").localeCompare(around(data, a.ref).last ?? ""),
  )[0];
}

/** Conversations with the newest first, each with its newest email first. */
export function threadsOf(emails: Email[]): Email[][] {
  const all = new Map<string, Email[]>();
  for (const email of emails) all.set(email.thread, [...(all.get(email.thread) ?? []), email]);
  return [...all.values()];
}

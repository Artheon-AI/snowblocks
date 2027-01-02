import { ownType } from "@/sync/records/reading";
import type { Column, FieldType, OwnType } from "@/sync/records/types";

/** What a team can choose from, in the order that it reads them, and what each is called. */
export const ownTypes: [OwnType, string][] = [
  ["text", "Text"],
  ["number", "Number"],
  ["money", "Money"],
  ["date", "Date"],
  ["choice", "Choice"],
  ["several", "Several choices"],
  ["yes_no", "Yes or no"],
  ["link", "Link"],
  ["person", "Person"],
  ["rating", "Rating"],
];
const ofTeam = Object.fromEntries(ownTypes) as Record<OwnType, string>;
const ours: Partial<Record<FieldType["type"], string>> = {
  ...{ number: "Number", money: "Money", date: "Date", choice: "Choice", yes_no: "Yes or no" },
  ...{ person: "Person", website: "Link", domain: "Link", profile: "Link" },
  ...{ email: "Email address", phone: "Phone number", days: "Calculated" },
};
/** What people call the kind of value that a cell holds, such as "Choice". */
export function typeNameOf({ is, made, of, main }: Pick<Column, "is" | "made" | "of" | "main">) {
  const own = ownType(is);
  if (own) return ofTeam[own];
  if (made) return "Calculated";
  if (is.type === "link") return of && !main ? "Links to records" : "Link to a record";
  return ours[is.type] ?? "Text";
}
/** What a field of the team looks like before there is one, for its icon. */
export const lookOf = (own_type: OwnType) =>
  ({ type: shapes[own_type] ?? own_type, options: [], own_type }) as unknown as FieldType;
const shapes: Partial<Record<OwnType, FieldType["type"]>> = {
  ...{ several: "choice", link: "text", rating: "number" },
};

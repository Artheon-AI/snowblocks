import type { Field } from "@/sync/records/types";
import { jobTitle } from "../../records/job-title";

const about = (field: string, name: string) => ({
  ...{ field, name, needed: false, made: false, operators: [] },
});
/** What a contact does in the deal. */
export const role = {
  ...{ ...about("contacts.role", "Role"), type: "choice", called: "role", options: [] },
  ...{ add: "Add a role", reads: "{record}, {part}" },
} as unknown as typeof jobTitle;
/** What the page of a deal says about each of its contacts. */
export const contactFields: Field[] = [
  { ...about("first_name", "First name"), type: "text", longest: 200, lines: false },
  {
    ...{ ...about("companies", "Companies"), type: "link", kind: "company", most: 20 },
    parts: [jobTitle],
  },
  { ...about("main_company", "Main company"), type: "main", of: "companies" },
  { ...about("emails", "Email addresses"), type: "email", most: 20 },
  { ...about("main_email", "Main email address"), type: "main", of: "emails" },
];

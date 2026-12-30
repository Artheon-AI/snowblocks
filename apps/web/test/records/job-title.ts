import type { FieldPart } from "../../src/sync/records/types";

/** What a contact is at a company, as the server describes it. */
export const jobTitle: FieldPart = {
  ...{ field: "companies.job_title", called: "job_title", name: "Job title" },
  ...{ type: "text", longest: 200, lines: false, operators: [] },
  ...{ add: "Add a job title", reads: "{part} at {record}" },
};

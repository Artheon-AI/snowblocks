import type { Field } from "@/sync/records/types";

const about = { needed: false, made: false, operators: [] };
/** What a note can say, as the server describes it. */
export const noteFields: Field[] = [
  { field: "title", name: "Title", ...about, type: "text", longest: 400, lines: false },
  { field: "text", name: "Text", ...about, type: "text", longest: 50_000, lines: true },
  {
    ...{ field: "about", name: "About", ...about, type: "link", kind: "record" },
    ...{ kinds: ["company", "contact", "deal"], most: 50 },
  },
  {
    ...{ field: "around", name: "Shown on", ...about, made: true, type: "link", kind: "record" },
    ...{ kinds: ["company", "contact", "deal"], most: 50 },
  },
];

import { expect, test } from "vitest";

import { asked, empty, saving, type Draft, type Known } from "../src/features/crm/draft";

const draft = (own: Partial<Draft>): Draft => ({ ...empty, ...own });
const ids = ["own", "new"] as const;
const save = (kind: "contact" | "company", own: Partial<Draft>, known?: Known) =>
  saving(kind, draft(own), known, ...ids);

test("the first line is a name or an address", () => {
  expect(asked("contact", draft({ who: " Mary Ann Lee " }))).toEqual({
    first_name: "Mary",
    last_name: "Ann Lee",
  });
  expect(asked("contact", draft({ who: "ada@berg.example", email: "ADA@lind.example" }))).toEqual({
    emails: ["ada@berg.example", "ADA@lind.example"],
  });
  expect(asked("company", draft({ who: "Berg s.r.o." }))).toEqual({ name: "Berg s.r.o." });
  expect(asked("company", draft({ who: "příklad.example" }))).toEqual({
    website: "příklad.example",
  });
  // Some are called like their website.
  expect(asked("company", draft({ who: "Berg.example", website: "berg.example" }))).toEqual({
    name: "Berg.example",
    website: "berg.example",
  });
});

test("the server finds the company, unless somebody chose one or none", () => {
  const who = "ada@berg.example";
  expect(asked("contact", draft({ who }))).not.toHaveProperty("companies");
  expect(asked("contact", draft({ who, company: "" }))).toMatchObject({ companies: [] });
  expect(asked("contact", draft({ who, company: "lind", title: "Adviser" }))).toMatchObject({
    companies: [{ id: "lind", job_title: "Adviser" }],
  });
});

test("a job title goes with the company that the address brings", () => {
  const own = { who: "ada@berg.example", title: "Adviser" };
  const emails = ["ada@berg.example"];
  const berg = { kind: "company", name: "Berg", domain: "berg.example" };
  expect(save("contact", own, { ...berg, id: "berg" })).toEqual([
    {
      kind: "contact",
      id: "own",
      add: { emails, companies: [{ id: "berg", job_title: "Adviser" }] },
    },
  ]);
  // One save makes both, so nobody is there without the other.
  expect(save("contact", own, berg)).toEqual([
    { kind: "company", id: "new", add: { website: "berg.example" } },
    {
      kind: "contact",
      id: "own",
      add: { emails, companies: [{ id: "new", job_title: "Adviser" }] },
    },
  ]);
  expect(save("contact", { ...own, title: "" }, berg)).toEqual([
    { kind: "contact", id: "own", add: { emails } },
  ]);
});

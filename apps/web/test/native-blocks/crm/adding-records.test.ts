import { expect, test } from "vitest";

import { asked, draftFor, saving } from "../../../src/features/native-blocks/crm/draft";
import { empty, type Draft, type Known } from "../../../src/features/native-blocks/crm/making";
import { newText } from "../../../src/sync/records/newcomers";

const draft = (own: Partial<Draft>): Draft => ({ ...empty, ...own });
const ids = ["own", "new"] as const;
const save = (kind: "contact" | "company", own: Partial<Draft>, known?: Known) =>
  saving(kind, draft(own), known, ...ids);

test("the first line is a name or an address", () => {
  expect(asked("contact", draft({ who: " Mary Ann Lee " }))).toEqual({
    first_name: "Mary",
    last_name: "Ann Lee",
  });
  // What was typed as the address is the main one.
  expect(asked("contact", draft({ who: "ada@berg.example", email: "ADA@lind.example" }))).toEqual({
    ...{ first_name: "Ada", emails: ["ADA@lind.example", "ada@berg.example"] },
  });
  const twice = asked("contact", draft({ who: "ada@berg.example", email: "ADA@berg.example" }));
  expect(twice["emails"]).toEqual(["ADA@berg.example"]);
  expect(asked("contact", draft({ who: "Ines Castell <info@berg.example>" }))).toEqual({
    ...{ first_name: "Ines", last_name: "Castell", emails: ["info@berg.example"] },
  });
  // A mailbox of a job names nobody.
  expect(asked("contact", draft({ who: "info@berg.example" }))).toEqual({
    emails: ["info@berg.example"],
  });
  expect(asked("company", draft({ who: "Berg s.r.o." }))).toEqual({ name: "Berg s.r.o." });
  expect(asked("company", draft({ who: "příklad.example" }))).toEqual({
    ...{ name: "Příklad", website: "příklad.example" },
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
  // One that nobody has is added with the contact.
  const company = newText("Fjelpost");
  expect(asked("contact", draft({ who, company, title: "Adviser" }))).toMatchObject({
    companies: [{ new: "Fjelpost", job_title: "Adviser" }],
  });
});

test("a job title goes with the company that the address brings", () => {
  const own = { who: "ada@berg.example", title: "Adviser" };
  const of = { emails: ["ada@berg.example"], first_name: "Ada" };
  const berg = { kind: "company", name: "Berg", domain: "berg.example" };
  expect(save("contact", own, { ...berg, id: "berg" })).toEqual([
    {
      kind: "contact",
      id: "own",
      add: { ...of, companies: [{ id: "berg", job_title: "Adviser" }] },
    },
  ]);
  // One save makes both, so nobody is there without the other.
  expect(save("contact", own, berg)).toEqual([
    { kind: "company", id: "new", add: { website: "berg.example" } },
    {
      kind: "contact",
      id: "own",
      add: { ...of, companies: [{ id: "new", job_title: "Adviser" }] },
    },
  ]);
  expect(save("contact", { ...own, title: "" }, berg)).toEqual([
    { kind: "contact", id: "own", add: of },
  ]);
});

test("a new one stays in the filter of its table", () => {
  const values = { owner: "", industry: "food", employees: "12" };
  const company = draft({ who: "Berg", ...draftFor("company", values) });
  expect(asked("company", company)).toEqual({
    ...{ name: "Berg", owner: null, industry: "food", employees: "12" },
  });
  // A contact has the status of its company.
  const contact = draft({ who: "Ada", ...draftFor("contact", { status: "p", companies: "lind" }) });
  expect(asked("contact", contact)).toEqual({ first_name: "Ada", companies: [{ id: "lind" }] });
});

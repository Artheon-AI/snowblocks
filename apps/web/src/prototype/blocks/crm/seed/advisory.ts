// Tidewater Advisory: a small consulting business with a client whose name is close to one in the
// other workspace. Synthetic.
import { at } from "../dates";
import type { Data, Who } from "../model";
import type { Builder } from "./index";

const MARA: Who = { type: "person", name: "Mara Voss" };
const TEO: Who = { type: "person", name: "Teo Almeida" };
const who = (owner: string) => (owner === "teo" ? TEO : MARA);

const COMPANIES: [
  id: string,
  name: string,
  about: string,
  place: string,
  industry: string,
  employees: number,
  status: string,
  owner: string,
  added: number,
][] = [
  [
    "halden-group",
    "Halden Group",
    "Holding company of several logistics firms.",
    "Rotterdam, Netherlands",
    "Freight",
    900,
    "customer",
    "mara",
    250,
  ],
  [
    "pembroke",
    "Pembroke Legal",
    "Law firm with 60 lawyers.",
    "London, United Kingdom",
    "Services",
    110,
    "prospect",
    "mara",
    40,
  ],
  [
    "sable",
    "Sable & Stone",
    "Architects.",
    "Antwerp, Belgium",
    "Services",
    35,
    "customer",
    "teo",
    300,
  ],
  [
    "marrow",
    "Marrow & Finch",
    "Accountants.",
    "Ghent, Belgium",
    "Services",
    24,
    "prospect",
    "teo",
    25,
  ],
  [
    "oakhurst",
    "Oakhurst Trust",
    "Charity that runs shelters.",
    "Bristol, United Kingdom",
    "Services",
    80,
    "prospect",
    "mara",
    18,
  ],
  [
    "greywell",
    "Greywell Schools",
    "Four private schools.",
    "Bath, United Kingdom",
    "Services",
    210,
    "former",
    "teo",
    400,
  ],
];
const CONTACTS: [id: string, name: string, title: string, company: string, email: string][] = [
  ["anneke", "Anneke Vos", "Group COO", "halden-group", "anneke@halden-group.example"],
  ["willem", "Willem de Graaf", "Group CFO", "halden-group", "willem@halden-group.example"],
  ["harriet", "Harriet Moss", "Managing partner", "pembroke", "harriet@pembroke.example"],
  ["pieter", "Pieter Claes", "Partner", "sable", "pieter@sablestone.example"],
  ["liesbet", "Liesbet Aerts", "Office manager", "sable", "liesbet@sablestone.example"],
  ["jan", "Jan Marrow", "Founder", "marrow", "jan@marrowfinch.example"],
  ["sylvie", "Sylvie Finch", "Founder", "marrow", "sylvie@marrowfinch.example"],
  ["graham", "Graham Teale", "Director", "oakhurst", "graham@oakhurst.example"],
  ["miriam", "Miriam Cole", "Bursar", "greywell", "miriam@greywell.example"],
];

export function ADVISORY(builder: Builder): Data {
  const build = builder();
  for (const [id, name, about, place, industry, employees, status, owner, added] of COMPANIES)
    build.record(
      "company",
      id,
      name,
      {
        about,
        place,
        industry,
        employees,
        status,
        owner,
        domain: `${id === "sable" ? "sablestone" : id === "marrow" ? "marrowfinch" : id}.example`,
        source: "Referral",
      },
      {
        at: at(-added, "09:00"),
        by: who(owner),
        ...(id === "halden-group" ? { links: ["project:halden-ops-review"] } : {}),
      },
    );
  for (const [id, name, title, company, email] of CONTACTS) {
    const owner = COMPANIES.find(([one]) => one === company)?.[7] ?? "mara";
    build.record(
      "person",
      id,
      name,
      { title, email, company: `company:${company}`, owner, source: "Referral" },
      { at: at(-18, "09:00"), by: who(owner) },
    );
  }
  const deal = (
    id: string,
    name: string,
    company: string,
    contact: string,
    stage: string,
    monthly: number,
    once: number,
    owner: string,
    since: number,
    close: number,
    type: string,
  ) =>
    build.record(
      "deal",
      id,
      name,
      {
        stage,
        value: { once, monthly, months: 12 },
        company: `company:${company}`,
        contacts: [`person:${contact}`],
        owner,
        close: at(close),
        type,
        source: "Referral",
        ...(stage === "won" ? { closed: at(-since) } : {}),
      },
      { at: at(-since - 12, "09:00"), by: who(owner), stageSince: at(-since) },
    );
  deal(
    "halden-retainer",
    "Halden Group, 2027 retainer",
    "halden-group",
    "anneke",
    "negotiation",
    4500,
    0,
    "mara",
    6,
    30,
    "Renewal",
  );
  deal(
    "pembroke-audit",
    "Pembroke Legal, operations audit",
    "pembroke",
    "harriet",
    "proposal",
    0,
    12_000,
    "mara",
    5,
    21,
    "New business",
  );
  deal(
    "marrow-review",
    "Marrow & Finch, process review",
    "marrow",
    "jan",
    "proposal",
    0,
    8000,
    "teo",
    9,
    34,
    "New business",
  );
  deal(
    "sable-retainer",
    "Sable & Stone, 2027 retainer",
    "sable",
    "pieter",
    "won",
    3000,
    0,
    "teo",
    15,
    -15,
    "Renewal",
  );
  build.mail(
    "halden-group",
    "Agenda for January",
    "mara",
    ["person:anneke"],
    at(-2, "10:15"),
    "Hi Anneke,\n\nhere is a first agenda for the review in January. The new depots stand at the top.\n\nMara",
  );
  build.mail(
    "halden-group",
    "Agenda for January",
    "person:anneke",
    ["mara"],
    at(-1, "08:50"),
    "Good. Please add what we learned about overtime.\n\nAnneke",
  );
  build.mail(
    "pembroke",
    "Scope of the audit",
    "person:harriet",
    ["mara"],
    at(-3, "15:10"),
    "Dear Mara,\n\nwe would like to start with the assistants and not with the lawyers. Can the offer say so?\n\nHarriet",
  );
  build.mail(
    "sable",
    "Next year",
    "person:pieter",
    ["teo"],
    at(-15, "12:00"),
    "Signed and attached. On to another year.\n\nPieter",
  );
  build.meet(
    "Halden Group check-in",
    at(0, "10:00"),
    60,
    ["mara", "person:anneke"],
    "Video",
    ["company:halden-group"],
    "The review stays on 15 January. Anneke wants fewer pages and one decision per page.",
  );
  build.meet(
    "Pembroke audit scoping",
    at(1, "14:00"),
    60,
    ["mara", "teo", "person:harriet"],
    "London",
    ["deal:pembroke-audit"],
  );
  build.meet("Sable & Stone monthly", at(-2, "09:00"), 30, ["teo", "person:pieter"], "Video", [
    "company:sable",
  ]);
  build.meet(
    "Review with Halden Group",
    at(30, "09:30"),
    120,
    ["mara", "person:anneke", "person:willem"],
    "Rotterdam",
    ["company:halden-group"],
  );
  build.task("Prepare the January review", ["company:halden-group"], 30, "mara");
  build.task("Send the audit proposal", ["deal:pembroke-audit"], 2, "mara");
  build.task("Agree the 2027 retainer with Willem", ["deal:halden-retainer"], 9, "mara");
  build.task("Ask Graham what he needs", ["company:oakhurst"], -4, "mara");
  build.note(
    "pembroke-call",
    "Call on Tuesday",
    "Harriet wants the audit to begin with the assistants. The partners are sceptical and want to see one result in the first two weeks.",
    ["company:pembroke", "deal:pembroke-audit"],
    TEO,
    at(-1, "16:30"),
  );
  build.note(
    "halden-review",
    "For the January review",
    "Three depots are new since spring. Overtime fell by a tenth where rosters come out two weeks ahead.",
    ["company:halden-group"],
    MARA,
    at(0, "11:10"),
  );
  return build.data;
}

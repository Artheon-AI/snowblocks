// Contacts of Tidewater Labs. Those with a story are written out, the rest of a company's people
// are drawn from the names of its country. Synthetic, and the same on every load.
import { COMPANIES, type CompanySeed } from "./companies";

export type ContactSeed = {
  id: string;
  name: string;
  title: string;
  company?: string;
  email: string;
  phone?: string;
  place: string;
  owner?: string;
  source?: string;
  added?: number;
};

const known = (
  id: string,
  name: string,
  title: string,
  company: string,
  phone?: string,
): Omit<ContactSeed, "email" | "place"> => ({
  id,
  name,
  title,
  company,
  ...(phone ? { phone } : {}),
});

const KNOWN = [
  known("ines", "Ines Castell", "Head of Operations", "halden", "+31 20 555 0142"),
  known("ruben", "Ruben de Wit", "Finance lead", "halden", "+31 20 555 0143"),
  known("maarten", "Maarten Smit", "Warehouse manager", "halden", "+31 20 555 0147"),
  known("fenna", "Fenna Bos", "Shift planner", "halden"),
  known("dalia", "Dalia Okonkwo", "COO", "northgate", "+44 113 555 0110"),
  known("freya", "Freya Lund", "Planner", "northgate"),
  known("gareth", "Gareth Pike", "Depot manager, Hull", "northgate", "+44 113 555 0118"),
  known("sunita", "Sunita Rao", "Head of Finance", "northgate", "+44 113 555 0121"),
  known("tomas", "Tomás Ferreira", "Co-founder", "kestrel", "+351 21 555 0164"),
  known("beatriz", "Beatriz Lopes", "Head of Support", "kestrel", "+351 21 555 0165"),
  known("rui", "Rui Tavares", "Engineer", "kestrel"),
  known("callum", "Callum Reid", "Finance director", "lumen", "+45 33 55 01 20"),
  known("astrid", "Astrid Holmgaard", "Head of Retail", "lumen", "+45 33 55 01 21"),
  known("sofie", "Sofie Lindahl", "Operations manager", "vintergatan"),
  known("owen", "Owen Pryce", "Operations director", "ashgrove"),
  known("hanne", "Hanne Brekke", "Site manager", "fjordline"),
  known("lotte", "Lotte Vermeer", "COO", "brakel"),
  known("daan", "Daan Kuipers", "Head of Logistics", "veldhoven"),
  known("mikkel", "Mikkel Aas", "Head of Warehouse", "nordhavn"),
  known("arjun", "Arjun Mehta", "VP Supply chain", "corvid"),
  known("isla", "Isla Mortimer", "Founder", "kettle"),
  known("rasmus", "Rasmus Eklund", "Operations lead", "lindqvist"),
  known("noor", "Noor Haddad", "CFO", "paysail"),
  known("felix", "Felix Brandt", "VP Operations", "rheinhafen"),
  known("ada", "Ada Kowalczyk", "Operations manager", "vistula"),
  known("greta", "Greta Holm", "Founder", "pilotfish"),
  known("elin", "Elin Sandvik", "Partner", "saltmarsh"),
  known("marcus", "Marcus Odell", "Principal", "saltmarsh"),
  known("ruth", "Ruth Abernethy", "Partner", "quillon"),
  known("rhona", "Rhona Blake", "Partner", "wainwright", "+44 121 555 0119"),
];

/** What some of them have besides the main address, number and company. */
export const MORE: Record<
  string,
  { emails?: string[]; phones?: string[]; also?: { company: string; title: string }[] }
> = {
  ines: { emails: ["ines.castell@mail.example"], phones: ["+31 6 5550 0142"] },
  dalia: { emails: ["dalia.okonkwo@mail.example"] },
  gareth: { phones: ["+44 7700 900118"] },
  rhona: { also: [{ company: "northgate", title: "Adviser to the board" }] },
  elin: { also: [{ company: "pilotfish", title: "Board member" }] },
};

/** Without a company: an angel, two people met at an event and somebody between jobs. */
const ALONE: ContactSeed[] = [
  {
    id: "tobias",
    name: "Tobias Wren",
    title: "Angel investor",
    email: "tobias@wren.example",
    place: "London, United Kingdom",
    owner: "mara",
    source: "Referral",
    added: 390,
  },
  {
    id: "leonor",
    name: "Leonor Prata",
    title: "Angel investor",
    email: "leonor@prata.example",
    place: "Lisbon, Portugal",
    owner: "mara",
    source: "Event",
    added: 41,
  },
  {
    id: "joost",
    name: "Joost Hendriks",
    title: "Freelance planner",
    email: "joost@hendriks.example",
    place: "The Hague, Netherlands",
    owner: "jonas",
    source: "Event",
    added: 58,
  },
  {
    id: "maeve",
    name: "Maeve Corrigan",
    title: "Was COO at Copperline",
    email: "maeve@corrigan.example",
    place: "Dublin, Ireland",
    owner: "priya",
    source: "Referral",
    added: 97,
  },
];

const NAMES: Record<string, [first: string, last: string]> = {
  Netherlands: [
    "Sanne Bram Femke Jeroen Anouk Pim Marit Thijs Eline Koen",
    "Dekker Visser Mulder Peters Hoekstra Kramer Postma Verbeek Willems",
  ],
  "United Kingdom": [
    "Harriet Colin Imogen Neil Tamsin Rory Beth Alasdair Priti Duncan Olive Hugh Nadia Stephen Wendy Kieran",
    "Barlow Whitcombe Farrow Denholm Ashby Lomax Pickering Thorne Garside Moffat Kendrick Bassett Oakes Tranter",
  ],
  Denmark: ["Signe Anders Maja Jeppe Line Rune", "Kjær Bech Dahl Thorsen Winther Lauridsen"],
  Ireland: [
    "Aoife Declan Sinead Ronan Orla Cathal Niamh",
    "Byrne Kearney Mulcahy Tierney Hanlon Devane",
  ],
  Germany: [
    "Jule Henning Katrin Lars Miriam Torsten Wiebke",
    "Krämer Albers Lindner Reuter Vogt Hansen Seidel",
  ],
  Sweden: ["Alva Gustav Ebba Nils Sigrid", "Bergman Sjöberg Hedlund Lindgren Åkesson"],
  Norway: ["Kari Eirik Solveig Magnus Tuva", "Haugen Nygård Bakke Strand Moen"],
  Belgium: ["Margot Wout Charlotte Pieter", "Maes Claes Goossens Willaert"],
  Portugal: ["Marta Duarte Joana Vasco", "Queirós Antunes Moura Pinheiro"],
  Czechia: ["Klára Ondřej Tereza Vít", "Horáková Malý Benešová Kolář"],
  Austria: ["Lena Matthias Valerie Georg", "Gruber Steiner Pichler Wallner"],
  Spain: ["Carmen Iker Lucía Álvaro Nerea", "Vidal Ortega Romero Serrano Ibáñez"],
  Poland: ["Marek Zofia Paweł", "Zieliński Wójcik Lis"],
};
const TITLES = [
  "Operations manager",
  "Head of People",
  "Finance lead",
  "Planner",
  "Managing director",
  "Site manager",
  "Office manager",
  "Head of Operations",
  "IT manager",
];

const plain = (text: string) =>
  text
    .normalize("NFKD")
    .toLowerCase()
    .replaceAll("ø", "o")
    .replaceAll("æ", "ae")
    .replaceAll("ł", "l")
    .replace(/[^a-z]/g, "");
const placeOf = (company: CompanySeed) => `${company.city}, ${company.country}`;

function drawn(): ContactSeed[] {
  const used: Record<string, number> = {};
  const ids = new Set<string>();
  return COMPANIES.flatMap((company, index) => {
    const written = KNOWN.filter((one) => one.company === company.id).length;
    const wanted =
      company.employees > 200 ? 3 : company.employees > 60 ? 2 : index % 3 === 0 ? 2 : 1;
    const [first = "", last = ""] = NAMES[company.country] ?? ["", ""];
    const [firsts, lasts] = [first.split(" "), last.split(" ")];
    return Array.from(
      { length: Math.max(0, wanted + (index % 4 === 1 ? 1 : 0) - written) },
      (_, nth) => {
        const turn = (used[company.country] = (used[company.country] ?? -1) + 1);
        const given = firsts[turn % firsts.length] ?? "";
        const family = lasts[(turn * 3 + Math.floor(turn / firsts.length)) % lasts.length] ?? "";
        let id = plain(given);
        while (ids.has(id) || KNOWN.some((one) => one.id === id)) id = `${id}-${plain(family)}`;
        ids.add(id);
        return {
          id,
          name: `${given} ${family}`,
          title: TITLES[(index * 2 + nth * 5) % TITLES.length] ?? "",
          company: company.id,
          email: `${plain(given)}@${company.domain}`,
          ...((index + nth) % 3 === 0 ? { phone: phoneFor(company.country, index * 7 + nth) } : {}),
          place: placeOf(company),
        };
      },
    );
  });
}

const CODES: Record<string, string> = {
  Netherlands: "+31 20",
  "United Kingdom": "+44 113",
  Denmark: "+45 33",
  Ireland: "+353 1",
  Germany: "+49 30",
  Sweden: "+46 8",
  Norway: "+47 22",
  Belgium: "+32 3",
  Portugal: "+351 21",
  Czechia: "+420 541",
  Austria: "+43 1",
  Spain: "+34 91",
  Poland: "+48 22",
};
const phoneFor = (country: string, n: number) =>
  `${CODES[country] ?? "+44 113"} 555 0${String(100 + (n % 90))}`;

export const CONTACTS: ContactSeed[] = [
  ...KNOWN.map((one): ContactSeed => {
    const company = COMPANIES.find((entry) => entry.id === one.company);
    return {
      ...one,
      email: `${plain(one.name.split(" ")[0] ?? "")}@${company?.domain ?? "mail.example"}`,
      place: company ? placeOf(company) : "",
    };
  }),
  ...ALONE,
  ...drawn(),
];

// PROTOTYPE ONLY. Files to try the import with. Some rows are new, some are there already, and one
// cannot be read. Nobody and nothing in them is real.
import type { Kind } from "../model";

export type Sample = { name: string; file: string; kind: Kind; text: string };

export const SAMPLES: Sample[] = [
  {
    name: "Companies from a spreadsheet",
    file: "companies.csv",
    kind: "company",
    text: `Company name,Website,Sector,Staff,City,Account manager,Tier,Trade fair
Halden Robotics,https://www.halden-robotics.example,Warehousing,140,Rotterdam,Mara,A,Yes
Marrowby Cold Chain,marrowby.example,Cold storage,85,Hull,Jonas,B,No
Osterlund Pack,osterlund.example,Packaging,60,Aarhus,Jonas,B,Yes
Tessaly Rail Freight,tessaly.example,Freight,310,Gdynia,Mara,A,Yes
Northgate Freight,northgate.example,Freight,260,Leeds,Jonas,A,No
Wickham Cartons,wickhamcartons.example,Services,about forty,Derby,Mara,C,No
Brennvik Mills,brennvik.example,Food,95,Bergen,Priya,B,No
Corriedale Wool,corriedale.example,Manufacturing,48,Hawick,Priya,C,Yes
,,Freight,12,Riga,Mara,C,No
`,
  },
  {
    name: "Google Contacts",
    file: "contacts-google.csv",
    kind: "person",
    text: `First Name,Last Name,Organization Name,Organization Title,E-mail 1 - Value,Phone 1 - Value,Labels
Ines,Castell,Halden Robotics,Head of Operations,ines@halden-robotics.example,+31 10 555 0142,Work
Petra,Lindqvist,Halden Robotics,Shift planner,petra@halden-robotics.example,,Work
Oskar,Brandt,Northgate Freight,Depot manager,oskar@northgate.example,+44 113 555 0170,Work
Runa,Solheim,Brennvik Mills,Buyer,runa@brennvik.example,+47 555 0188,Work
Tomas,Hajek,Brennvik Mills,Plant manager,tomas@brennvik.example,,Work
Lena,Moravec,Kestrel Payments,Finance,lena-at-kestrel,,Work
Odile,Renard,,,odile@renard.example,+33 555 0109,Friends
`,
  },
  {
    name: "Outlook",
    file: "contacts-outlook.csv",
    kind: "person",
    text: `First Name,Last Name,Company,Job Title,Business Phone,E-mail Address
Iveta,Kolar,Tessaly Rail Freight,Procurement,+48 58 555 0121,iveta@tessaly.example
Milan,Ferro,Tessaly Rail Freight,Yard lead,+48 58 555 0122,milan@tessaly.example
Agnes,Whitlock,Wickham Cartons,Owner,+44 1332 555 0199,agnes@wickhamcartons.example
`,
  },
  {
    name: "LinkedIn connections",
    file: "connections-linkedin.csv",
    kind: "person",
    text: `Notes:
"When exporting your connection data, you may notice that some of the email addresses are missing."

First Name,Last Name,URL,Email Address,Company,Position,Connected On
Signe,Aalto,https://www.linkedin.com/in/signe-aalto-example,,Osterlund Pack,Head of Sales,03 Nov 2026
Bram,Verhoeven,https://www.linkedin.com/in/bram-verhoeven-example,bram@polderlift.example,Polder Lift,Founder,28 Oct 2026
Noor,Haddad,https://www.linkedin.com/in/noor-haddad-example,,Polder Lift,Operations,28 Oct 2026
`,
  },
  {
    name: "Deals from a spreadsheet",
    file: "deals.csv",
    kind: "deal",
    text: `Deal,Company,Amount,Stage,Close date,Owner
Halden second warehouse,Halden Robotics,"€14,500",Meeting,2027-02-12,Mara
Northgate training days,Northgate Freight,"€3,200",New,2027-01-29,Jonas
Brennvik night shift,Brennvik Mills,"€9,800",Proposal,2027-01-20,Priya
`,
  },
];

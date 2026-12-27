// PROTOTYPE ONLY. A file to try the import with. Some rows are new, some are there already, and one
// cannot be read. Nobody and nothing in it is real.
import type { Kind } from "../model";

export const SAMPLE: Record<Kind, string> = {
  company: `Company name,Website,Sector,Staff,City,Account manager
Halden Robotics,halden.example,Robotics,140,Rotterdam,Mara
Marrowby Cold Chain,marrowby.example,Logistics,85,Hull,Jonas
Osterlund Pack,osterlund.example,Manufacturing,60,Aarhus,Jonas
Tessaly Rail Freight,tessaly.example,Logistics,310,Gdynia,Mara
Northgate Freight,northgate.example,Logistics,260,Leeds,Jonas
Wickham Cartons,wickhamcartons.example,Manufacturing,about forty,Derby,Mara
`,
  person: `Full name,Email address,Role,Organisation
Ines Castell,ines@halden.example,Head of Operations,Halden Robotics
Petra Lindqvist,petra@halden.example,Shift planner,Halden Robotics
Oskar Brandt,oskar@northgate.example,Depot manager,Northgate Freight
Lena Moravec,lena-at-kestrel,Finance,Kestrel Payments
`,
  deal: `Deal,Company,Amount
Halden second warehouse,Halden Robotics,14500
Northgate training days,Northgate Freight,3200
`,
};

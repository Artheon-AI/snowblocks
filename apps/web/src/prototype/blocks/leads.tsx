// PROTOTYPE ONLY. Leads: leads to review, lists, research and imports. Synthetic data.
import { FileUp, Plus, Telescope, X } from "lucide-react";
import { useState } from "react";

import { recordsIn, type RecordItem } from "../data";
import { inNewTab, openRecord, useBlocks } from "../nav";
import { InCrm } from "./crm/connect/lead";
import { addLeads, contactOf, type Person } from "./crm/connect/leads";
import { useCrm } from "./crm/model";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { TableCell } from "../ui/table";
import {
  Count,
  DataTable,
  field,
  Filter,
  linked,
  Meter,
  Num,
  Owner,
  Primary,
  Row,
  SearchField,
  Spacer,
  Stack,
  Status,
  Th,
  Toolbar,
  useWs,
  XLink,
  type Tone,
} from "./kit";

type Lead = {
  key: string;
  record?: RecordItem;
  name: string;
  role: string;
  company: string;
  companyRef?: string | undefined;
  fit: number;
  list: string;
  signal: string;
  status: string;
};

const FILLER: Lead[] = [
  [
    "Signe Toft",
    "Site lead, Nordhavn Cold Chain",
    86,
    "Warehouse operators, Nordics",
    "Opened a second site in Aarhus",
    "To review",
  ],
  [
    "Lotte Vermeer",
    "COO, Brakel Distributie",
    81,
    "Warehouse operators, Benelux",
    "Hiring a planning lead",
    "To review",
  ],
  [
    "Owen Pryce",
    "Operations director, Ashgrove Wholesale",
    77,
    "Food distribution, UK",
    "Posted about overtime costs",
    "In sequence",
  ],
  [
    "Hanne Brekke",
    "Site manager, Fjordline Cold Storage",
    72,
    "Warehouse operators, Nordics",
    "Replied to a post on rostering",
    "Replied",
  ],
  [
    "Nils Arnesen",
    "Head of Logistics, Skagen Frost",
    69,
    "Warehouse operators, Benelux",
    "New funding announced",
    "In sequence",
  ],
  [
    "Wessel Aarden",
    "Head of Planning, Kwint Pallets",
    64,
    "Food distribution, UK",
    "Three new delivery routes",
    "To review",
  ],
  [
    "Rasmus Eklund",
    "Operations lead, Lindqvist Freight",
    58,
    "Warehouse operators, Nordics",
    "No recent signal",
    "Skipped",
  ],
  [
    "Imke Laurens",
    "COO, Paysail",
    55,
    "Seed-stage fintech",
    "Raised a seed round in October",
    "To review",
  ],
  [
    "Felix Brandt",
    "VP Operations, Rheinhafen Logistik",
    52,
    "Warehouse operators, Benelux",
    "Job post for shift supervisors",
    "Skipped",
  ],
  [
    "Colm Devane",
    "Ops manager, Tamarside Dairies",
    47,
    "Food distribution, UK",
    "No recent signal",
    "To review",
  ],
].map(([name, about, fit, list, signal, status]) => {
  const [role, company] = String(about).split(", ");
  return {
    key: String(name),
    name: String(name),
    role: role ?? "",
    company: company ?? "",
    fit: Number(fit),
    list: String(list),
    signal: String(signal),
    status: String(status),
  };
});

function fromRecord(record: RecordItem): Lead {
  const [role, company] = record.subtitle.split(", ");
  const fit = Number((field(record, "Fit") ?? "0").replace(/\D+/g, ""));
  return {
    key: record.ref,
    record,
    name: record.title,
    role: role ?? "",
    company: company ?? "",
    companyRef: linked(record, "company"),
    fit,
    list: field(record, "List") ?? "",
    signal: field(record, "Signal") ?? "No recent signal",
    status: record.status ?? field(record, "Status") ?? "",
  };
}

const personOf = (lead: Lead): Person => ({
  name: lead.name,
  lead: lead.record?.ref,
  title: lead.role,
  company: lead.company,
  from: "leads",
});

const STATUS_TONE: Record<string, Tone> = {
  "To review": "info",
  Replied: "success",
  "In CRM": "neutral",
  "In sequence": "warning",
  Skipped: "muted",
};

function Fit({ value }: { value: number }) {
  const word = value >= 80 ? "Strong" : value >= 60 ? "Good" : "Weak";
  return (
    <span className="inline-flex items-baseline gap-1.5">
      <Num className="w-5 text-right font-medium">{value}</Num>
      <span className="text-xs text-muted-foreground @max-2xl:hidden">{word}</span>
    </span>
  );
}

function AllLeads() {
  const ws = useWs();
  const crm = useCrm();
  const all = [...recordsIn(ws, "leads", "leads").map(fromRecord), ...FILLER];
  // The status follows the CRM: whoever is a contact there is no lead to review any more.
  const rows = all.map((lead) => ({
    ...lead,
    contact: contactOf(crm, personOf(lead)),
    status: lead.status === "In CRM" ? "To review" : lead.status,
  }));
  const [ticked, setTicked] = useState<string[]>([]);
  const open = rows.filter((lead) => !lead.contact);
  const chosen = open.filter((lead) => ticked.includes(lead.key));
  const hasCrm = useBlocks().some((block) => block.id === "crm");
  const review = 27 + rows.filter((lead) => !lead.contact && lead.status === "To review").length;
  return (
    <>
      <Toolbar>
        <SearchField placeholder="Search leads" />
        <Filter label="List" value="All lists" />
        <Filter label="Status" value="Any" />
        <Spacer />
        <Count>148 leads, {review} to review</Count>
        <Button size="sm">
          <Telescope data-icon="inline-start" />
          Find leads
        </Button>
      </Toolbar>
      <DataTable
        head={
          <>
            {hasCrm && (
              <Th className="w-4 pr-0">
                <Checkbox
                  data-changes
                  aria-label="Select every lead that is not in the CRM"
                  checked={open.length > 0 && chosen.length === open.length}
                  indeterminate={chosen.length > 0 && chosen.length < open.length}
                  disabled={open.length === 0}
                  onCheckedChange={(on) => setTicked(on ? open.map((lead) => lead.key) : [])}
                />
              </Th>
            )}
            <Th>Name</Th>
            <Th className="@max-2xl:hidden">Company</Th>
            <Th className="text-right">Fit</Th>
            <Th className="@max-4xl:hidden">List</Th>
            <Th className="@max-5xl:hidden">Signal</Th>
            <Th>Status</Th>
            <Th>
              <span className="sr-only">CRM</span>
            </Th>
          </>
        }
      >
        {rows.map((row) => (
          <Row key={row.key} record={row.record} className="group/line">
            {hasCrm && (
              <TableCell className="w-4 pr-0" onClick={(event) => event.stopPropagation()}>
                {!row.contact && (
                  <Checkbox
                    data-changes
                    aria-label={`Select ${row.name}`}
                    checked={ticked.includes(row.key)}
                    onCheckedChange={(on) =>
                      setTicked(on ? [...ticked, row.key] : ticked.filter((one) => one !== row.key))
                    }
                  />
                )}
              </TableCell>
            )}
            <TableCell className="max-w-64 @max-2xl:max-w-48">
              <Stack
                title={<Primary record={row.record}>{row.name}</Primary>}
                sub={
                  <>
                    {row.role}
                    <span className="@2xl:hidden">, {row.company}</span>
                  </>
                }
              />
            </TableCell>
            <TableCell className="max-w-48 @max-2xl:hidden">
              {row.companyRef ? (
                <XLink to={row.companyRef}>{row.company}</XLink>
              ) : (
                <span>{row.company}</span>
              )}
            </TableCell>
            <TableCell className="text-right">
              <Fit value={row.fit} />
            </TableCell>
            <TableCell className="text-muted-foreground @max-4xl:hidden">{row.list}</TableCell>
            <TableCell className="max-w-64 truncate text-muted-foreground @max-5xl:hidden">
              {row.signal}
            </TableCell>
            <TableCell>
              {row.contact ? (
                <button
                  type="button"
                  aria-label={`Open ${row.name} in the CRM`}
                  onClick={(event) => {
                    event.stopPropagation();
                    openRecord(row.contact?.ref ?? "", { newTab: inNewTab(event) });
                  }}
                  className="rounded-sm underline-offset-[3px] outline-none hover:underline hover:decoration-foreground/40 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Status tone="neutral">In CRM</Status>
                </button>
              ) : (
                <Status tone={STATUS_TONE[row.status] ?? "muted"}>{row.status}</Status>
              )}
            </TableCell>
            <TableCell className="w-36 text-right @max-2xl:w-8 @max-2xl:pl-0">
              {!row.contact && <InCrm person={personOf(row)} quiet />}
            </TableCell>
          </Row>
        ))}
      </DataTable>
      {chosen.length > 0 && (
        <div className="pointer-events-none sticky bottom-0 z-10 flex p-3 max-sm:justify-center">
          <div
            role="toolbar"
            aria-label="Selected leads"
            className="pointer-events-auto flex items-center gap-1 rounded-xl surface-pop p-1 pop-in"
          >
            <span className="px-2 font-medium whitespace-nowrap tabular-nums">
              {chosen.length} selected
            </span>
            <Button size="sm" onClick={() => addLeads(chosen.map(personOf))}>
              <Plus data-icon="inline-start" />
              Add to CRM
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Clear the selection"
              onClick={() => setTicked([])}
            >
              <X />
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

const LISTS = [
  ["Warehouse operators, Nordics", 30, 12, 6, "Agent search", "Mara Voss", "Today"],
  ["Warehouse operators, Benelux", 41, 41, 0, "Agent search", "Mara Voss", "Yesterday"],
  ["Food distribution, UK", 27, 19, 3, "CSV import", "Jonas Reiter", "3 days ago"],
  ["Seed-stage fintech", 42, 42, 0, "Agent search", "Mara Voss", "Last week"],
  ["Conference: LogiMat follow-ups", 18, 18, 0, "Manual", "Jonas Reiter", "2 weeks ago"],
  ["Lost deals to revisit", 9, 4, 0, "From CRM", "Priya Nair", "Last month"],
] as const;

function Lists() {
  return (
    <>
      <Toolbar>
        <SearchField placeholder="Search lists" />
        <Spacer />
        <Button size="sm" variant="outline">
          New list
        </Button>
      </Toolbar>
      <DataTable
        head={
          <>
            <Th>List</Th>
            <Th className="text-right">Leads</Th>
            <Th>Reviewed</Th>
            <Th className="text-right @max-2xl:hidden">New this week</Th>
            <Th className="@max-4xl:hidden">Source</Th>
            <Th className="@max-2xl:hidden">Owner</Th>
            <Th className="@max-2xl:hidden">Updated</Th>
          </>
        }
      >
        {LISTS.map(([name, total, reviewed, fresh, source, owner, updated]) => (
          <Row key={name}>
            <TableCell className="font-medium">{name}</TableCell>
            <TableCell className="text-right tabular-nums">{total}</TableCell>
            <TableCell>
              <Meter
                value={Math.round((reviewed / total) * 100)}
                label={`${String(reviewed)} of ${String(total)}`}
              />
            </TableCell>
            <TableCell className="text-right tabular-nums @max-2xl:hidden">
              {fresh > 0 ? `+${String(fresh)}` : <span className="text-muted-foreground">0</span>}
            </TableCell>
            <TableCell className="text-muted-foreground @max-4xl:hidden">{source}</TableCell>
            <TableCell className="@max-2xl:hidden">
              <Owner name={owner} short />
            </TableCell>
            <TableCell className="text-muted-foreground @max-2xl:hidden">{updated}</TableCell>
          </Row>
        ))}
      </DataTable>
    </>
  );
}

const RESEARCH = [
  [
    "Who plans shifts at Vintergatan Logistik?",
    "Sofie Lindahl",
    "Done",
    "Claude Code",
    "Today 08:12",
    6,
  ],
  [
    "Does Corvid Foods run its own warehouses?",
    "Arjun Mehta",
    "Failed",
    "Nightly enrichment",
    "Today 02:01",
    0,
  ],
  [
    "Pilotfish Couriers website and team size",
    "Greta Holm",
    "Failed",
    "Nightly enrichment",
    "Today 02:03",
    0,
  ],
  [
    "Halden Robotics hiring plans for 2027",
    "Ines Castell",
    "Done",
    "New lead research",
    "Yesterday",
    4,
  ],
  ["Kestrel Payments seed round details", "Tomás Ferreira", "Done", "Claude Code", "Monday", 3],
  ["Nordhavn Cold Chain second site", "Mikkel Aas", "Running", "New lead research", "Now", 1],
] as const;

const RESEARCH_TONE: Record<string, Tone> = { Done: "success", Failed: "danger", Running: "info" };

function Research() {
  return (
    <>
      <Toolbar>
        <Filter label="By" value="Anyone" />
        <Filter label="Result" value="Any" />
        <Spacer />
        <Button size="sm" variant="outline">
          Ask a question
        </Button>
      </Toolbar>
      <DataTable
        head={
          <>
            <Th>Question</Th>
            <Th className="@max-2xl:hidden">Lead</Th>
            <Th>Result</Th>
            <Th className="text-right @max-4xl:hidden">Sources</Th>
            <Th className="@max-4xl:hidden">Run by</Th>
            <Th className="@max-2xl:hidden">When</Th>
          </>
        }
      >
        {RESEARCH.map(([question, lead, result, by, when, sources]) => (
          <Row key={question}>
            <TableCell className="max-w-80 truncate font-medium">{question}</TableCell>
            <TableCell className="@max-2xl:hidden">{lead}</TableCell>
            <TableCell>
              <Status tone={RESEARCH_TONE[result] ?? "muted"}>{result}</Status>
            </TableCell>
            <TableCell className="text-right tabular-nums @max-4xl:hidden">{sources}</TableCell>
            <TableCell className="text-muted-foreground @max-4xl:hidden">{by}</TableCell>
            <TableCell className="text-muted-foreground @max-2xl:hidden">{when}</TableCell>
          </Row>
        ))}
      </DataTable>
    </>
  );
}

const IMPORTS = [
  ["food-distribution-uk.csv", 31, 27, 4, "Jonas Reiter", "3 days ago"],
  ["logimat-badge-scans.csv", 22, 18, 4, "Jonas Reiter", "2 weeks ago"],
  ["benelux-operators.xlsx", 48, 41, 7, "Mara Voss", "Last month"],
] as const;

function Imports() {
  return (
    <>
      <Toolbar>
        <span className="text-xs text-muted-foreground">
          CSV and spreadsheet files. Duplicates are matched by email and company.
        </span>
        <Spacer />
        <Button size="sm" variant="outline">
          <FileUp data-icon="inline-start" />
          Import a file
        </Button>
      </Toolbar>
      <DataTable
        head={
          <>
            <Th>File</Th>
            <Th className="text-right">Rows</Th>
            <Th className="text-right">Added</Th>
            <Th className="text-right @max-2xl:hidden">Duplicates</Th>
            <Th className="@max-2xl:hidden">By</Th>
            <Th>When</Th>
          </>
        }
      >
        {IMPORTS.map(([file, rows, added, dupes, by, when]) => (
          <Row key={file}>
            <TableCell className="font-medium">{file}</TableCell>
            <TableCell className="text-right tabular-nums">{rows}</TableCell>
            <TableCell className="text-right tabular-nums">{added}</TableCell>
            <TableCell className="text-right text-muted-foreground tabular-nums @max-2xl:hidden">
              {dupes}
            </TableCell>
            <TableCell className="@max-2xl:hidden">
              <Owner name={by} short />
            </TableCell>
            <TableCell className="text-muted-foreground">{when}</TableCell>
          </Row>
        ))}
      </DataTable>
    </>
  );
}

export default function Leads({ section }: { section: string }) {
  if (section === "lists") return <Lists />;
  if (section === "research") return <Research />;
  if (section === "imports") return <Imports />;
  return <AllLeads />;
}

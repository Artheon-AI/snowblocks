// PROTOTYPE ONLY. CRM: companies, people, a deals pipeline and tasks. Synthetic data.
// The same block exists in two workspaces with different data, so rows come from `recordsIn`
// first and filler follows.
import { Plus } from "lucide-react";

import { cn } from "@/lib/utils";

import { recordsIn, type RecordItem } from "../data";
import { openRecord } from "../nav";
import { ActorAvatar } from "../shared/identity";
import { useProto } from "../state";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { TableCell } from "../ui/table";
import {
  byWs,
  Count,
  DataTable,
  field,
  Filter,
  linked,
  Owner,
  personName,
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

const STAGE_TONE: Record<string, Tone> = {
  Lead: "muted",
  Qualified: "info",
  "Pilot proposed": "warning",
  Proposal: "warning",
  Negotiation: "warning",
  Customer: "success",
  Retainer: "success",
  Renewal: "info",
  Lost: "danger",
  "Closed won": "success",
};

// ---------------------------------------------------------------- companies

type Company = {
  key: string;
  record?: RecordItem;
  name: string;
  place: string;
  stage: string;
  owner: string;
  last: string;
  next: string;
  sequence?: string | undefined;
  deal?: string | undefined;
};

/** What the records do not say: last contact and next step, by record id. */
const COMPANY_EXTRA: Record<string, [last: string, next: string]> = {
  "company:halden": ["Yesterday, call with Ines", "Send pilot terms by Friday"],
  "company:northgate": ["3 days ago, email from Dalia", "Expansion call, 8 January"],
  "company:kestrel": ["Today, reply from Tomás", "Demo shift swaps on Thursday"],
  "company:lumen": ["Today, note from Jonas", "Answer on quarterly billing"],
  "company:brightwater": ["Last week, check-in", "Renewal call in January"],
  "company:osprey": ["2 weeks ago, intro email", ""],
  "company:marlow": ["Last month", ""],
  "company:halden-group": ["Today, call with Anneke", "Prepare the January review"],
  "company:pembroke": ["Yesterday, notes from Teo", "Send the audit proposal"],
  "company:sable": ["Last week, monthly check-in", "Check-in, 9 January"],
};

const company = (
  name: string,
  place: string,
  stage: string,
  owner: string,
  last: string,
  next: string,
): Company => ({ key: name, name, place, stage, owner, last, next });

const COMPANY_FILLER = {
  labs: [
    company(
      "Vintergatan Logistik",
      "3PL, Gothenburg",
      "Qualified",
      "Jonas Reiter",
      "2 days ago, email",
      "Book a discovery call",
    ),
    company(
      "Ashgrove Wholesale",
      "Food wholesale, Leeds",
      "Proposal",
      "Jonas Reiter",
      "Last week, call",
      "Follow up after holidays",
    ),
    company(
      "Nordhavn Cold Chain",
      "Cold storage, Aarhus",
      "Lead",
      "Mara Voss",
      "Never",
      "Research the second site",
    ),
    company(
      "Fjordline Cold Storage",
      "Cold storage, Bergen",
      "Customer",
      "Jonas Reiter",
      "Last month",
      "Quarterly review, February",
    ),
    company(
      "Brakel Distributie",
      "Distribution, Utrecht",
      "Qualified",
      "Mara Voss",
      "Monday, call with Lotte",
      "Call back in January",
    ),
    company(
      "Veldhoven Parts",
      "Spare parts, Eindhoven",
      "Lead",
      "Jonas Reiter",
      "Yesterday, no answer",
      "Try again Friday",
    ),
    company(
      "Corvid Foods",
      "Food distribution, Manchester",
      "Lead",
      "Mara Voss",
      "Never",
      "Confirm they run warehouses",
    ),
    company("Kettle & Crate", "Grocery delivery, Bristol", "Lead", "Jonas Reiter", "Never", ""),
    company("Lindqvist Freight", "Freight, Malmö", "Lost", "Jonas Reiter", "Last week, call", ""),
  ],
  advisory: [
    company(
      "Marrow & Finch",
      "Accountants, Ghent",
      "Proposal",
      "Teo Almeida",
      "Last week, workshop",
      "Send a scoped proposal",
    ),
    company("Oakhurst Trust", "Charity, Bristol", "Lead", "Mara Voss", "2 weeks ago, intro", ""),
  ],
  sandbox: [],
};

function fromCompany(record: RecordItem): Company {
  const [last, next] = COMPANY_EXTRA[record.ref] ?? [record.updated, ""];
  return {
    key: record.ref,
    record,
    name: record.title,
    place: record.subtitle,
    stage: field(record, "Stage") ?? record.status ?? "",
    owner: field(record, "Owner") ?? personName(record.owner),
    last: field(record, "Last contact") ?? last,
    next: field(record, "Next step") ?? next,
    sequence: linked(record, "sequence"),
    deal: linked(record, "deal"),
  };
}

function Companies() {
  const ws = useWs();
  const rows = [...recordsIn(ws, "crm", "companies").map(fromCompany), ...byWs(ws, COMPANY_FILLER)];
  const withSequences = rows.some((row) => row.sequence);
  return (
    <>
      <Toolbar>
        <SearchField placeholder="Search companies" />
        <Filter label="Stage" value="Any" />
        <Filter label="Owner" value="Anyone" />
        <Spacer />
        <Count>{ws === "labs" ? "86 companies" : ws === "advisory" ? "11 companies" : ""}</Count>
        <Button size="sm">
          <Plus data-icon="inline-start" />
          Add company
        </Button>
      </Toolbar>
      <DataTable
        head={
          <>
            <Th>Company</Th>
            <Th>Stage</Th>
            <Th className="@max-xl:hidden">Owner</Th>
            <Th className="@max-4xl:hidden">Last contact</Th>
            <Th className="@max-2xl:hidden">Next step</Th>
            {withSequences && <Th className="@max-5xl:hidden">Sequence</Th>}
          </>
        }
      >
        {rows.map((row) => (
          <Row key={row.key} record={row.record}>
            <TableCell className="max-w-60">
              <Stack title={<Primary record={row.record}>{row.name}</Primary>} sub={row.place} />
            </TableCell>
            <TableCell>
              <Status tone={STAGE_TONE[row.stage] ?? "muted"}>{row.stage}</Status>
            </TableCell>
            <TableCell className="@max-xl:hidden">
              <Owner name={row.owner} short />
            </TableCell>
            <TableCell className="text-muted-foreground @max-4xl:hidden">{row.last}</TableCell>
            <TableCell className="max-w-64 truncate @max-2xl:hidden">
              {row.next || <span className="text-muted-foreground">None</span>}
            </TableCell>
            {withSequences && (
              <TableCell className="max-w-48 @max-5xl:hidden">
                {row.sequence ? <XLink to={row.sequence} /> : null}
              </TableCell>
            )}
          </Row>
        ))}
      </DataTable>
    </>
  );
}

// ---------------------------------------------------------------- people

type PersonRow = {
  key: string;
  record?: RecordItem;
  name: string;
  title: string;
  company: string;
  companyRef?: string | undefined;
  email: string;
  last: string;
};

const person = (
  name: string,
  title: string,
  companyName: string,
  email: string,
  last: string,
): PersonRow => ({
  key: name,
  name,
  title,
  company: companyName,
  email,
  last,
});

const PEOPLE_FILLER = {
  labs: [
    person(
      "Sofie Lindahl",
      "Operations manager",
      "Vintergatan Logistik",
      "sofie@vintergatan.example",
      "2 days ago",
    ),
    person(
      "Owen Pryce",
      "Operations director",
      "Ashgrove Wholesale",
      "owen@ashgrove.example",
      "Last week",
    ),
    person(
      "Hanne Brekke",
      "Site manager",
      "Fjordline Cold Storage",
      "hanne@fjordline.example",
      "Yesterday",
    ),
    person("Lotte Vermeer", "COO", "Brakel Distributie", "lotte@brakel.example", "Monday"),
    person(
      "Daan Kuipers",
      "Head of Logistics",
      "Veldhoven Parts",
      "daan@veldhoven.example",
      "Yesterday",
    ),
    person("Freya Lund", "Planner", "Northgate Freight", "freya@northgate.example", "Last month"),
    person("Callum Reid", "Finance director", "Lumen & Rye", "callum@lumenrye.example", "Today"),
  ],
  advisory: [
    person("Pieter Claes", "Partner", "Sable & Stone", "pieter@sablestone.example", "Last week"),
    person(
      "Harriet Moss",
      "Managing partner",
      "Pembroke Legal",
      "harriet@pembroke.example",
      "Yesterday",
    ),
  ],
  sandbox: [],
};

function fromPerson(record: RecordItem): PersonRow {
  const [title] = record.subtitle.split(", ");
  return {
    key: record.ref,
    record,
    name: record.title,
    title: title ?? "",
    company: field(record, "Company") ?? "",
    companyRef: linked(record, "company"),
    email: field(record, "Email") ?? "",
    last: record.updated,
  };
}

function People() {
  const ws = useWs();
  const rows = [...recordsIn(ws, "crm", "people").map(fromPerson), ...byWs(ws, PEOPLE_FILLER)];
  return (
    <>
      <Toolbar>
        <SearchField placeholder="Search people" />
        <Filter label="Company" value="Any" />
        <Spacer />
        <Button size="sm" variant="outline">
          <Plus data-icon="inline-start" />
          Add person
        </Button>
      </Toolbar>
      <DataTable
        head={
          <>
            <Th>Name</Th>
            <Th className="@max-2xl:hidden">Company</Th>
            <Th className="@max-4xl:hidden">Email</Th>
            <Th>Last contact</Th>
          </>
        }
      >
        {rows.map((row) => (
          <Row key={row.key} record={row.record}>
            <TableCell className="max-w-64">
              <Stack title={<Primary record={row.record}>{row.name}</Primary>} sub={row.title} />
            </TableCell>
            <TableCell className="@max-2xl:hidden">
              {row.companyRef ? <XLink to={row.companyRef}>{row.company}</XLink> : row.company}
            </TableCell>
            <TableCell className="text-muted-foreground @max-4xl:hidden">{row.email}</TableCell>
            <TableCell className="text-muted-foreground">{row.last}</TableCell>
          </Row>
        ))}
      </DataTable>
    </>
  );
}

// ---------------------------------------------------------------- deals

type Deal = {
  key: string;
  record?: RecordItem;
  name: string;
  companyRef?: string | undefined;
  stage: string;
  value: number;
  owner: string;
  close: string;
};

const deal = (
  name: string,
  stage: string,
  value: number,
  owner: string,
  close: string,
  companyRef?: string,
): Deal => ({ key: name, name, stage, value, owner, close, companyRef });

const DEAL_FILLER = {
  labs: [
    deal(
      "Kestrel Payments, team plan",
      "Qualified",
      7200,
      "Mara Voss",
      "February",
      "company:kestrel",
    ),
    deal("Vintergatan Logistik, pilot", "Qualified", 12000, "Jonas Reiter", "March"),
    deal("Osprey Analytics, pilot", "Qualified", 6000, "Mara Voss", "March", "company:osprey"),
    deal("Ashgrove Wholesale, 25 seats", "Proposal", 8400, "Jonas Reiter", "31 January"),
    deal(
      "Brightwater Health, renewal",
      "Closed won",
      14400,
      "Priya Nair",
      "Won 9 December",
      "company:brightwater",
    ),
    deal("Fjordline Cold Storage, starter", "Closed won", 3600, "Jonas Reiter", "Won 2 December"),
  ],
  advisory: [
    deal("Marrow & Finch, process review", "Proposal", 8000, "Teo Almeida", "January"),
    deal(
      "Sable & Stone, 2027 retainer",
      "Closed won",
      36000,
      "Teo Almeida",
      "Won 1 December",
      "company:sable",
    ),
  ],
  sandbox: [],
};

const STAGES: Record<string, string[]> = {
  labs: ["Qualified", "Proposal", "Negotiation", "Closed won"],
  advisory: ["Proposal", "Renewal", "Closed won"],
};

function fromDeal(record: RecordItem): Deal {
  return {
    key: record.ref,
    record,
    name: record.title,
    companyRef: linked(record, "company"),
    stage: field(record, "Stage") ?? record.status ?? "",
    value: Number((field(record, "Value") ?? "0").replace(/\D+/g, "")),
    owner: field(record, "Owner") ?? personName(record.owner),
    close: field(record, "Close date") ?? "January",
  };
}

const euro = (value: number) => `€${value.toLocaleString("en-GB")}`;

function DealCard({ deal: item }: { deal: Deal }) {
  const peek = useProto((s) => s.peek);
  const ref = item.record?.ref;
  const [title, detail] = item.name.split(", ");
  return (
    <div
      onClick={ref ? () => openRecord(ref) : undefined}
      data-selected={ref && peek === ref ? "" : undefined}
      className={cn(
        "flex flex-col gap-(--space-2) rounded-lg border border-hair bg-card p-(--space-2-5) text-sm shadow-(--sh-card) data-selected:border-hair-3",
        ref && "cursor-pointer hover:border-hair-3",
      )}
    >
      <div className="flex min-w-0 flex-col leading-tight">
        <Primary record={item.record} className="truncate">
          {title}
        </Primary>
        <span className="mt-0.5 truncate text-xs text-muted-foreground">
          {detail ? `${detail.charAt(0).toUpperCase()}${detail.slice(1)}` : ""}
        </span>
      </div>
      <div className="flex items-center gap-2 text-xs">
        <span className="font-medium tabular-nums">{euro(item.value)}</span>
        <span className="truncate text-muted-foreground">{item.close}</span>
        <ActorAvatar who={{ type: "person", name: item.owner }} size="sm" className="ml-auto" />
      </div>
    </div>
  );
}

function Deals() {
  const ws = useWs();
  const deals = [...recordsIn(ws, "crm", "deals").map(fromDeal), ...byWs(ws, DEAL_FILLER)];
  const stages = STAGES[ws] ?? STAGES.labs ?? [];
  const open = deals.filter((item) => item.stage !== "Closed won");
  return (
    <>
      <Toolbar>
        <Filter label="Owner" value="Anyone" />
        <Filter label="Closing" value="Any time" />
        <Spacer />
        <Count>
          {open.length} open, {euro(open.reduce((sum, item) => sum + item.value, 0))}
        </Count>
        <Button size="sm">
          <Plus data-icon="inline-start" />
          New deal
        </Button>
      </Toolbar>
      <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto p-(--space-4) @max-2xl:p-(--space-3)">
        {stages.map((stage) => {
          const items = deals.filter((item) => item.stage === stage);
          const total = items.reduce((sum, item) => sum + item.value, 0);
          return (
            <section
              key={stage}
              aria-label={stage}
              className="flex w-64 min-w-56 shrink-0 flex-col gap-(--space-2) rounded-xl bg-(--wash) p-(--space-2) @2xl:flex-1"
            >
              <header className="flex items-center gap-2 px-1 pt-0.5 text-xs">
                <Status tone={STAGE_TONE[stage] ?? "muted"}>
                  <span className="font-medium">{stage}</span>
                </Status>
                <span className="text-muted-foreground tabular-nums">{items.length}</span>
                <span className="ml-auto text-muted-foreground tabular-nums">{euro(total)}</span>
              </header>
              {items.map((item) => (
                <DealCard key={item.key} deal={item} />
              ))}
            </section>
          );
        })}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- tasks

const TASKS = {
  labs: [
    ["Send pilot terms to Halden", "company:halden", "Today", "Mara Voss", false],
    ["Answer Lumen & Rye on quarterly billing", "deal:lumen-annual", "Today", "Mara Voss", false],
    ["Book the expansion call with Dalia", "person:dalia", "Tomorrow", "Jonas Reiter", false],
    ["Prepare the shift swaps demo for Kestrel", "company:kestrel", "Thursday", "Mara Voss", false],
    [
      "Check Brightwater seat count before renewal",
      "company:brightwater",
      "15 January",
      "Priya Nair",
      false,
    ],
    ["Log notes from the Northgate call", "company:northgate", "Monday", "Jonas Reiter", true],
  ],
  advisory: [
    [
      "Prepare the January review for Halden Group",
      "company:halden-group",
      "15 January",
      "Mara Voss",
      false,
    ],
    ["Send the audit proposal to Pembroke", "deal:pembroke-audit", "Friday", "Mara Voss", false],
  ],
  sandbox: [],
} satisfies Record<string, [string, string, string, string, boolean][]>;

function Tasks() {
  const ws = useWs();
  const rows = byWs(ws, TASKS);
  return (
    <>
      <Toolbar>
        <Filter label="Owner" value="Me" />
        <Filter label="Due" value="Any time" />
        <Spacer />
        <Button size="sm" variant="outline">
          <Plus data-icon="inline-start" />
          Add task
        </Button>
      </Toolbar>
      <DataTable
        head={
          <>
            <Th className="w-8" />
            <Th>Task</Th>
            <Th className="@max-2xl:hidden">About</Th>
            <Th>Due</Th>
            <Th className="@max-2xl:hidden">Owner</Th>
          </>
        }
      >
        {rows.map(([title, ref, due, owner, done]) => (
          <Row key={title}>
            <TableCell className="w-8 pr-0">
              <Checkbox defaultChecked={done} aria-label={`Mark ${title} done`} />
            </TableCell>
            <TableCell
              className={cn("max-w-80 truncate", done && "text-muted-foreground line-through")}
            >
              {title}
            </TableCell>
            <TableCell className="max-w-56 @max-2xl:hidden">
              <XLink to={ref} />
            </TableCell>
            <TableCell
              className={cn("tabular-nums", due === "Today" ? "" : "text-muted-foreground")}
            >
              {due}
            </TableCell>
            <TableCell className="@max-2xl:hidden">
              <Owner name={owner} short />
            </TableCell>
          </Row>
        ))}
      </DataTable>
    </>
  );
}

export default function Crm({ section }: { section: string }) {
  if (section === "people") return <People />;
  if (section === "deals") return <Deals />;
  if (section === "tasks") return <Tasks />;
  return <Companies />;
}

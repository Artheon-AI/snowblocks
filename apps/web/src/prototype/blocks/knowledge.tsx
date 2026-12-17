// PROTOTYPE ONLY. Knowledge: guides, decisions and the sources behind them. Synthetic data.
// The block exists in three workspaces, so rows come from `recordsIn` first and filler follows.
import { BookOpen, Plus } from "lucide-react";

import { recordsIn, type RecordItem } from "../data";
import { Button } from "../ui/button";
import { TableCell } from "../ui/table";
import {
  byWs,
  DataTable,
  field,
  Filter,
  Num,
  Owner,
  personName,
  Primary,
  Row,
  SearchField,
  SectionEmpty,
  Spacer,
  Status,
  Th,
  Toolbar,
  useWs,
  XLink,
  type Tone,
} from "./kit";

type Doc = {
  key: string;
  record?: RecordItem;
  title: string;
  kind: string;
  owner: string;
  updated: string;
  sources: number;
};

const doc = (
  title: string,
  kind: string,
  owner: string,
  updated: string,
  sources: number,
): Doc => ({
  key: title,
  title,
  kind,
  owner,
  updated,
  sources,
});

const GUIDES = {
  labs: [
    doc("How we run a pilot", "Guide", "Mara Voss", "3 days ago", 5),
    doc("Sales playbook for warehouse operators", "Guide", "Jonas Reiter", "Last week", 6),
    doc("Discount approvals", "Policy", "Priya Nair", "Last week", 4),
    doc("Onboarding checklist for new customers", "How-to", "Priya Nair", "2 weeks ago", 3),
    doc("Security answers for questionnaires", "Reference", "Mara Voss", "2 weeks ago", 7),
    doc("Support hours and escalation", "Policy", "Priya Nair", "Last month", 2),
    doc("Writing a case study", "How-to", "Jonas Reiter", "Last month", 2),
    doc("Brand voice and the words we use", "Guide", "Mara Voss", "2 months ago", 1),
  ],
  advisory: [
    doc("Engagement playbook", "Guide", "Mara Voss", "Last week", 4),
    doc("Operations review method", "How-to", "Mara Voss", "2 weeks ago", 3),
    doc("Retainer scope template", "Reference", "Teo Almeida", "Last month", 1),
  ],
  sandbox: [doc("Scratch notes on pricing ideas", "Note", "Mara Voss", "Yesterday", 0)],
};

function fromRecord(record: RecordItem): Doc {
  return {
    key: record.ref,
    record,
    title: record.title,
    kind: field(record, "Kind") ?? "Guide",
    owner: field(record, "Owner") ?? personName(record.owner),
    updated: record.updated,
    sources: Number((field(record, "Sources") ?? "0").replace(/\D+/g, "")),
  };
}

function Guides() {
  const ws = useWs();
  const rows = [...recordsIn(ws, "knowledge", "guides").map(fromRecord), ...byWs(ws, GUIDES)];
  return (
    <>
      <Toolbar>
        <SearchField placeholder="Search guides" />
        <Filter label="Kind" value="Any" />
        <Filter label="Owner" value="Anyone" />
        <Spacer />
        <Button size="sm">
          <Plus data-icon="inline-start" />
          New guide
        </Button>
      </Toolbar>
      <DataTable
        head={
          <>
            <Th>Title</Th>
            <Th className="@max-2xl:hidden">Kind</Th>
            <Th className="@max-2xl:hidden">Owner</Th>
            <Th>Updated</Th>
            <Th className="text-right @max-2xl:hidden">Linked sources</Th>
          </>
        }
      >
        {rows.map((row) => (
          <Row key={row.key} record={row.record}>
            <TableCell className="max-w-96">
              <span className="flex min-w-0 items-center gap-2">
                <BookOpen className="size-3.5 shrink-0 text-muted-foreground" />
                <Primary record={row.record} className="truncate">
                  {row.title}
                </Primary>
              </span>
            </TableCell>
            <TableCell className="text-muted-foreground @max-2xl:hidden">{row.kind}</TableCell>
            <TableCell className="@max-2xl:hidden">
              <Owner name={row.owner} short />
            </TableCell>
            <TableCell className="text-muted-foreground">{row.updated}</TableCell>
            <TableCell className="text-right @max-2xl:hidden">
              <Num className={row.sources ? "" : "text-muted-foreground"}>{row.sources}</Num>
            </TableCell>
          </Row>
        ))}
      </DataTable>
    </>
  );
}

const DECISIONS = {
  labs: [
    ["Cap pilot discounts at 20%", "Proposed", "Priya Nair", "Yesterday", "doc:pricing"],
    ["Pilots run for eight weeks, then convert or stop", "Active", "Mara Voss", "October", ""],
    ["Quarterly billing only on annual plans", "Proposed", "Jonas Reiter", "Today", "doc:pricing"],
    ["Support answers within one working day", "Active", "Priya Nair", "September", ""],
    ["No custom contracts under €10,000", "Active", "Mara Voss", "August", "doc:pricing"],
    ["Monthly plans billed by card only", "Replaced", "Mara Voss", "June", "doc:pricing"],
  ],
  advisory: [
    ["Retainers reviewed every quarter", "Active", "Mara Voss", "November", ""],
    ["Teo leads all audit work", "Active", "Mara Voss", "October", ""],
  ],
  sandbox: [],
} satisfies Record<string, [string, string, string, string, string][]>;

const DECISION_TONE: Record<string, Tone> = {
  Active: "success",
  Proposed: "warning",
  Replaced: "muted",
};

function Decisions() {
  const ws = useWs();
  const rows = byWs(ws, DECISIONS);
  if (rows.length === 0) {
    return (
      <SectionEmpty icon={<BookOpen />} title="No decisions yet">
        Record what was decided, by whom and why, so guides and agents can point back to it.
      </SectionEmpty>
    );
  }
  return (
    <>
      <Toolbar>
        <SearchField placeholder="Search decisions" />
        <Filter label="Status" value="Any" />
        <Spacer />
        <Button size="sm" variant="outline">
          <Plus data-icon="inline-start" />
          Record a decision
        </Button>
      </Toolbar>
      <DataTable
        head={
          <>
            <Th>Decision</Th>
            <Th>Status</Th>
            <Th className="@max-2xl:hidden">Decided by</Th>
            <Th className="@max-2xl:hidden">When</Th>
            <Th className="@max-4xl:hidden">Used in</Th>
          </>
        }
      >
        {rows.map(([title, status, by, when, guide]) => (
          <Row key={title}>
            <TableCell className="max-w-96 truncate font-medium">{title}</TableCell>
            <TableCell>
              <Status tone={DECISION_TONE[status] ?? "muted"}>{status}</Status>
            </TableCell>
            <TableCell className="@max-2xl:hidden">
              <Owner name={by} short />
            </TableCell>
            <TableCell className="text-muted-foreground @max-2xl:hidden">{when}</TableCell>
            <TableCell className="max-w-56 @max-4xl:hidden">
              {guide ? <XLink to={guide} /> : <span className="text-muted-foreground">None</span>}
            </TableCell>
          </Row>
        ))}
      </DataTable>
    </>
  );
}

const SOURCES = {
  labs: [
    ["Pilot terms with Ines Castell", "Meeting notes", "meeting:halden-intro", 2, "Today"],
    ["Halden Robotics, pilot proposal", "Deal", "deal:halden-pilot", 1, "Yesterday"],
    ["Lumen & Rye, annual plan", "Deal", "deal:lumen-annual", 1, "Today"],
    ["pricing-2026.pdf", "File", "", 3, "Last month"],
    ["Support ticket review, November", "Document", "", 1, "2 weeks ago"],
  ],
  advisory: [["Halden Group, interview notes", "Document", "", 2, "Yesterday"]],
  sandbox: [],
} satisfies Record<string, [string, string, string, number, string][]>;

function Sources() {
  const ws = useWs();
  const rows = byWs(ws, SOURCES);
  if (rows.length === 0) {
    return (
      <SectionEmpty icon={<BookOpen />} title="No sources yet">
        Sources are the meetings, deals and files a guide or decision is based on. Link one from any
        guide.
      </SectionEmpty>
    );
  }
  return (
    <>
      <Toolbar>
        <SearchField placeholder="Search sources" />
        <Filter label="Kind" value="Any" />
      </Toolbar>
      <DataTable
        head={
          <>
            <Th>Source</Th>
            <Th className="@max-2xl:hidden">Kind</Th>
            <Th className="text-right">Used in</Th>
            <Th className="@max-2xl:hidden">Added</Th>
          </>
        }
      >
        {rows.map(([title, kind, ref, used, added]) => (
          <Row key={title}>
            <TableCell className="max-w-96">
              {ref ? <XLink to={ref}>{title}</XLink> : title}
            </TableCell>
            <TableCell className="text-muted-foreground @max-2xl:hidden">{kind}</TableCell>
            <TableCell className="text-right tabular-nums">
              {used} {used === 1 ? "guide" : "guides"}
            </TableCell>
            <TableCell className="text-muted-foreground @max-2xl:hidden">{added}</TableCell>
          </Row>
        ))}
      </DataTable>
    </>
  );
}

export default function Knowledge({ section }: { section: string }) {
  if (section === "decisions") return <Decisions />;
  if (section === "sources") return <Sources />;
  return <Guides />;
}

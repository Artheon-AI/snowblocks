// PROTOTYPE ONLY. Automations: the list, a run log and approvals that live in the Inbox.
// Synthetic data.
import { ArrowRight, Plus } from "lucide-react";

import { NATIVE_BLOCKS, recordsIn, type RecordItem } from "../data";
import { go } from "../nav";
import { openWindow } from "./crm/actions";
import { BlockIcon, ActorAvatar } from "../shared/identity";
import { Button } from "../ui/button";
import { TableCell } from "../ui/table";
import {
  Count,
  DataTable,
  field,
  Filter,
  linked,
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

type Automation = {
  key: string;
  record?: RecordItem;
  name: string;
  about: string;
  trigger: string;
  actsIn: string[];
  lastRun: string;
  status: string;
  about2?: string | undefined;
};

const auto = (
  name: string,
  about: string,
  trigger: string,
  actsIn: string[],
  lastRun: string,
  status: string,
): Automation => ({ key: name, name, about, trigger, actsIn, lastRun, status });

const FILLER: Automation[] = [
  auto(
    "New lead research",
    "Researches each new lead and files it",
    "When a lead is added",
    ["Leads", "CRM"],
    "Today 08:40",
    "Waiting for you",
  ),
  auto(
    "Meeting follow-up",
    "Drafts a recap after external meetings",
    "When a meeting ends",
    ["Booking", "CRM"],
    "Yesterday 15:10",
    "Ran yesterday",
  ),
  auto(
    "Renewal reminders",
    "Flags customers renewing in 90 days",
    "Every day 08:00",
    ["CRM"],
    "Today 08:00",
    "Ran today",
  ),
  auto(
    "Inbound form triage",
    "Scores website sign-ups and assigns an owner",
    "When a form is sent",
    ["Leads", "CRM"],
    "Yesterday 17:22",
    "Failed",
  ),
  auto(
    "Weekly content digest",
    "Collects last week's results for the team",
    "Every Friday 16:00",
    ["Content"],
    "Last Friday",
    "Paused",
  ),
];

function fromRecord(record: RecordItem): Automation {
  return {
    key: record.ref,
    record,
    name: record.title,
    about: field(record, "Asks you")
      ? `Asks you ${field(record, "Asks you")?.toLowerCase() ?? ""}`
      : record.subtitle,
    trigger: field(record, "Trigger") ?? "",
    actsIn: (field(record, "Acts in") ?? "").split(", ").filter(Boolean),
    lastRun: field(record, "Last run") ?? "",
    status: record.status ?? "",
    about2: linked(record, "sequence"),
  };
}

const STATUS_TONE: Record<string, Tone> = {
  "Waiting for you": "warning",
  "Ran today": "success",
  "Ran yesterday": "success",
  Failed: "danger",
  Paused: "muted",
};

function BlockMarks({ names }: { names: string[] }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      {names.map((name) => {
        const block = Object.values(NATIVE_BLOCKS).find((entry) => entry.name === name);
        return (
          <span key={name} className="inline-flex items-center gap-1 text-muted-foreground">
            {block && <BlockIcon block={block} className="size-3.5" />}
            {name}
          </span>
        );
      })}
    </span>
  );
}

function All() {
  const ws = useWs();
  const rows = [...recordsIn(ws, "automations", "all").map(fromRecord), ...FILLER];
  return (
    <>
      <Toolbar>
        <SearchField placeholder="Search automations" />
        <Filter label="Status" value="Any" />
        <Spacer />
        <Count>2 waiting for you</Count>
        <Button size="sm" onClick={() => openWindow("tools")}>
          <Plus data-icon="inline-start" />
          New automation
        </Button>
      </Toolbar>
      <DataTable
        head={
          <>
            <Th>Automation</Th>
            <Th className="@max-4xl:hidden">Trigger</Th>
            <Th className="@max-2xl:hidden">Acts in</Th>
            <Th className="@max-4xl:hidden">Last run</Th>
            <Th>Status</Th>
          </>
        }
      >
        {rows.map((row) => (
          <Row key={row.key} record={row.record}>
            <TableCell className="max-w-80">
              <Stack
                title={<Primary record={row.record}>{row.name}</Primary>}
                sub={
                  row.about2 ? (
                    <span>
                      Sends <XLink to={row.about2} />
                    </span>
                  ) : (
                    row.about
                  )
                }
              />
            </TableCell>
            <TableCell className="text-muted-foreground @max-4xl:hidden">{row.trigger}</TableCell>
            <TableCell className="@max-2xl:hidden">
              <BlockMarks names={row.actsIn} />
            </TableCell>
            <TableCell className="max-w-56 truncate text-muted-foreground tabular-nums @max-4xl:hidden">
              {row.lastRun}
            </TableCell>
            <TableCell>
              <Status tone={STATUS_TONE[row.status] ?? "muted"}>{row.status}</Status>
            </TableCell>
          </Row>
        ))}
      </DataTable>
    </>
  );
}

const RUNS = [
  [
    "Today 09:02",
    "Weekly follow-up",
    "automation:weekly-follow-up",
    "Waiting for approval to send 42 follow-ups",
    "warning",
    "1 min",
  ],
  [
    "Today 08:40",
    "New lead research",
    "",
    "Asked which Halden Ines Castell belongs to",
    "warning",
    "12 s",
  ],
  ["Today 08:00", "Renewal reminders", "", "2 customers renew within 90 days", "success", "4 s"],
  [
    "Today 02:04",
    "Nightly enrichment",
    "automation:nightly-enrichment",
    "38 leads enriched, 2 failed",
    "warning",
    "4 min",
  ],
  [
    "Yesterday 17:22",
    "Inbound form triage",
    "",
    "Could not reach the form service",
    "danger",
    "30 s",
  ],
  ["Yesterday 15:10", "Meeting follow-up", "", "Drafted a recap for Fjordline", "success", "40 s"],
  [
    "Yesterday 02:05",
    "Nightly enrichment",
    "automation:nightly-enrichment",
    "41 leads enriched",
    "success",
    "5 min",
  ],
  [
    "Monday 09:06",
    "Weekly follow-up",
    "automation:weekly-follow-up",
    "Sent 31 follow-ups after your approval",
    "success",
    "6 min",
  ],
] as const;

function Runs() {
  return (
    <>
      <Toolbar>
        <Filter label="Automation" value="All" />
        <Filter label="Result" value="Any" />
      </Toolbar>
      <DataTable
        head={
          <>
            <Th>When</Th>
            <Th>Automation</Th>
            <Th className="@max-2xl:hidden">Result</Th>
            <Th className="text-right @max-2xl:hidden">Took</Th>
          </>
        }
      >
        {RUNS.map(([when, name, ref, result, tone, took]) => (
          <Row key={`${when}-${name}`}>
            <TableCell className="w-36 text-muted-foreground tabular-nums">{when}</TableCell>
            <TableCell className="font-medium">
              {ref ? <XLink to={ref}>{name}</XLink> : name}
            </TableCell>
            <TableCell className="max-w-96 truncate @max-2xl:hidden">
              <Status tone={tone}>{result}</Status>
            </TableCell>
            <TableCell className="text-right text-muted-foreground tabular-nums @max-2xl:hidden">
              {took}
            </TableCell>
          </Row>
        ))}
      </DataTable>
    </>
  );
}

const APPROVALS = [
  {
    inbox: "n-approve-followups",
    from: "Weekly follow-up",
    title: "Send 42 follow-ups in Seed-stage fintech intro?",
    summary: "The automation wants to send step 2 to 42 people. It asks above 20.",
    when: "09:02",
  },
  {
    inbox: "n-question-halden",
    from: "New lead research",
    title: "Two companies match Halden. Which one is this lead's?",
    summary: "Ines Castell could belong to Halden Robotics or Halden Group.",
    when: "08:40",
  },
];

function Approvals() {
  return (
    <>
      <Toolbar>
        <span className="text-xs text-muted-foreground">
          Decisions automations are waiting for. You answer them in the Inbox.
        </span>
      </Toolbar>
      <ul className="divide-y border-b">
        {APPROVALS.map((item) => (
          <li key={item.inbox}>
            <button
              type="button"
              onClick={() => go(`inbox/${item.inbox}`)}
              className="flex w-full items-start gap-3 px-(--space-4) py-(--space-3) text-left outline-none hover:bg-(--wash-hover) focus-visible:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset @max-2xl:px-3"
            >
              <ActorAvatar who={{ type: "automation", name: item.from }} />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
                <span className="flex items-baseline gap-2">
                  <span className="min-w-0 font-medium @max-2xl:line-clamp-2 @2xl:truncate">
                    {item.title}
                  </span>
                  <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
                    {item.when}
                  </span>
                </span>
                <span className="truncate text-muted-foreground">{item.summary}</span>
                <span className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground">
                  {item.from}
                  <span aria-hidden>·</span>
                  Answer in Inbox
                  <ArrowRight className="size-3" />
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

export default function Automations({ section }: { section: string }) {
  if (section === "runs") return <Runs />;
  if (section === "approvals") return <Approvals />;
  return <All />;
}

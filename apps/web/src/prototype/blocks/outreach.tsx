// PROTOTYPE ONLY. Outreach: sequences, replies, calls and templates. Synthetic data.
import { Mail, MessageSquare, Phone, Plus } from "lucide-react";

import { cn } from "@/lib/utils";

import { recordsIn, type RecordItem } from "../data";
import { ActorAvatar } from "../shared/identity";
import { Button } from "../ui/button";
import { InCrm } from "./crm/connect/lead";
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

type Channel = "Email" | "Call" | "LinkedIn";

const CHANNEL_ICON = { Email: Mail, Call: Phone, LinkedIn: MessageSquare } as const;

function Steps({ steps }: { steps: Channel[] }) {
  return (
    <span className="inline-flex items-center gap-1 text-muted-foreground">
      {steps.map((step, index) => {
        const Icon = CHANNEL_ICON[step];
        return (
          // oxlint-disable-next-line react/no-array-index-key
          <span key={index} className="inline-flex items-center gap-1">
            {index > 0 && <span className="h-px w-1.5 bg-border" />}
            <Icon className="size-3.5" aria-label={step} />
          </span>
        );
      })}
    </span>
  );
}

type Sequence = {
  key: string;
  record?: RecordItem;
  name: string;
  steps: Channel[];
  enrolled: number;
  replied: number;
  status: string;
  owner: string;
  automation?: string | undefined;
};

const SEQ_FILLER: Sequence[] = [
  {
    key: "nordics",
    name: "Nordic warehouse intro",
    steps: ["Email", "Email", "Call"],
    enrolled: 24,
    replied: 4,
    status: "Running",
    owner: "Jonas Reiter",
  },
  {
    key: "logimat",
    name: "LogiMat follow-up",
    steps: ["Email", "LinkedIn"],
    enrolled: 18,
    replied: 7,
    status: "Finished",
    owner: "Jonas Reiter",
  },
];

function fromRecord(record: RecordItem): Sequence {
  const steps = (field(record, "Steps") ?? "").split(", ").map((step): Channel => {
    const name = step.toLowerCase();
    return name === "call" ? "Call" : name === "linkedin" ? "LinkedIn" : "Email";
  });
  return {
    key: record.ref,
    record,
    name: record.title,
    steps,
    enrolled: Number(field(record, "Enrolled") ?? 0),
    replied: Number(field(record, "Replied") ?? 0),
    status: record.status ?? "",
    owner: record.ref === "sequence:pilot" ? "Mara Voss" : "Jonas Reiter",
    automation: linked(record, "automation"),
  };
}

const SEQ_TONE: Record<string, Tone> = {
  Running: "success",
  "Waiting for approval": "warning",
  Finished: "muted",
  Paused: "muted",
};

function Sequences() {
  const ws = useWs();
  const rows = [...recordsIn(ws, "outreach", "sequences").map(fromRecord), ...SEQ_FILLER];
  return (
    <>
      <Toolbar>
        <SearchField placeholder="Search sequences" />
        <Filter label="Status" value="Any" />
        <Filter label="Owner" value="Anyone" />
        <Spacer />
        <Count>102 people enrolled</Count>
        <Button size="sm">
          <Plus data-icon="inline-start" />
          New sequence
        </Button>
      </Toolbar>
      <DataTable
        head={
          <>
            <Th>Sequence</Th>
            <Th className="@max-2xl:hidden">Steps</Th>
            <Th className="text-right">Enrolled</Th>
            <Th className="text-right @max-2xl:hidden">Replied</Th>
            <Th className="@max-2xl:hidden">Reply rate</Th>
            <Th>Status</Th>
            <Th className="@max-4xl:hidden">Owner</Th>
          </>
        }
      >
        {rows.map((row) => {
          const rate = row.enrolled ? Math.round((row.replied / row.enrolled) * 100) : 0;
          return (
            <Row key={row.key} record={row.record}>
              <TableCell className="max-w-72">
                <Stack
                  title={<Primary record={row.record}>{row.name}</Primary>}
                  sub={
                    row.automation ? (
                      <span>
                        Sent by <XLink to={row.automation} />
                      </span>
                    ) : (
                      `${String(row.steps.length)} steps`
                    )
                  }
                />
              </TableCell>
              <TableCell className="@max-2xl:hidden">
                <Steps steps={row.steps} />
              </TableCell>
              <TableCell className="text-right">
                <Num>{row.enrolled}</Num>
              </TableCell>
              <TableCell className="text-right @max-2xl:hidden">
                <Num>{row.replied}</Num>
              </TableCell>
              <TableCell className="@max-2xl:hidden">
                <Meter value={rate} tone={rate >= 30 ? "success" : "neutral"} />
              </TableCell>
              <TableCell>
                <Status tone={SEQ_TONE[row.status] ?? "muted"}>{row.status}</Status>
              </TableCell>
              <TableCell className="@max-4xl:hidden">
                <Owner name={row.owner} short />
              </TableCell>
            </Row>
          );
        })}
      </DataTable>
    </>
  );
}

const REPLIES = [
  {
    who: "Tomás Ferreira",
    lead: "lead:tomas",
    company: "Kestrel Payments",
    sequence: "sequence:fintech",
    sequenceName: "Seed-stage fintech intro",
    text: "Timing is good. We are redoing rosters in January anyway. Can you show me how shift swaps work on Thursday?",
    label: "Interested",
    tone: "success" as Tone,
    when: "10:14",
    unread: true,
  },
  {
    who: "Hanne Brekke",
    company: "Fjordline Cold Storage",
    sequenceName: "Nordic warehouse intro",
    text: "Not right now. We signed a two-year contract in the spring. Try us again in Q3.",
    label: "Not now",
    tone: "muted" as Tone,
    when: "Yesterday",
    unread: true,
  },
  {
    who: "Owen Pryce",
    company: "Ashgrove Wholesale",
    sequenceName: "Nordic warehouse intro",
    text: "I am out of the office until 6 January with limited access to email.",
    label: "Out of office",
    tone: "muted" as Tone,
    when: "Monday",
    unread: false,
  },
];

function Replies() {
  return (
    <>
      <Toolbar>
        <Filter label="Show" value="Needs a reply" />
        <Filter label="Sequence" value="All" />
        <Spacer />
        <Count>3 replies this week</Count>
      </Toolbar>
      <ul className="divide-y">
        {REPLIES.map((reply) => (
          <li key={reply.who} className="flex gap-3 px-(--space-4) py-(--space-3) @max-2xl:px-3">
            <ActorAvatar who={{ type: "person", name: reply.who }} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2 text-sm">
                <span className={cn("truncate", reply.unread && "font-medium")}>
                  {reply.lead ? <XLink to={reply.lead}>{reply.who}</XLink> : reply.who}
                </span>
                <span className="truncate text-muted-foreground @max-2xl:hidden">
                  {reply.company}
                </span>
                <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
                  {reply.when}
                </span>
              </div>
              <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{reply.text}</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <Status tone={reply.tone}>{reply.label}</Status>
                <span>
                  In{" "}
                  {reply.sequence ? (
                    <XLink to={reply.sequence}>{reply.sequenceName}</XLink>
                  ) : (
                    reply.sequenceName
                  )}
                </span>
                <InCrm
                  person={{
                    name: reply.who,
                    lead: reply.lead,
                    company: reply.company,
                    from: "outreach",
                  }}
                  // Whoever wants to hear more is worth a deal, and the others only a look.
                  deal={reply.label === "Interested"}
                />
              </div>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

const CALLS = [
  [
    "Ines Castell",
    "Halden Robotics",
    "Pilot follow-up, step 2",
    "Booked a meeting",
    "success",
    "12:40",
    "Yesterday",
  ],
  [
    "Daan Kuipers",
    "Veldhoven Parts",
    "Nordic warehouse intro, step 3",
    "No answer",
    "muted",
    "0:00",
    "Yesterday",
  ],
  [
    "Owen Pryce",
    "Ashgrove Wholesale",
    "Nordic warehouse intro, step 3",
    "Left a voicemail",
    "muted",
    "0:48",
    "Monday",
  ],
  [
    "Lotte Vermeer",
    "Brakel Distributie",
    "Pilot follow-up, step 2",
    "Call back in January",
    "info",
    "4:15",
    "Monday",
  ],
  [
    "Rasmus Eklund",
    "Lindqvist Freight",
    "Nordic warehouse intro, step 3",
    "Not interested",
    "danger",
    "1:32",
    "Last week",
  ],
] as const;

function Calls() {
  return (
    <>
      <Toolbar>
        <Filter label="Outcome" value="Any" />
        <Filter label="By" value="Anyone" />
        <Spacer />
        <Count>4 calls due today</Count>
        <Button size="sm" variant="outline">
          <Phone data-icon="inline-start" />
          Start calling
        </Button>
      </Toolbar>
      <DataTable
        head={
          <>
            <Th>Person</Th>
            <Th className="@max-4xl:hidden">Step</Th>
            <Th>Outcome</Th>
            <Th className="text-right @max-2xl:hidden">Length</Th>
            <Th className="@max-2xl:hidden">When</Th>
          </>
        }
      >
        {CALLS.map(([who, company, step, outcome, tone, length, when]) => (
          <Row key={who}>
            <TableCell>
              <Stack title={<span className="font-medium">{who}</span>} sub={company} />
            </TableCell>
            <TableCell className="text-muted-foreground @max-4xl:hidden">{step}</TableCell>
            <TableCell>
              <Status tone={tone}>{outcome}</Status>
            </TableCell>
            <TableCell className="text-right tabular-nums @max-2xl:hidden">{length}</TableCell>
            <TableCell className="text-muted-foreground @max-2xl:hidden">{when}</TableCell>
          </Row>
        ))}
      </DataTable>
    </>
  );
}

const TEMPLATES = [
  ["First touch, operations lead", "Email", 3, "41%", "Mara Voss", "Last week"],
  ["Pilot terms recap", "Email", 1, "62%", "Mara Voss", "Yesterday"],
  ["Connection note, warehouse", "LinkedIn", 2, "28%", "Jonas Reiter", "2 weeks ago"],
  ["Voicemail, second attempt", "Call", 2, "", "Jonas Reiter", "Last month"],
  ["Break-up email", "Email", 4, "9%", "Jonas Reiter", "Last month"],
] as const;

function Templates() {
  return (
    <>
      <Toolbar>
        <SearchField placeholder="Search templates" />
        <Filter label="Channel" value="All" />
        <Spacer />
        <Button size="sm" variant="outline">
          New template
        </Button>
      </Toolbar>
      <DataTable
        head={
          <>
            <Th>Template</Th>
            <Th>Channel</Th>
            <Th className="text-right @max-2xl:hidden">Used in</Th>
            <Th className="text-right">Reply rate</Th>
            <Th className="@max-4xl:hidden">Owner</Th>
            <Th className="@max-2xl:hidden">Updated</Th>
          </>
        }
      >
        {TEMPLATES.map(([name, channel, used, rate, owner, updated]) => {
          const Icon = CHANNEL_ICON[channel];
          return (
            <Row key={name}>
              <TableCell className="font-medium">{name}</TableCell>
              <TableCell>
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <Icon className="size-3.5" />
                  {channel}
                </span>
              </TableCell>
              <TableCell className="text-right tabular-nums @max-2xl:hidden">
                {used} {used === 1 ? "sequence" : "sequences"}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {rate || <span className="text-muted-foreground">None</span>}
              </TableCell>
              <TableCell className="@max-4xl:hidden">
                <Owner name={owner} short />
              </TableCell>
              <TableCell className="text-muted-foreground @max-2xl:hidden">{updated}</TableCell>
            </Row>
          );
        })}
      </DataTable>
    </>
  );
}

export default function Outreach({ section }: { section: string }) {
  if (section === "replies") return <Replies />;
  if (section === "calls") return <Calls />;
  if (section === "templates") return <Templates />;
  return <Sequences />;
}

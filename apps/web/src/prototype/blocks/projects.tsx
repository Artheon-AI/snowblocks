// PROTOTYPE ONLY. Projects: active projects, my work and a roadmap. Synthetic data.
// The block exists in three workspaces, so rows come from `recordsIn` first and filler follows.
import { FolderKanban, Plus } from "lucide-react";

import { cn } from "@/lib/utils";

import { recordsIn, type RecordItem } from "../data";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { TableCell } from "../ui/table";
import { memberName } from "./crm/marks";
import { projectOf, recordsOf, useCrm } from "./crm/model";
import {
  byWs,
  DataTable,
  field,
  Filter,
  GroupLabel,
  linked,
  Meter,
  Owner,
  personName,
  Primary,
  Row,
  SearchField,
  SectionEmpty,
  Spacer,
  Stack,
  Status,
  Th,
  Toolbar,
  useWs,
  XLink,
  type Tone,
} from "./kit";

type Project = {
  key: string;
  record?: RecordItem;
  name: string;
  about: string;
  status: string;
  done: number;
  total: number;
  lead: string;
  due: string;
  client?: string | undefined;
};

const project = (
  name: string,
  about: string,
  status: string,
  done: number,
  total: number,
  lead: string,
  due: string,
  client?: string,
): Project => ({ key: name, name, about, status, done, total, lead, due, client });

const FILLER = {
  labs: [
    project("Shift swaps v2", "Product", "On track", 9, 20, "Mara Voss", "22 January"),
    project(
      "Northgate expansion rollout",
      "Customer",
      "At risk",
      2,
      8,
      "Jonas Reiter",
      "15 January",
      "company:northgate",
    ),
    project("Website refresh", "Marketing", "On track", 11, 15, "Priya Nair", "18 December"),
    project(
      "Security review for larger customers",
      "Internal",
      "Behind",
      4,
      22,
      "Mara Voss",
      "March",
    ),
  ],
  advisory: [
    project(
      "Pembroke Legal operations audit",
      "Proposal",
      "Not started",
      0,
      12,
      "Mara Voss",
      "February",
      "company:pembroke",
    ),
    project(
      "Sable & Stone, Q1 retainer",
      "Retainer",
      "On track",
      3,
      10,
      "Teo Almeida",
      "31 March",
      "company:sable",
    ),
  ],
  sandbox: [
    project("Try out project templates", "Scratch", "On track", 1, 5, "Mara Voss", "No date"),
  ],
};

/** Progress the records only describe in words, by record ref. */
const PROGRESS: Record<string, [done: number, total: number, due: string, about: string]> = {
  "project:halden-onboarding": [6, 14, "31 January", "Customer pilot"],
  "project:halden-ops-review": [3, 6, "29 January", "Client engagement, week 3 of 6"],
};

function fromRecord(record: RecordItem): Project {
  const [done, total, due, about] = PROGRESS[record.ref] ?? [0, 1, "", record.subtitle];
  return {
    key: record.ref,
    record,
    name: record.title,
    about,
    status: field(record, "Status") ?? record.status ?? "",
    done,
    total,
    lead: field(record, "Lead") ?? personName(record.owner),
    due: field(record, "Due") ?? due,
    client: linked(record, "company"),
  };
}

const STATUS_TONE: Record<string, Tone> = {
  "On track": "success",
  "At risk": "warning",
  Behind: "danger",
  "Not started": "muted",
};

function Active() {
  const ws = useWs();
  // Those that were started from a deal that was won.
  const fresh = recordsOf(useCrm(), "deal")
    .filter((deal) => deal.links?.includes(projectOf(deal)))
    .map((deal) =>
      project(
        deal.name,
        "Customer",
        "Not started",
        0,
        1,
        memberName(String(deal.values.owner ?? "")),
        "No date",
        typeof deal.values.company === "string" ? deal.values.company : undefined,
      ),
    );
  const rows = [
    ...fresh,
    ...recordsIn(ws, "projects", "active").map(fromRecord),
    ...byWs(ws, FILLER),
  ];
  return (
    <>
      <Toolbar>
        <SearchField placeholder="Search projects" />
        <Filter label="Lead" value="Anyone" />
        <Spacer />
        <Button size="sm">
          <Plus data-icon="inline-start" />
          New project
        </Button>
      </Toolbar>
      <DataTable
        head={
          <>
            <Th>Project</Th>
            <Th>Status</Th>
            <Th className="@max-2xl:hidden">Progress</Th>
            <Th className="@max-4xl:hidden">Client</Th>
            <Th className="@max-2xl:hidden">Lead</Th>
            <Th className="@max-2xl:hidden">Due</Th>
          </>
        }
      >
        {rows.map((row) => (
          <Row key={row.key} record={row.record}>
            <TableCell className="max-w-80">
              <Stack title={<Primary record={row.record}>{row.name}</Primary>} sub={row.about} />
            </TableCell>
            <TableCell>
              <Status tone={STATUS_TONE[row.status] ?? "muted"}>{row.status}</Status>
            </TableCell>
            <TableCell className="@max-2xl:hidden">
              <Meter
                value={Math.round((row.done / row.total) * 100)}
                label={`${String(row.done)} of ${String(row.total)}`}
              />
            </TableCell>
            <TableCell className="max-w-48 @max-4xl:hidden">
              {row.client ? (
                <XLink to={row.client} />
              ) : (
                <span className="text-muted-foreground">Internal</span>
              )}
            </TableCell>
            <TableCell className="@max-2xl:hidden">
              <Owner name={row.lead} short />
            </TableCell>
            <TableCell className="text-muted-foreground @max-2xl:hidden">{row.due}</TableCell>
          </Row>
        ))}
      </DataTable>
    </>
  );
}

type Task = [title: string, project: string, due: string, done: boolean, ref?: string];

const MINE: Record<string, { group: string; tasks: Task[] }[]> = {
  labs: [
    {
      group: "Today",
      tasks: [
        [
          "Review the pilot onboarding checklist",
          "Halden pilot onboarding",
          "Today",
          false,
          "project:halden-onboarding",
        ],
        ["Write release notes for swap requests", "Shift swaps v2", "Today", false],
        [
          "Confirm training dates with Halden",
          "Halden pilot onboarding",
          "Today",
          true,
          "project:halden-onboarding",
        ],
      ],
    },
    {
      group: "This week",
      tasks: [
        ["Approve the new pricing page copy", "Website refresh", "Friday", false],
        [
          "List the policies a security review asks for",
          "Security review for larger customers",
          "Friday",
          false,
        ],
        ["Plan the Northgate training session", "Northgate expansion rollout", "Thursday", false],
      ],
    },
    {
      group: "Later",
      tasks: [
        ["Decide on swap approval rules", "Shift swaps v2", "5 January", false],
        [
          "Write the pilot wrap-up template",
          "Halden pilot onboarding",
          "12 January",
          false,
          "project:halden-onboarding",
        ],
        [
          "Pick a vendor for penetration testing",
          "Security review for larger customers",
          "February",
          false,
        ],
      ],
    },
  ],
  advisory: [
    {
      group: "This week",
      tasks: [
        [
          "Prepare week 4 interviews",
          "Halden Group operations review",
          "Thursday",
          false,
          "project:halden-ops-review",
        ],
        ["Draft the audit plan for Pembroke", "Pembroke Legal operations audit", "Friday", false],
      ],
    },
  ],
  sandbox: [
    {
      group: "Later",
      tasks: [["Compare two project templates", "Try out project templates", "No date", false]],
    },
  ],
};

function Mine() {
  const ws = useWs();
  const groups = MINE[ws] ?? [];
  if (groups.length === 0) {
    return (
      <SectionEmpty icon={<FolderKanban />} title="Nothing assigned to you">
        Tasks from any project that are assigned to you collect here.
      </SectionEmpty>
    );
  }
  return (
    <>
      <Toolbar>
        <Filter label="Show" value="Open and done today" />
        <Spacer />
        <Button size="sm" variant="outline">
          <Plus data-icon="inline-start" />
          Add task
        </Button>
      </Toolbar>
      <div className="pb-(--space-6)">
        {groups.map(({ group, tasks }) => (
          <section key={group}>
            <GroupLabel aside={tasks.length}>{group}</GroupLabel>
            <ul className="border-y">
              {tasks.map(([title, projectName, due, done, ref]) => (
                <li
                  key={title}
                  className="flex h-(--line-h) items-center gap-3 border-b px-(--space-4) text-sm last:border-b-0 @max-2xl:px-3"
                >
                  <Checkbox defaultChecked={done} aria-label={`Mark ${title} done`} />
                  <span
                    className={cn(
                      "min-w-0 flex-1 truncate",
                      done && "text-muted-foreground line-through",
                    )}
                  >
                    {title}
                  </span>
                  <span className="max-w-60 truncate text-xs @max-2xl:hidden">
                    {ref ? (
                      <XLink to={ref}>{projectName}</XLink>
                    ) : (
                      <span className="text-muted-foreground">{projectName}</span>
                    )}
                  </span>
                  <span
                    className={cn(
                      "w-20 shrink-0 text-right text-xs tabular-nums",
                      due === "Today" ? "font-medium" : "text-muted-foreground",
                    )}
                  >
                    {due}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}

const ROADMAP = {
  labs: [
    ["Shift swaps v2", "Q1 2027", "In progress", "Mara Voss"],
    ["Team calendars", "Q1 2027", "Planned", "Mara Voss"],
    ["Payroll export", "Q2 2027", "Planned", "Priya Nair"],
    ["Mobile clock-in", "Q2 2027", "Exploring", "Jonas Reiter"],
    ["Multi-site planning", "Q3 2027", "Exploring", "Mara Voss"],
  ],
  advisory: [["Packaged operations review", "Q1 2027", "Planned", "Mara Voss"]],
  sandbox: [],
} satisfies Record<string, [string, string, string, string][]>;

const ROADMAP_TONE: Record<string, Tone> = {
  "In progress": "info",
  Planned: "neutral",
  Exploring: "muted",
};

function Roadmap() {
  const ws = useWs();
  const rows = byWs(ws, ROADMAP);
  if (rows.length === 0) {
    return (
      <SectionEmpty icon={<FolderKanban />} title="No roadmap yet">
        Add the bigger pieces of work you plan for the coming quarters. Each can grow into a
        project.
      </SectionEmpty>
    );
  }
  return (
    <>
      <Toolbar>
        <Filter label="Quarter" value="All" />
      </Toolbar>
      <DataTable
        head={
          <>
            <Th>Initiative</Th>
            <Th>Quarter</Th>
            <Th>Status</Th>
            <Th className="@max-2xl:hidden">Lead</Th>
          </>
        }
      >
        {rows.map(([name, quarter, status, lead]) => (
          <Row key={name}>
            <TableCell className="font-medium">{name}</TableCell>
            <TableCell className="tabular-nums">{quarter}</TableCell>
            <TableCell>
              <Status tone={ROADMAP_TONE[status] ?? "muted"}>{status}</Status>
            </TableCell>
            <TableCell className="@max-2xl:hidden">
              <Owner name={lead} short />
            </TableCell>
          </Row>
        ))}
      </DataTable>
    </>
  );
}

export default function Projects({ section }: { section: string }) {
  if (section === "mine") return <Mine />;
  if (section === "roadmap") return <Roadmap />;
  return <Active />;
}

// PROTOTYPE ONLY. Blocks not built by Snowblocks: Renewal radar (custom) and Investor updates
// (community). Each says what kind of block it is in one quiet line. Synthetic data.
import { Send, TriangleAlert } from "lucide-react";

import type { Block } from "../data";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import { TableCell } from "../ui/table";
import {
  Count,
  DataTable,
  Filter,
  KindLine,
  Num,
  Owner,
  Row,
  Spacer,
  Stack,
  Status,
  Th,
  Toolbar,
  XLink,
  type Tone,
} from "./kit";

// ---------------------------------------------------------------- renewal radar

const RENEWALS = [
  [
    "Fjordline Cold Storage",
    "",
    "9 January",
    24,
    3600,
    38,
    "Logins down 40%, their main user left",
    "Jonas Reiter",
  ],
  [
    "Brightwater Health",
    "company:brightwater",
    "2 February",
    48,
    14400,
    82,
    "22 of 24 seats in use",
    "Priya Nair",
  ],
  [
    "Tessel Bakeries",
    "",
    "28 February",
    74,
    6000,
    76,
    "Asked about the payroll export",
    "Priya Nair",
  ],
  [
    "Corran Marine",
    "",
    "3 March",
    77,
    4800,
    57,
    "Two support tickets open for a week",
    "Jonas Reiter",
  ],
  [
    "Northgate Freight",
    "company:northgate",
    "14 March",
    88,
    19200,
    64,
    "Use down 12% since November, expansion deal open",
    "Jonas Reiter",
  ],
] as const;

function health(score: number): [string, Tone] {
  if (score >= 70) return ["Healthy", "success"];
  if (score >= 50) return ["Watch", "warning"];
  return ["At risk", "danger"];
}

const euro = (value: number) => `€${value.toLocaleString("en-GB")}`;

function Radar() {
  const total = RENEWALS.reduce((sum, row) => sum + row[4], 0);
  return (
    <>
      <Toolbar>
        <Filter label="Window" value="Next 90 days" />
        <Filter label="Health" value="Any" />
        <Spacer />
        <Count>
          {RENEWALS.length} renewals, {euro(total)} a year
        </Count>
      </Toolbar>
      <DataTable
        head={
          <>
            <Th>Customer</Th>
            <Th>Renews</Th>
            <Th className="text-right @max-2xl:hidden">Annual value</Th>
            <Th>Health</Th>
            <Th className="@max-4xl:hidden">Signal</Th>
            <Th className="@max-2xl:hidden">Owner</Th>
          </>
        }
      >
        {RENEWALS.map(([name, ref, date, days, value, score, signal, owner]) => {
          const [word, tone] = health(score);
          return (
            <Row key={name}>
              <TableCell className="max-w-56 font-medium">
                {ref ? <XLink to={ref}>{name}</XLink> : name}
              </TableCell>
              <TableCell>
                <Stack title={date} sub={<Num>in {days} days</Num>} />
              </TableCell>
              <TableCell className="text-right @max-2xl:hidden">
                <Num>{euro(value)}</Num>
              </TableCell>
              <TableCell>
                <span className="inline-flex items-center gap-2">
                  <Num className="w-5 text-right font-medium">{score}</Num>
                  <Status tone={tone}>{word}</Status>
                </span>
              </TableCell>
              <TableCell className="max-w-80 truncate text-muted-foreground @max-4xl:hidden">
                {signal}
              </TableCell>
              <TableCell className="@max-2xl:hidden">
                <Owner name={owner} short />
              </TableCell>
            </Row>
          );
        })}
      </DataTable>
    </>
  );
}

const RULES = [
  ["Seats in use below 60%", "Health minus 20", true],
  ["No login by the main user for 14 days", "Health minus 25", true],
  ["Support ticket open longer than 5 days", "Health minus 10", true],
  ["An open expansion deal in CRM", "Health plus 10", true],
  ["Invoice paid late in Stripe", "Health minus 15", false],
] as const;

function Rules() {
  return (
    <>
      <Toolbar>
        <span className="text-xs text-muted-foreground">
          Every customer starts at 100. Rules run each morning at 07:00.
        </span>
      </Toolbar>
      <DataTable
        head={
          <>
            <Th>When</Th>
            <Th>Effect</Th>
            <Th className="text-right">On</Th>
          </>
        }
      >
        {RULES.map(([when, effect, on]) => (
          <Row key={when}>
            <TableCell className="font-medium">{when}</TableCell>
            <TableCell className="text-muted-foreground tabular-nums">{effect}</TableCell>
            <TableCell className="text-right">
              <Switch size="sm" defaultChecked={on} aria-label={when} />
            </TableCell>
          </Row>
        ))}
      </DataTable>
    </>
  );
}

// ---------------------------------------------------------------- investor updates

const FIGURES = [
  ["Monthly revenue", "€21,400", "+8% on November"],
  ["Customers", "14", "2 new, none lost"],
  ["Open pipeline", "€85,200", "7 deals"],
  ["Projects on track", "3 of 5", "1 at risk"],
] as const;

const PAST = [
  ["November 2026", "4 December", 12, 10, 2],
  ["October 2026", "5 November", 12, 11, 4],
  ["September 2026", "3 October", 11, 9, 1],
  ["August 2026", "5 September", 11, 8, 0],
] as const;

function Updates() {
  return (
    <div className="flex flex-col gap-(--space-6) p-(--space-4) @max-2xl:p-(--space-3)">
      <section className="rounded-xl border">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-(--space-2) border-b px-(--space-4) py-(--space-3)">
          <div className="flex min-w-0 flex-col">
            <span className="text-sm font-medium">December 2026 update</span>
            <span className="text-xs text-muted-foreground">
              Drafted today from CRM, Projects and Stripe. Not sent.
            </span>
          </div>
          <Spacer />
          <Button size="sm" variant="outline">
            Edit draft
          </Button>
          <Button size="sm">
            <Send data-icon="inline-start" />
            Send to 12
          </Button>
        </div>
        <dl className="grid grid-cols-2 divide-x divide-y @2xl:grid-cols-4 @2xl:divide-y-0">
          {FIGURES.map(([label, value, note]) => (
            <div key={label} className="flex flex-col gap-0.5 px-(--space-4) py-(--space-3)">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="text-base font-medium tabular-nums">{value}</dd>
              <dd className="text-xs text-muted-foreground">{note}</dd>
            </div>
          ))}
        </dl>
        <p className="flex items-start gap-2 border-t px-(--space-4) py-(--space-2-5) text-xs text-muted-foreground">
          <TriangleAlert className="mt-px size-3.5 shrink-0 text-warning" />
          Revenue is from 15 December. The Stripe connection expired, so it was not refreshed.
        </p>
      </section>
      <section>
        <h2 className="mb-1 text-xs font-medium text-muted-foreground">Sent</h2>
        <div className="-mx-4 @max-2xl:-mx-3">
          <DataTable
            head={
              <>
                <Th>Update</Th>
                <Th className="@max-2xl:hidden">Sent</Th>
                <Th className="text-right">Opened</Th>
                <Th className="text-right">Replies</Th>
              </>
            }
          >
            {PAST.map(([month, sent, recipients, opened, replies]) => (
              <Row key={month}>
                <TableCell className="font-medium">{month}</TableCell>
                <TableCell className="text-muted-foreground @max-2xl:hidden">{sent}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {opened} of {recipients}
                </TableCell>
                <TableCell className="text-right tabular-nums">{replies}</TableCell>
              </Row>
            ))}
          </DataTable>
        </div>
      </section>
    </div>
  );
}

const RECIPIENTS = [
  ["Elin Sandvik", "Saltmarsh Capital", "elin@saltmarsh.example", "Lead investor", "4 December"],
  ["Marcus Odell", "Saltmarsh Capital", "marcus@saltmarsh.example", "Investor", "5 December"],
  ["Ruth Abernethy", "Quillon Seed", "ruth@quillon.example", "Investor", "4 December"],
  ["Tobias Wren", "Angel", "tobias@wren.example", "Angel", "6 December"],
  ["Nadia Farouk", "Ostend Angels", "nadia@ostend-angels.example", "Angel", "Not opened"],
  ["Jonas Reiter", "Tidewater Labs", "jonas@tidewater.example", "Team", "4 December"],
] as const;

function Recipients() {
  return (
    <>
      <Toolbar>
        <Spacer />
        <Button size="sm" variant="outline">
          Add recipient
        </Button>
      </Toolbar>
      <DataTable
        head={
          <>
            <Th>Name</Th>
            <Th className="@max-4xl:hidden">Email</Th>
            <Th className="@max-2xl:hidden">Role</Th>
            <Th>Last opened</Th>
          </>
        }
      >
        {RECIPIENTS.map(([name, firm, email, role, opened]) => (
          <Row key={email}>
            <TableCell>
              <Stack title={<span className="font-medium">{name}</span>} sub={firm} />
            </TableCell>
            <TableCell className="text-muted-foreground @max-4xl:hidden">{email}</TableCell>
            <TableCell className="text-muted-foreground @max-2xl:hidden">{role}</TableCell>
            <TableCell
              className={opened === "Not opened" ? "text-muted-foreground" : "tabular-nums"}
            >
              {opened}
            </TableCell>
          </Row>
        ))}
      </DataTable>
    </>
  );
}

export function RenewalRadar({ block, section }: { block: Block; section: string }) {
  return (
    <>
      <KindLine block={block} />
      {section === "rules" ? <Rules /> : <Radar />}
    </>
  );
}

export function InvestorUpdates({ block, section }: { block: Block; section: string }) {
  return (
    <>
      <KindLine block={block} />
      {section === "recipients" ? <Recipients /> : <Updates />}
    </>
  );
}

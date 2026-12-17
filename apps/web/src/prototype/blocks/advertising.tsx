// PROTOTYPE ONLY. Advertising: campaigns, budgets and results. Synthetic data.
import { Plus } from "lucide-react";

import { Button } from "../ui/button";
import { TableCell } from "../ui/table";
import {
  Count,
  DataTable,
  Filter,
  Meter,
  Num,
  Row,
  SearchField,
  Spacer,
  Stack,
  Status,
  Th,
  Toolbar,
  type Tone,
} from "./kit";

const CAMPAIGNS = [
  ["Warehouse managers, Benelux", "LinkedIn", "Running", 1500, 1120, 23, "Leads"],
  ["Shift planning software", "Search", "Running", 2000, 1684, 41, "Leads"],
  ["Retarget pricing page visitors", "Social", "Running", 600, 212, 6, "Leads"],
  ["Case study: Northgate Freight", "LinkedIn", "Scheduled", 800, 0, 0, "Leads"],
  ["Peak season webinar", "Social", "Paused", 900, 655, 37, "Sign-ups"],
  ["Rostering keywords, UK", "Search", "Ended", 1200, 1200, 18, "Leads"],
] as const;

const TONE: Record<string, Tone> = {
  Running: "success",
  Scheduled: "info",
  Paused: "muted",
  Ended: "muted",
};

const euro = (value: number) => `€${value.toLocaleString("en-GB")}`;

function Campaigns() {
  const spend = CAMPAIGNS.reduce((sum, row) => sum + row[4], 0);
  const results = CAMPAIGNS.reduce((sum, row) => sum + row[5], 0);
  return (
    <>
      <Toolbar>
        <SearchField placeholder="Search campaigns" />
        <Filter label="Platform" value="All" />
        <Filter label="Period" value="December" />
        <Spacer />
        <Count>
          {euro(spend)} spent, {results} results, {euro(Math.round(spend / results))} each
        </Count>
        <Button size="sm">
          <Plus data-icon="inline-start" />
          New campaign
        </Button>
      </Toolbar>
      <DataTable
        head={
          <>
            <Th>Campaign</Th>
            <Th>Status</Th>
            <Th className="text-right @max-2xl:hidden">Budget</Th>
            <Th className="@max-2xl:hidden">Spent</Th>
            <Th className="text-right">Results</Th>
            <Th className="text-right @max-4xl:hidden">Cost per result</Th>
          </>
        }
      >
        {CAMPAIGNS.map(([name, platform, status, budget, spent, count, goal]) => (
          <Row key={name}>
            <TableCell className="max-w-80">
              <Stack
                title={<span className="font-medium">{name}</span>}
                sub={`${platform}, ${goal.toLowerCase()}`}
              />
            </TableCell>
            <TableCell>
              <Status tone={TONE[status] ?? "muted"}>{status}</Status>
            </TableCell>
            <TableCell className="text-right @max-2xl:hidden">
              <Num>{euro(budget)}</Num>
            </TableCell>
            <TableCell className="@max-2xl:hidden">
              <Meter
                value={Math.round((spent / budget) * 100)}
                label={<span className="w-14 text-right">{euro(spent)}</span>}
                tone={spent >= budget ? "warning" : "neutral"}
              />
            </TableCell>
            <TableCell className="text-right">
              <Num>{count}</Num>
            </TableCell>
            <TableCell className="text-right @max-4xl:hidden">
              <Num className={count ? "" : "text-muted-foreground"}>
                {count ? euro(Math.round(spent / count)) : "None yet"}
              </Num>
            </TableCell>
          </Row>
        ))}
      </DataTable>
    </>
  );
}

const BUDGETS = [
  ["LinkedIn", 2300, 1120, "Mara Voss"],
  ["Search", 3200, 2884, "Jonas Reiter"],
  ["Social", 1500, 867, "Priya Nair"],
] as const;

function Budgets() {
  return (
    <>
      <Toolbar>
        <Filter label="Month" value="December" />
        <Spacer />
        <Count>€7,000 a month across 3 platforms</Count>
      </Toolbar>
      <DataTable
        head={
          <>
            <Th>Platform</Th>
            <Th className="text-right">Monthly budget</Th>
            <Th>Used</Th>
            <Th className="text-right @max-2xl:hidden">Left</Th>
            <Th className="@max-2xl:hidden">Approves changes</Th>
          </>
        }
      >
        {BUDGETS.map(([platform, budget, used, owner]) => {
          const share = Math.round((used / budget) * 100);
          return (
            <Row key={platform}>
              <TableCell className="font-medium">{platform}</TableCell>
              <TableCell className="text-right tabular-nums">{euro(budget)}</TableCell>
              <TableCell>
                <Meter value={share} tone={share > 85 ? "warning" : "neutral"} />
              </TableCell>
              <TableCell className="text-right tabular-nums @max-2xl:hidden">
                {euro(budget - used)}
              </TableCell>
              <TableCell className="text-muted-foreground @max-2xl:hidden">{owner}</TableCell>
            </Row>
          );
        })}
      </DataTable>
    </>
  );
}

const WEEKS = [
  ["7 to 13 December", "€1,240", 31, "€40", "2.1%"],
  ["30 Nov to 6 Dec", "€1,105", 24, "€46", "1.8%"],
  ["23 to 29 November", "€980", 19, "€52", "1.6%"],
  ["16 to 22 November", "€1,020", 22, "€46", "1.7%"],
] as const;

function Results() {
  return (
    <>
      <Toolbar>
        <Filter label="Platform" value="All" />
        <Filter label="Group by" value="Week" />
      </Toolbar>
      <DataTable
        head={
          <>
            <Th>Week</Th>
            <Th className="text-right">Spent</Th>
            <Th className="text-right">Results</Th>
            <Th className="text-right">Cost per result</Th>
            <Th className="text-right @max-2xl:hidden">Click rate</Th>
          </>
        }
      >
        {WEEKS.map(([week, spent, results, cost, rate]) => (
          <Row key={week}>
            <TableCell className="font-medium">{week}</TableCell>
            <TableCell className="text-right tabular-nums">{spent}</TableCell>
            <TableCell className="text-right tabular-nums">{results}</TableCell>
            <TableCell className="text-right tabular-nums">{cost}</TableCell>
            <TableCell className="text-right tabular-nums @max-2xl:hidden">{rate}</TableCell>
          </Row>
        ))}
      </DataTable>
    </>
  );
}

export default function Advertising({ section }: { section: string }) {
  if (section === "budgets") return <Budgets />;
  if (section === "results") return <Results />;
  return <Campaigns />;
}

// PROTOTYPE ONLY. Home variation "dashboard" ("Numbers"): a cross-block GTM and operations
// dashboard with selectable period, pipeline trend, stage breakdown, funnel, sequences and projects.
import { ArrowRight, Minus, TrendingDown, TrendingUp } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

import type { Block } from "../data";
import { go, useBlocks } from "../nav";
import { BlockIcon } from "../shared/identity";
import { useProto } from "../state";
import { Badge } from "../ui/badge";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "../ui/card";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import {
  DEALS,
  euro,
  FUNNEL,
  PERIODS,
  PIPELINE_TREND,
  PROJECTS,
  SEQUENCES,
  STAGES,
  STATS,
  type Deal,
  type FunnelStep,
  type Period,
  type Project,
  type Sequence,
  type Stat,
  type TrendPoint,
} from "./home-data";
import { HomeCanvas, jump, Lead, QuietWorkspaceFallback, RowButton, TextLink } from "./home-parts";

export default function HomeDashboard() {
  const ws = useProto((s) => s.ws);
  const blocks = useBlocks();
  const [period, setPeriod] = useState<Period>("30d");

  const installed = new Set(blocks.map((block) => block.id));
  const blockById = new Map(blocks.map((block) => [block.id, block]));

  const stats = (STATS[ws] ?? []).filter((stat) => installed.has(stat.block));
  const hasCrm = installed.has("crm");
  const deals = hasCrm ? (DEALS[ws] ?? []) : [];
  const stages = hasCrm ? (STAGES[ws] ?? []) : [];
  const trendPoints = hasCrm ? (PIPELINE_TREND[ws]?.[period] ?? []) : [];
  const funnelSteps = (FUNNEL[ws] ?? []).filter((step) => installed.has(step.block));
  const sequences = installed.has("outreach") ? (SEQUENCES[ws] ?? []) : [];
  const projects = installed.has("projects") ? (PROJECTS[ws] ?? []) : [];

  const hasAnyData =
    stats.length > 0 ||
    deals.length > 0 ||
    funnelSteps.length >= 2 ||
    sequences.length > 0 ||
    projects.length > 0;

  const periodMeta = PERIODS.find((entry) => entry.id === period) ?? PERIODS[1];

  return (
    <HomeCanvas maxWidth="max-w-[78rem]">
      <Lead
        action={
          hasAnyData ? (
            <ToggleGroup
              aria-label="Time period"
              variant="outline"
              size="sm"
              spacing={0}
              value={[period]}
              onValueChange={(next) => {
                const chosen = next[0] as Period | undefined;
                if (chosen) setPeriod(chosen);
              }}
            >
              {PERIODS.map((entry) => (
                <ToggleGroupItem key={entry.id} value={entry.id} className="px-2.5 text-xs">
                  {entry.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          ) : undefined
        }
      />

      {!hasAnyData ? (
        <QuietWorkspaceFallback
          blocks={blocks}
          reason={
            blocks.every((block) => block.kind === "external")
              ? "External apps keep their metrics in their own tools. Add a native block such as CRM, Leads or Projects to see live numbers here."
              : "There are no metrics to chart in this workspace yet. Open a block to add records, or add CRM and Projects from the catalogue."
          }
        />
      ) : (
        <div className="flex flex-col gap-5">
          {stats.length > 0 && (
            <StatStrip
              stats={stats}
              period={period}
              beforeLabel={periodMeta?.before ?? "the period before"}
              blockById={blockById}
            />
          )}

          {hasCrm && (trendPoints.length > 0 || deals.length > 0) && (
            <div
              className={cn(
                "grid gap-4",
                trendPoints.length > 0 && deals.length > 0
                  ? "grid-cols-1 @4xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]"
                  : "grid-cols-1",
              )}
            >
              {trendPoints.length > 0 && <PipelineTrendCard points={trendPoints} period={period} />}
              {deals.length > 0 && <PipelineStagesCard deals={deals} stages={stages} />}
            </div>
          )}

          {(funnelSteps.length >= 2 || sequences.length > 0) && (
            <div
              className={cn(
                "grid gap-4",
                funnelSteps.length >= 2 && sequences.length > 0
                  ? "grid-cols-1 @4xl:grid-cols-2"
                  : "grid-cols-1",
              )}
            >
              {funnelSteps.length >= 2 && (
                <FunnelCard steps={funnelSteps} period={period} blockById={blockById} />
              )}
              {sequences.length > 0 && <SequencesCard sequences={sequences} />}
            </div>
          )}

          {projects.length > 0 && <ProjectsCard projects={projects} />}
        </div>
      )}
    </HomeCanvas>
  );
}

// ---------------------------------------------------------------- KPI strip

function StatStrip({
  stats,
  period,
  beforeLabel,
  blockById,
}: {
  stats: Stat[];
  period: Period;
  beforeLabel: string;
  blockById: Map<string, Block>;
}) {
  return (
    <ul
      className={cn(
        "grid gap-3",
        stats.length === 1
          ? "max-w-[20rem] grid-cols-1"
          : stats.length === 2
            ? "grid-cols-1 @md:grid-cols-2"
            : stats.length <= 4
              ? "grid-cols-2 @3xl:grid-cols-4"
              : "grid-cols-2 @2xl:grid-cols-3 @5xl:grid-cols-6",
      )}
    >
      {stats.map((stat) => {
        const data = stat.by[period];
        const block = blockById.get(stat.block);
        const good = stat.upIsGood === false ? data.change < 0 : data.change > 0;
        const bad = stat.upIsGood === false ? data.change > 0 : data.change < 0;
        return (
          <li key={stat.id} className="flex">
            <button
              type="button"
              onClick={() => jump(stat.jump)}
              title={`Compared with ${beforeLabel}`}
              className="flex w-full flex-col gap-2 rounded-xl bg-card p-3.5 text-left text-card-foreground ring-1 ring-foreground/10 outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex items-center justify-between gap-2">
                <span className="truncate text-xs text-muted-foreground">{stat.label}</span>
                {block && <BlockIcon block={block} className="size-3.5 text-muted-foreground" />}
              </span>
              <span className="text-xl leading-none font-semibold tracking-tight tabular-nums">
                {data.value}
              </span>
              <span className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate text-muted-foreground">{data.note}</span>
                <span
                  className={cn(
                    "inline-flex shrink-0 items-center gap-0.5 font-medium tabular-nums",
                    good ? "text-success" : bad ? "text-destructive" : "text-muted-foreground",
                  )}
                >
                  {data.change > 0 ? (
                    <TrendingUp className="size-3" aria-hidden />
                  ) : data.change < 0 ? (
                    <TrendingDown className="size-3" aria-hidden />
                  ) : (
                    <Minus className="size-3" aria-hidden />
                  )}
                  {data.change > 0 ? `+${String(data.change)}%` : `${String(data.change)}%`}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------- Pipeline trend SVG chart

function PipelineTrendCard({ points, period }: { points: TrendPoint[]; period: Period }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const activeIndex = hovered ?? points.length - 1;
  const active = points[activeIndex] ?? points[0];
  const first = points[0];
  const last = points[points.length - 1];
  const delta = first && last ? last.value - first.value : 0;

  const width = 560;
  const height = 172;
  const padLeft = 48;
  const padRight = 14;
  const padTop = 14;
  const padBottom = 26;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const values = points.map((point) => point.value);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const minVal = Math.max(0, Math.floor((rawMin * 0.85) / 10000) * 10000);
  const maxVal = Math.max(minVal + 10000, Math.ceil((rawMax * 1.1) / 10000) * 10000);
  const span = maxVal - minVal || 1;

  const coords = points.map((point, index) => {
    const x =
      points.length === 1 ? padLeft + innerW / 2 : padLeft + (index / (points.length - 1)) * innerW;
    const y = padTop + innerH - ((point.value - minVal) / span) * innerH;
    return { x, y, ...point };
  });

  const linePath = coords
    .map((coord, index) => `${index === 0 ? "M" : "L"} ${coord.x.toFixed(1)} ${coord.y.toFixed(1)}`)
    .join(" ");
  const areaPath =
    coords.length > 0
      ? `${linePath} L ${(coords[coords.length - 1]?.x ?? padLeft).toFixed(1)} ${(padTop + innerH).toFixed(1)} L ${(coords[0]?.x ?? padLeft).toFixed(1)} ${(padTop + innerH).toFixed(1)} Z`
      : "";

  const yTicks = [minVal, minVal + span / 2, maxVal];
  const xTickIndices =
    points.length <= 3
      ? points.map((_, index) => index)
      : [0, Math.floor((points.length - 1) / 2), points.length - 1];

  const activeCoord = coords[activeIndex];
  const periodLabel = PERIODS.find((entry) => entry.id === period)?.label ?? period;

  return (
    <Card size="sm" className="w-full">
      <CardHeader>
        <CardTitle>Open pipeline</CardTitle>
        <CardDescription className="text-xs">
          Last {periodLabel} ·{" "}
          {delta === 0
            ? "Unchanged"
            : `${delta > 0 ? "+" : "-"}${euro(Math.abs(delta))} over period`}
        </CardDescription>
        <CardAction className="text-right">
          {active && (
            <div className="flex flex-col items-end">
              <span className="text-sm font-semibold tabular-nums">{euro(active.value)}</span>
              <span className="text-xs text-muted-foreground">{active.label}</span>
            </div>
          )}
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col justify-between gap-3 pt-1">
        <svg
          viewBox={`0 0 ${String(width)} ${String(height)}`}
          className="h-52 w-full overflow-visible"
          role="img"
          aria-label={`Open pipeline over the last ${periodLabel}`}
          onMouseLeave={() => setHovered(null)}
        >
          <defs>
            <linearGradient id="sb-pipeline-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-1)" stopOpacity="0.18" />
              <stop offset="100%" stopColor="var(--chart-1)" stopOpacity="0" />
            </linearGradient>
          </defs>

          {yTicks.map((tick) => {
            const y = padTop + innerH - ((tick - minVal) / span) * innerH;
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  x2={width - padRight}
                  y1={y}
                  y2={y}
                  stroke="var(--border)"
                  strokeDasharray="3 3"
                />
                <text
                  x={padLeft - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  className="fill-muted-foreground text-[10px] tabular-nums"
                >
                  €{Math.round(tick / 1000)}k
                </text>
              </g>
            );
          })}

          {areaPath && <path d={areaPath} fill="url(#sb-pipeline-fill)" />}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke="var(--chart-1)"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {activeCoord && (
            <g>
              <line
                x1={activeCoord.x}
                x2={activeCoord.x}
                y1={padTop}
                y2={padTop + innerH}
                stroke="var(--border)"
              />
              <circle
                cx={activeCoord.x}
                cy={activeCoord.y}
                r="4"
                fill="var(--background)"
                stroke="var(--chart-1)"
                strokeWidth="2"
              />
            </g>
          )}

          {xTickIndices.map((index) => {
            const coord = coords[index];
            if (!coord) return null;
            return (
              <text
                key={coord.label}
                x={coord.x}
                y={height - 6}
                textAnchor={index === 0 ? "start" : index === points.length - 1 ? "end" : "middle"}
                className="fill-muted-foreground text-[10px]"
              >
                {coord.label}
              </text>
            );
          })}

          {coords.map((coord, index) => {
            const stepW = innerW / Math.max(1, coords.length);
            return (
              <rect
                key={coord.label}
                x={coord.x - stepW / 2}
                y={padTop}
                width={stepW}
                height={innerH}
                fill="transparent"
                className="cursor-pointer"
                onMouseEnter={() => setHovered(index)}
              />
            );
          })}
        </svg>
        {first && last && (
          <dl className="grid grid-cols-3 gap-3 border-t pt-3 text-xs">
            <div className="flex flex-col gap-0.5">
              <dt className="text-muted-foreground">Start ({first.label})</dt>
              <dd className="font-medium tabular-nums">{euro(first.value)}</dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-muted-foreground">Period high</dt>
              <dd className="font-medium tabular-nums">{euro(rawMax)}</dd>
            </div>
            <div className="flex flex-col gap-0.5 text-right">
              <dt className="text-muted-foreground">Today</dt>
              <dd className="font-medium tabular-nums">{euro(last.value)}</dd>
            </div>
          </dl>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- Pipeline stages & deals to move

const STAGE_COLORS = ["bg-chart-3", "bg-chart-2", "bg-chart-1"];

function PipelineStagesCard({ deals, stages }: { deals: Deal[]; stages: string[] }) {
  const totalValue = deals.reduce((sum, deal) => sum + deal.value, 0);
  const byStage = stages.map((stage, index) => {
    const items = deals.filter((deal) => deal.stage === stage);
    const value = items.reduce((sum, deal) => sum + deal.value, 0);
    return {
      stage,
      count: items.length,
      value,
      share: totalValue > 0 ? (value / totalValue) * 100 : 0,
      color: STAGE_COLORS[index % STAGE_COLORS.length] ?? "bg-chart-1",
    };
  });
  const toMove = deals.filter((deal) => Boolean(deal.move));

  return (
    <Card size="sm" className="w-full">
      <CardHeader>
        <CardTitle>Pipeline by stage</CardTitle>
        <CardDescription className="text-xs">
          {euro(totalValue)} across {deals.length} open {deals.length === 1 ? "deal" : "deals"}
        </CardDescription>
        <CardAction>
          <TextLink onClick={() => go("b/crm/deals")}>Open board</TextLink>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4">
        <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
          {byStage.map((entry) => (
            <div
              key={entry.stage}
              style={{ width: `${String(entry.share)}%` }}
              className={cn("h-full first:rounded-l-full last:rounded-r-full", entry.color)}
              title={`${entry.stage}: ${euro(entry.value)}`}
            />
          ))}
        </div>

        <ul className="flex flex-col gap-1.5">
          {byStage.map((entry) => (
            <li key={entry.stage} className="flex items-center gap-2 text-xs">
              <span className={cn("size-2 shrink-0 rounded-full", entry.color)} aria-hidden />
              <span className="font-medium">{entry.stage}</span>
              <span className="text-muted-foreground tabular-nums">
                {entry.count} {entry.count === 1 ? "deal" : "deals"}
              </span>
              <span className="ml-auto font-medium tabular-nums">{euro(entry.value)}</span>
            </li>
          ))}
        </ul>

        {toMove.length > 0 && (
          <div className="flex flex-col gap-1 border-t pt-3">
            <h4 className="text-xs font-medium text-muted-foreground">Deals to move</h4>
            <ul className="flex flex-col">
              {toMove.map((deal) => (
                <li key={deal.title}>
                  <RowButton onClick={() => jump(deal.jump)} className="items-center py-1.5">
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate text-[13px] font-medium">{deal.title}</span>
                      <span className="truncate text-xs text-muted-foreground">{deal.move}</span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-0.5 text-xs">
                      <span className="font-medium tabular-nums">{euro(deal.value)}</span>
                      <span className="text-muted-foreground">{deal.stage}</span>
                    </span>
                  </RowButton>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- GTM Funnel

function FunnelCard({
  steps,
  period,
  blockById,
}: {
  steps: FunnelStep[];
  period: Period;
  blockById: Map<string, Block>;
}) {
  const top = Math.max(1, steps[0]?.by[period] ?? 1);
  return (
    <Card size="sm" className="w-full">
      <CardHeader>
        <CardTitle>Prospect to deal</CardTitle>
        <CardDescription className="text-xs">
          Conversion across Leads, Outreach, Booking and CRM
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2.5">
        {steps.map((step, index) => {
          const count = step.by[period];
          const prev = index > 0 ? (steps[index - 1]?.by[period] ?? 0) : 0;
          const rate = index > 0 && prev > 0 ? Math.round((count / prev) * 100) : null;
          const widthPct = Math.max(4, Math.round((count / top) * 100));
          const block = blockById.get(step.block);
          return (
            <button
              key={step.label}
              type="button"
              onClick={() => go(`b/${step.block}`)}
              className="-mx-2 flex flex-col gap-1.5 rounded-lg px-2 py-1.5 text-left outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex items-center gap-2 text-xs">
                {block && <BlockIcon block={block} className="size-3.5 text-muted-foreground" />}
                <span className="min-w-0 flex-1 truncate font-medium">{step.label}</span>
                {rate !== null && (
                  <span className="shrink-0 text-muted-foreground tabular-nums">{rate}%</span>
                )}
                <span className="w-9 shrink-0 text-right font-semibold tabular-nums">{count}</span>
              </span>
              <span className="block h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <span
                  className="block h-full rounded-full bg-foreground/75"
                  style={{ width: `${String(widthPct)}%` }}
                />
              </span>
            </button>
          );
        })}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- Outreach sequences

function SequencesCard({ sequences }: { sequences: Sequence[] }) {
  return (
    <Card size="sm" className="w-full">
      <CardHeader>
        <CardTitle>Sequences</CardTitle>
        <CardDescription className="text-xs">Reply rates across active outreach</CardDescription>
        <CardAction>
          <TextLink onClick={() => go("b/outreach/sequences")}>All sequences</TextLink>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col">
        <ul className="flex flex-col divide-y">
          {sequences.map((seq) => {
            const pct = seq.enrolled > 0 ? Math.round((seq.replied / seq.enrolled) * 100) : 0;
            const waiting = seq.state.toLowerCase().includes("waiting");
            return (
              <li key={seq.name}>
                <button
                  type="button"
                  onClick={() => go("b/outreach/sequences")}
                  className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 py-2.5 text-left outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate text-[13px] font-medium">{seq.name}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {seq.enrolled} enrolled · {seq.replied} replied ({pct}%)
                    </span>
                  </span>
                  <Badge
                    variant={waiting ? "outline" : "secondary"}
                    className={cn(
                      "shrink-0 font-normal",
                      waiting && "border-warning/50 text-warning",
                    )}
                  >
                    {seq.state}
                  </Badge>
                </button>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- Active projects

const PROJECT_TONE: Record<Project["state"], string> = {
  "On track": "bg-success",
  "At risk": "bg-warning",
  Behind: "bg-destructive",
  "Not started": "bg-muted-foreground/40",
};

function ProjectsCard({ projects }: { projects: Project[] }) {
  return (
    <Card size="sm" className="w-full">
      <CardHeader>
        <CardTitle>Projects</CardTitle>
        <CardDescription className="text-xs">
          {projects.filter((project) => project.state === "On track").length} of {projects.length}{" "}
          on track
        </CardDescription>
        <CardAction>
          <TextLink onClick={() => go("b/projects/active")}>All projects</TextLink>
        </CardAction>
      </CardHeader>
      <CardContent>
        <ul className="grid grid-cols-1 gap-x-6 divide-y @3xl:grid-cols-2 @3xl:divide-y-0">
          {projects.map((project) => {
            const pct = project.total > 0 ? Math.round((project.done / project.total) * 100) : 0;
            return (
              <li key={project.name}>
                <RowButton onClick={() => jump(project.jump)} className="items-center py-2.5">
                  <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <span className="flex items-center gap-2">
                      <span
                        aria-hidden
                        className={cn(
                          "size-1.5 shrink-0 rounded-full",
                          PROJECT_TONE[project.state],
                        )}
                      />
                      <span className="truncate text-[13px] font-medium">{project.name}</span>
                    </span>
                    <span className="flex items-center gap-2.5 text-xs text-muted-foreground">
                      <span className="h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-muted">
                        <span
                          className="block h-full rounded-full bg-foreground/70"
                          style={{ width: `${String(pct)}%` }}
                        />
                      </span>
                      <span className="tabular-nums">
                        {project.done} of {project.total}
                      </span>
                      <span>· Due {project.due}</span>
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                    <span>{project.state}</span>
                    <ArrowRight className="size-3.5" aria-hidden />
                  </span>
                </RowButton>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

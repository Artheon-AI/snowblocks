// PROTOTYPE ONLY. Small pieces every block screen shares: toolbar, table shell, record rows,
// cross-block links, status marks and owners. Synthetic data only.
import { ChevronDown, Search } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";

import { cn } from "@/lib/utils";

import { findRecord, KIND_LABEL, PEOPLE, type Block, type RecordItem } from "../data";
import { openRecord } from "../nav";
import { ActorAvatar } from "../shared/identity";
import { useProto } from "../state";
import { Button } from "../ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "../ui/empty";
import { Table, TableBody, TableHead, TableHeader, TableRow } from "../ui/table";

// ---------------------------------------------------------------- workspace

export function useWs(): string {
  return useProto((s) => s.ws);
}

/** Pick filler for the current workspace. Advisory and Sandbox get fewer, different rows. */
export function byWs<T>(ws: string, rows: { labs: T[]; advisory?: T[]; sandbox?: T[] }): T[] {
  if (ws === "advisory") return rows.advisory ?? rows.labs.slice(0, 2);
  if (ws === "sandbox") return rows.sandbox ?? rows.labs.slice(0, 1);
  return rows.labs;
}

export function field(record: RecordItem, label: string): string | undefined {
  return record.fields.find(([name]) => name === label)?.[1];
}

/** The first linked record of a type, e.g. linked(record, "company"). */
export function linked(record: RecordItem | undefined, type: string): string | undefined {
  return record?.links.find((ref) => ref.startsWith(`${type}:`));
}

export function personName(id: string | undefined): string {
  return PEOPLE.find((person) => person.id === id || person.name === id)?.name ?? id ?? "";
}

// ---------------------------------------------------------------- toolbar

export function Toolbar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "flex shrink-0 flex-wrap items-center gap-2 border-b border-hair px-(--space-4) py-(--space-2-5) @max-2xl:px-3",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** A quiet filter that says what it filters by. Static in the prototype. */
export function Filter({ label, value }: { label: string; value: string }) {
  return (
    <Button variant="outline" size="sm" className="font-normal">
      <span className="text-text-2">{label}</span>
      <span>{value}</span>
      <ChevronDown data-icon="inline-end" className="text-icon" />
    </Button>
  );
}

export function SearchField({ placeholder }: { placeholder: string }) {
  return (
    <label className="surface-field flex h-(--ctl-sm) w-56 items-center gap-1.5 rounded-lg px-2 text-sm @max-2xl:w-full @max-2xl:flex-1">
      <Search className="size-3.5 shrink-0 text-icon" />
      <input
        placeholder={placeholder}
        className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-faint"
      />
    </label>
  );
}

export function Spacer() {
  return <div className="flex-1" />;
}

/** A count at the end of a toolbar, e.g. "148 prospects". */
export function Count({ children }: { children: ReactNode }) {
  return <span className="text-xs text-faint tabular-nums @max-2xl:hidden">{children}</span>;
}

// ---------------------------------------------------------------- table

/** The table every list screen uses: 13px rows, quiet headers, the page's own outer padding. */
export function DataTable({
  head,
  children,
  className,
}: {
  head: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    // The table's rules run to the edge of the page. Its first column starts in line
    // with the toolbar.
    <div>
      <Table
        className={cn(
          "text-sm [&_td:first-child]:pl-(--space-4) [&_td:last-child]:pr-(--space-4) [&_th:first-child]:pl-(--space-4) [&_th:last-child]:pr-(--space-4) @max-2xl:[&_td:first-child]:pl-3 @max-2xl:[&_td:last-child]:pr-3 @max-2xl:[&_th:first-child]:pl-3 @max-2xl:[&_th:last-child]:pr-3",
          className,
        )}
      >
        <TableHeader>
          <TableRow>{head}</TableRow>
        </TableHeader>
        <TableBody>{children}</TableBody>
      </Table>
    </div>
  );
}

export function Th({ children, className }: { children?: ReactNode; className?: string }) {
  return <TableHead className={cn("h-(--th-h)", className)}>{children}</TableHead>;
}

/**
 * A row. With a record it opens the record on click and shows as selected while peeked.
 * Without one it is filler: it looks the same but opens nothing.
 */
export function Row({
  record,
  children,
  className,
}: {
  record?: RecordItem | undefined;
  children: ReactNode;
  className?: string;
}) {
  const peek = useProto((s) => s.peek);
  const ref = record?.ref;
  return (
    <TableRow
      data-state={ref && peek === ref ? "selected" : undefined}
      onClick={ref ? () => openRecord(ref) : undefined}
      className={cn(
        "h-(--line-h)",
        ref ? "cursor-pointer" : "[&:hover>td]:bg-transparent",
        className,
      )}
    >
      {children}
    </TableRow>
  );
}

/** The primary cell's label. A keyboard-reachable button for records, plain text for filler. */
export function Primary({
  record,
  children,
  className,
}: {
  record?: RecordItem | undefined;
  children: ReactNode;
  className?: string;
}) {
  if (!record) return <span className={cn("font-medium", className)}>{children}</span>;
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        openRecord(record.ref);
      }}
      className={cn(
        "rounded-sm text-left font-medium outline-none hover:underline hover:underline-offset-2 focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      {children}
    </button>
  );
}

/** Name over a quieter second line. */
export function Stack({ title, sub }: { title: ReactNode; sub?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col leading-tight">
      <div className="truncate">{title}</div>
      {sub && <div className="mt-(--stack-y) truncate text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- links

/**
 * A reference to a record, usually in another block. Opens it without opening the row.
 * Falls back to plain text when the record does not exist in this workspace.
 */
export function XLink({
  to,
  children,
  className,
}: {
  to: string | undefined;
  children?: ReactNode;
  className?: string;
}) {
  const ws = useWs();
  const record = to ? findRecord(ws, to) : undefined;
  const label = children ?? record?.title ?? "";
  if (!record) return <span className={cn("text-muted-foreground", className)}>{label}</span>;
  return (
    <button
      type="button"
      onClick={(event: MouseEvent) => {
        event.stopPropagation();
        openRecord(record.ref);
      }}
      className={cn(
        "max-w-full truncate rounded-sm text-left text-foreground underline decoration-foreground/25 underline-offset-[3px] outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      {label}
    </button>
  );
}

// ---------------------------------------------------------------- marks

export type Tone = "success" | "warning" | "info" | "danger" | "muted" | "neutral";

const DOT: Record<Tone, string> = {
  success: "bg-mark-green",
  warning: "bg-mark-amber",
  info: "bg-mark-blue",
  danger: "bg-mark-red",
  muted: "bg-text-3/55",
  neutral: "bg-foreground/70",
};

/** A status as a coloured dot and plain words. */
export function Status({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", DOT[tone])} />
      {children}
    </span>
  );
}

export function Owner({ name, short = false }: { name: string; short?: boolean }) {
  if (!name) return <span className="text-muted-foreground">Unassigned</span>;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <ActorAvatar who={{ type: "person", name }} size="sm" />
      {short ? name.split(" ")[0] : name}
    </span>
  );
}

/** A thin bar for a share of something, with the number beside it. */
export function Meter({
  value,
  label,
  tone = "neutral",
  className,
}: {
  value: number;
  label?: ReactNode;
  tone?: Tone;
  className?: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2 tabular-nums", className)}>
      <span className="relative h-1 w-14 shrink-0 overflow-hidden rounded-full bg-(--wash-press)">
        <span
          className={cn("absolute inset-y-0 left-0 rounded-full", DOT[tone])}
          style={{ width: `${String(Math.max(0, Math.min(100, value)))}%` }}
        />
      </span>
      {label ?? `${String(value)}%`}
    </span>
  );
}

export function Num({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("tabular-nums", className)}>{children}</span>;
}

// ---------------------------------------------------------------- page pieces

/** One quiet line for blocks not built by Snowblocks. */
export function KindLine({ block }: { block: Block }) {
  const author = block.author ?? "";
  const text =
    block.kind === "community"
      ? `Community block. Installed from a ${author.charAt(0).toLowerCase()}${author.slice(1)}.`
      : `${KIND_LABEL[block.kind]} block. ${author}.`;
  return <p className="px-(--space-4) pt-(--space-2-5) text-xs text-faint @max-2xl:px-3">{text}</p>;
}

/** An empty section that teaches what belongs in it. */
export function SectionEmpty({
  icon,
  title,
  children,
  action,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Empty className="flex-1 py-16">
      <EmptyHeader>
        <EmptyMedia variant="icon">{icon}</EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{children}</EmptyDescription>
      </EmptyHeader>
      {action}
    </Empty>
  );
}

/** A small heading inside a screen, e.g. above a group of rows. */
export function GroupLabel({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex items-center gap-2 px-(--space-4) pt-(--space-5) pb-(--space-1-5) text-xs font-medium text-faint @max-2xl:px-3">
      {children}
      {aside && <span className="font-normal tabular-nums">{aside}</span>}
    </div>
  );
}

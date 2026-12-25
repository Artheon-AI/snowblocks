// PROTOTYPE ONLY. The steps of "Get started": one row for each, and under it what the steps hold
// that are done right there.
import { Check, Circle, CircleCheck, LayoutGrid, Link2, Plus, Sparkles } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { EXTERNAL_APPS, NATIVE_BLOCKS, type Block } from "../data";
import { addBlock, openOverlay, useBlocks, useWorkspace } from "../nav";
import { BlockIcon, OpensOutside } from "../shared/identity";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { CodeBlock, Segmented } from "./settings-parts";
import {
  AGENT_KINDS,
  agentCommand,
  completeStep,
  DATA_PROMPT,
  QUICK_EXTERNAL,
  QUICK_NATIVE,
  type StartStepId,
  type StepView,
} from "./start-model";

// ---------------------------------------------------------------- one step

export function StepRow({
  step,
  note,
  lead,
  act,
}: {
  step: StepView;
  note: ReactNode;
  /** Whether this is the next thing to do. */
  lead: boolean;
  /** Where its button leads. Without it the step opens under its own row. */
  act?: () => void;
}) {
  const { id, title, done } = step;
  const [open, setOpen] = useState(false);
  const Icon = done ? CircleCheck : Circle;
  return (
    <li className="py-(--space-4)" data-step={id}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-1 basis-56 gap-3">
          <Icon
            aria-hidden
            className={cn("mt-0.5 size-4 shrink-0", done ? "text-mark-green" : "text-text-3")}
          />
          <div className="flex min-w-0 flex-col gap-0.5">
            <h3 className="font-medium" aria-label={`${title}, ${done ? "done" : "to do"}`}>
              {title}
            </h3>
            <p className="text-pretty wrap-anywhere text-text-2">{note}</p>
          </div>
        </div>
        <Button
          variant={lead && !open ? "default" : "outline"}
          className="max-sm:w-full"
          {...(act ? {} : { "aria-expanded": open })}
          onClick={act ?? (() => setOpen(!open))}
        >
          {open ? "Close" : done ? step.again : step.action}
        </Button>
      </div>
      {open && !act && (
        <div className="pt-(--space-4) sm:pl-7">
          <StepBody stepId={id} />
        </div>
      )}
    </li>
  );
}

function StepBody({ stepId }: { stepId: StartStepId }) {
  if (stepId === "block") return <QuickBlocksStep kind="native" />;
  if (stepId === "external") return <QuickBlocksStep kind="external" />;
  if (stepId === "agent") return <AgentStep />;
  return stepId === "data" ? <DataStep /> : null;
}

function QuickBlocksStep({ kind }: { kind: "native" | "external" }) {
  const installed = useBlocks();
  const installedIds = new Set(installed.map((block) => block.id));
  const ids = kind === "native" ? QUICK_NATIVE : QUICK_EXTERNAL;
  const blocks: Block[] = ids.flatMap((id) => {
    const entry = kind === "native" ? NATIVE_BLOCKS[id] : EXTERNAL_APPS[id];
    return entry ? [entry] : [];
  });

  const handleAdd = (block: Block) => {
    if (installedIds.has(block.id)) return;
    addBlock(block.id);
  };

  return (
    <div className="flex flex-col gap-(--space-3)">
      <div className="grid grid-cols-1 gap-(--space-2) sm:grid-cols-2">
        {blocks.map((block) => {
          const added = installedIds.has(block.id);
          return (
            <button
              key={block.id}
              type="button"
              disabled={added}
              onClick={() => handleAdd(block)}
              className={cn(
                "flex items-center gap-2.5 rounded-lg border bg-background px-3 py-(--space-2-5) text-left transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                added
                  ? "cursor-default border-hair bg-(--wash)"
                  : "hover:border-hair-3 hover:bg-(--wash-hover)",
              )}
            >
              <BlockIcon block={block} variant="tile" size="sm" />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-center gap-1 truncate text-sm font-medium">
                  <span className="truncate">{block.name}</span>
                  {block.kind === "external" && <OpensOutside className="size-3 shrink-0" />}
                </span>
                <span className="truncate text-xs text-text-2">{block.about}</span>
              </div>
              {added ? (
                <Badge variant="secondary" className="shrink-0 gap-1 font-normal">
                  <Check className="size-3 text-mark-green" />
                  Added
                </Badge>
              ) : (
                <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-text-2">
                  <Plus className="size-3.5" />
                  Add
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => openOverlay("catalogue")}>
          <LayoutGrid data-icon="inline-start" />
          {kind === "native" ? "All blocks" : "All apps"}
        </Button>
        {kind === "external" && (
          <Button type="button" variant="ghost" size="sm" onClick={() => openOverlay("add-block")}>
            <Link2 data-icon="inline-start" />
            Add by web address
          </Button>
        )}
      </div>
    </div>
  );
}

function AgentStep() {
  const { instance } = useWorkspace();
  const [kind, setKind] = useState("claude");
  const [copied, setCopied] = useState(false);
  const [checking, setChecking] = useState(false);
  const [connected, setConnected] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const command = agentCommand(kind, instance);
  const label = AGENT_KINDS.find((entry) => entry.value === kind)?.label ?? "your agent";

  const handleVerify = () => {
    if (checking) return;
    setChecking(true);
    timer.current = setTimeout(() => {
      setChecking(false);
      setConnected(true);
      completeStep("agent");
      toast(`${label} connected`, {
        position: "top-center",
        id: "start-agent-connected",
        description: `Signed in as you on ${instance.host} via Snowblocks MCP.`,
      });
    }, 750);
  };

  return (
    <div className="flex flex-col gap-(--space-3)">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented
          label="Agent"
          value={kind}
          onChange={(next) => {
            setKind(next);
            setCopied(false);
          }}
          options={AGENT_KINDS}
        />
        {connected && (
          <Badge variant="secondary" className="gap-1 font-normal">
            <Check className="size-3 text-mark-green" />
            Connected
          </Badge>
        )}
      </div>
      <CodeBlock
        title={command.title}
        code={command.code}
        copyLabel={kind === "other" ? "Copy settings" : "Copy command"}
        onCopied={() => {
          setCopied(true);
          completeStep("agent");
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-pretty text-text-2" aria-live="polite">
          {connected
            ? `${label} is connected through Snowblocks MCP.`
            : copied
              ? "Copied. Paste it to connect. It signs in as you in the browser."
              : "You can also manage this later in Settings, under Personal agents."}
        </p>
        {!connected && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={checking}
            onClick={handleVerify}
          >
            {checking && <Spinner data-icon="inline-start" />}
            {checking ? "Checking…" : "Simulate connection"}
          </Button>
        )}
      </div>
    </div>
  );
}

function DataStep() {
  const [copied, setCopied] = useState(false);
  const [importing, setImporting] = useState(false);
  const [imported, setImported] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const handleSimulate = () => {
    if (importing) return;
    setImporting(true);
    timer.current = setTimeout(() => {
      setImporting(false);
      setImported(true);
      completeStep("data");
      toast("Sample data imported", {
        position: "top-center",
        id: "start-data-imported",
        description: "24 contacts and 6 deals are ready in CRM.",
      });
    }, 900);
  };

  return (
    <div className="flex flex-col gap-(--space-3)">
      <CodeBlock
        prose
        title="Prompt for your agent"
        code={DATA_PROMPT}
        copyLabel="Copy prompt"
        onCopied={() => {
          setCopied(true);
          completeStep("data");
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-pretty text-text-2" aria-live="polite">
          {imported
            ? "Simulated import complete: 24 contacts and 6 deals."
            : copied
              ? "Prompt copied. Hand it to your connected agent to start."
              : "Edit the prompt to match the tools you are moving from."}
        </p>
        {imported ? (
          <Badge variant="secondary" className="gap-1 font-normal">
            <Check className="size-3 text-mark-green" />
            Imported
          </Badge>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={importing}
            onClick={handleSimulate}
          >
            {importing ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <Sparkles data-icon="inline-start" />
            )}
            {importing ? "Importing…" : "Simulate import"}
          </Button>
        )}
      </div>
    </div>
  );
}

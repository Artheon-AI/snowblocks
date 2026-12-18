// PROTOTYPE ONLY. Shared interactive steps and checklist for first-run onboarding ("Get started").
import {
  Check,
  ChevronDown,
  Circle,
  CircleCheck,
  CircleDashed,
  LayoutGrid,
  Plus,
  Send,
  Sparkles,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { EXTERNAL_APPS, NATIVE_BLOCKS, type Block } from "../data";
import { addBlock, go, openOverlay, useBlocks, useWorkspace } from "../nav";
import { BlockIcon, OpensOutside } from "../shared/identity";
import { store } from "../state";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";
import { Progress } from "../ui/progress";
import { Spinner } from "../ui/spinner";
import { CodeBlock, Pick, Segmented } from "./settings-parts";
import { INVITE_ROLES } from "./setup-parts";
import {
  AGENT_KINDS,
  agentCommand,
  completeStep,
  DATA_PROMPT,
  finishStart,
  QUICK_EXTERNAL,
  QUICK_NATIVE,
  skipStart,
  skipStep,
  START_NAME,
  useSteps,
  type StartStepId,
  type StepStatus,
  type StepView,
} from "./start-model";

// ---------------------------------------------------------------- finish / skip

/** Finish onboarding once every step is resolved, with a concise Settings confirmation. */
export function finishOnboarding(options?: { stay?: boolean }): void {
  finishStart();
  if (!options?.stay && store.get().at === "start") go("home");
  openOverlay("start-result");
}

/** Skip onboarding at any point, keeping progress and telling the person how to reopen it. */
export function skipOnboarding(options?: { stay?: boolean }): void {
  skipStart();
  if (!options?.stay && store.get().at === "start") go("home");
  openOverlay("start-result");
}

// ---------------------------------------------------------------- status icon

export function StepStatusIcon({ status, className }: { status: StepStatus; className?: string }) {
  if (status === "done") {
    return (
      <CircleCheck aria-label="Done" className={cn("size-4 shrink-0 text-success", className)} />
    );
  }
  if (status === "skipped") {
    return (
      <CircleDashed
        aria-label="Skipped"
        className={cn("size-4 shrink-0 text-muted-foreground/70", className)}
      />
    );
  }
  return (
    <Circle
      aria-label="To do"
      className={cn("size-4 shrink-0 text-muted-foreground/45", className)}
    />
  );
}

// ---------------------------------------------------------------- step bodies

export function StepBody({ stepId }: { stepId: StartStepId }) {
  switch (stepId) {
    case "block":
      return <QuickBlocksStep kind="native" />;
    case "external":
      return <QuickBlocksStep kind="external" />;
    case "agent":
      return <AgentStep />;
    case "data":
      return <DataStep />;
    case "invite":
      return <InviteStep />;
  }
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
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {blocks.map((block) => {
          const added = installedIds.has(block.id);
          return (
            <button
              key={block.id}
              type="button"
              disabled={added}
              onClick={() => handleAdd(block)}
              className={cn(
                "flex items-center gap-2.5 rounded-lg border bg-background px-3 py-2.5 text-left transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                added
                  ? "cursor-default border-border/70 bg-muted/35"
                  : "hover:border-foreground/20 hover:bg-muted/40",
              )}
            >
              <BlockIcon block={block} variant="tile" size="sm" />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-center gap-1 truncate text-[13px] font-medium">
                  <span className="truncate">{block.name}</span>
                  {block.kind === "external" && <OpensOutside className="size-3 shrink-0" />}
                </span>
                <span className="truncate text-xs text-muted-foreground">{block.about}</span>
              </div>
              {added ? (
                <Badge variant="secondary" className="shrink-0 gap-1 font-normal">
                  <Check className="size-3 text-success" />
                  Added
                </Badge>
              ) : (
                <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground">
                  <Plus className="size-3.5" />
                  Add
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="flex items-center justify-between gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => openOverlay("catalogue")}>
          <LayoutGrid data-icon="inline-start" />
          {kind === "native" ? "Browse all blocks" : "Browse all tools"}
        </Button>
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
    <div className="flex flex-col gap-3">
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
            <Check className="size-3 text-success" />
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
        <p className="text-xs text-pretty text-muted-foreground" aria-live="polite">
          {connected
            ? `${label} is connected through Snowblocks MCP.`
            : copied
              ? "Copied. Paste it to connect — it signs in as you in the browser."
              : "You can also manage this later under Settings → Personal agents."}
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
    <div className="flex flex-col gap-3">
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
        <p className="text-xs text-pretty text-muted-foreground" aria-live="polite">
          {imported
            ? "Simulated import complete: 24 contacts and 6 deals."
            : copied
              ? "Prompt copied. Hand it to your connected agent to start."
              : "Edit the prompt to match the tools you are moving from."}
        </p>
        {imported ? (
          <Badge variant="secondary" className="gap-1 font-normal">
            <Check className="size-3 text-success" />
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

function InviteStep() {
  const { workspace, instance } = useWorkspace();
  const id = useId();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("member");
  const [invalid, setInvalid] = useState(false);
  const [sent, setSent] = useState<{ email: string; role: string }[]>([]);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes("@")) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    const roleLabel = INVITE_ROLES.find((entry) => entry.value === role)?.label ?? "Member";
    setSent((current) => [...current, { email: trimmed, role: roleLabel }]);
    setEmail("");
    completeStep("invite");
    toast(`Invite sent to ${trimmed}`, {
      position: "top-center",
      id: `start-invite-${trimmed}`,
      description: `${roleLabel} in ${workspace.name} on ${instance.host}.`,
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <FieldGroup className="gap-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <Field className="flex-1" {...(invalid ? { "data-invalid": true } : {})}>
              <FieldLabel htmlFor={`${id}-email`}>Email</FieldLabel>
              <Input
                id={`${id}-email`}
                type="email"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  if (invalid) setInvalid(false);
                }}
                placeholder="jonas@tidewater.example"
                autoComplete="off"
                aria-invalid={invalid}
              />
            </Field>
            <div className="flex items-end gap-2">
              <Pick
                value={role}
                onChange={setRole}
                options={INVITE_ROLES}
                label="Role"
                className="min-w-28"
              />
              <Button type="submit">
                <Send data-icon="inline-start" />
                Send invite
              </Button>
            </div>
          </div>
          {invalid && <FieldDescription>Enter a valid email address.</FieldDescription>}
        </FieldGroup>
      </form>
      {sent.length > 0 && (
        <ul className="flex flex-col gap-1.5 text-xs text-muted-foreground" aria-live="polite">
          {sent.map((entry) => (
            <li key={entry.email} className="flex items-center gap-1.5">
              <Check className="size-3.5 shrink-0 text-success" />
              <span className="truncate text-foreground">{entry.email}</span>
              <span>invited as {entry.role}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- checklist

/** Expandable 5-step checklist used by StartPage and StartHomeCard. */
export function StartChecklist({
  variant = "page",
  className,
}: {
  variant?: "page" | "card";
  className?: string;
}) {
  const { steps, next, resolved, total, complete } = useSteps();
  const [openId, setOpenId] = useState<StartStepId | null>(() => next?.id ?? null);

  // If the currently expanded step was just skipped, advance smoothly to the next open step.
  const handleSkipStep = (step: StepView) => {
    skipStep(step.id);
    const remaining = steps.find((entry) => entry.id !== step.id && entry.status === "open");
    setOpenId(remaining?.id ?? null);
  };

  const progressValue = total === 0 ? 0 : Math.round((resolved / total) * 100);

  return (
    <div className={cn("flex flex-col", variant === "page" ? "gap-5" : "gap-4", className)}>
      {variant === "page" && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>{complete ? "All set" : `${String(resolved)} of ${String(total)} steps`}</span>
            <span className="tabular-nums">{progressValue}%</span>
          </div>
          <Progress value={progressValue} aria-label="Onboarding progress" />
        </div>
      )}

      <ol
        className={cn(
          "flex flex-col divide-y",
          variant === "page" ? "rounded-xl border bg-card" : "border-t",
        )}
      >
        {steps.map((step) => {
          const expanded = openId === step.id;
          return (
            <li key={step.id} className="flex flex-col">
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setOpenId(expanded ? null : step.id)}
                className={cn(
                  "flex w-full items-center gap-3 text-left transition-colors",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  variant === "page" ? "px-4 py-3.5" : "py-3",
                  !expanded && "hover:bg-muted/35",
                )}
              >
                <StepStatusIcon status={step.status} />
                <span
                  className={cn(
                    "min-w-0 flex-1 truncate text-sm font-medium",
                    step.status === "skipped" && "text-muted-foreground",
                  )}
                >
                  {step.title}
                </span>
                <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                  {step.status === "done" && <span className="text-success">Done</span>}
                  {step.status === "skipped" && <span>Skipped</span>}
                  <ChevronDown
                    className={cn(
                      "size-4 text-muted-foreground/70 transition-transform",
                      expanded && "rotate-180",
                    )}
                  />
                </span>
              </button>

              {expanded && (
                <div
                  className={cn(
                    "flex flex-col gap-3.5 pb-4",
                    variant === "page" ? "px-4 sm:pl-11" : "pl-0 sm:pl-7",
                  )}
                >
                  <p className="max-w-[60ch] text-[13px] leading-relaxed text-pretty text-muted-foreground">
                    {step.about}
                  </p>
                  <StepBody stepId={step.id} />
                  {step.status === "open" && (
                    <div className="flex items-center pt-0.5">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="-ml-2.5 text-muted-foreground"
                        onClick={() => handleSkipStep(step)}
                      >
                        Skip this step
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>

      {variant === "page" && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {complete ? (
            <>
              <p className="text-[13px] text-muted-foreground">
                You can reopen {START_NAME} any time in Settings.
              </p>
              <Button type="button" onClick={() => finishOnboarding()}>
                Finish
              </Button>
            </>
          ) : (
            <>
              <p className="text-[13px] text-muted-foreground">
                You can come back to this checklist later.
              </p>
              <Button type="button" variant="ghost" onClick={() => skipOnboarding()}>
                Skip onboarding
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

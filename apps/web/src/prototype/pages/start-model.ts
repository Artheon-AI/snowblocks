// PROTOTYPE ONLY. First-run onboarding ("Get started"): what has been done, and whether the
// checklist is still showing. Kept in the store by workspace, in memory only.
//
// The flow: a brand-new workspace asks only for its name. After that the person is in the app,
// on a page called "Get started" whose tile stays at the top of the rail until they finish or
// skip its checklist. Either way they are told it can be brought back from Settings, and
// bringing it back keeps what was done.
import { ArrowUpRight, Blocks, Bot, Globe, Import, UserPlus, type LucideIcon } from "lucide-react";
import { useMemo } from "react";

import { blocksFor, WORKSPACES, type Instance } from "../data";
import { store, useProto, type ProtoState, type StartState } from "../state";

/** The one name for the checklist, wherever it is drawn. */
export const START_NAME = "Get started";

// ---------------------------------------------------------------- steps

export type StartStepId = "block" | "external" | "domain" | "agent" | "data" | "invite";

export type StartStep = {
  id: StartStepId;
  icon: LucideIcon;
  title: string;
  /** One sentence. */
  about: string;
  /** The label of the step's one action, for the forms that only have room for a button. */
  action: string;
};

export const START_STEPS: StartStep[] = [
  {
    id: "block",
    icon: Blocks,
    title: "Add your first block",
    about: "A block is an app in your workspace, such as CRM or Knowledge.",
    action: "Add a block",
  },
  {
    id: "external",
    icon: ArrowUpRight,
    title: "Connect a tool you already use",
    about:
      "An external block keeps it one click away. It opens in your browser and its data stays with the vendor.",
    action: "Add a tool",
  },
  {
    id: "domain",
    icon: Globe,
    title: "Use your own domain",
    about: "Open Snowblocks at your own domain instead of your server's IP address.",
    action: "Open settings",
  },
  {
    id: "agent",
    icon: Bot,
    title: "Connect your agent",
    about:
      "Claude Code or Codex works here as you through Snowblocks MCP. Snowblocks has no assistant of its own.",
    action: "Copy the command",
  },
  {
    id: "data",
    icon: Import,
    title: "Bring in your data",
    about: "Your agent can add blocks and import contacts and deals from the tools you use now.",
    action: "Copy a prompt",
  },
  {
    id: "invite",
    icon: UserPlus,
    title: "Invite a teammate",
    about: "They get a user account on this instance and join this workspace only.",
    action: "Invite",
  },
];

const STEP_IDS: string[] = START_STEPS.map((step) => step.id);

/** On this computer there is nobody to give an address to, so that step is left out. */
const stepsFor = (address: string) =>
  address === "local" ? START_STEPS.filter((step) => step.id !== "domain") : START_STEPS;

/** Blocks offered as one-click picks inside the first two steps. */
export const QUICK_NATIVE = ["crm", "leads", "outreach", "knowledge"];
export const QUICK_EXTERNAL = ["stripe", "notion", "linear", "attio"];

/** What the person hands to their agent once it is connected. */
export const DATA_PROMPT = "How can I import my CRM data into Snowblocks?";

export const AGENT_KINDS = [
  { value: "claude", label: "Claude Code" },
  { value: "codex", label: "Codex" },
  { value: "other", label: "Other" },
];

function mcpAddress(instance: Instance): string {
  return instance.kind === "local" ? "http://localhost:4680/mcp" : `https://${instance.host}/mcp`;
}

/** What the person runs or pastes to connect their agent through Snowblocks MCP. */
export function agentCommand(kind: string, instance: Instance): { title: string; code: string } {
  const url = mcpAddress(instance);
  if (kind === "codex") {
    return { title: "Run in your terminal", code: `codex mcp add snowblocks --url ${url}` };
  }
  if (kind === "other") {
    return {
      title: "Add to your agent's MCP settings",
      code: JSON.stringify({ mcpServers: { snowblocks: { type: "http", url } } }, null, 2),
    };
  }
  return {
    title: "Run in your terminal",
    code: `claude mcp add --transport http snowblocks ${url}`,
  };
}

// ---------------------------------------------------------------- state

/** The workspace that is empty in the "First visit" scenario. */
const FIRST_WS = "labs";

const FRESH: StartState = {
  named: null,
  done: [],
  skipped: [],
  closed: null,
  reopened: false,
};
/** A workspace that has been lived in: onboarding was finished long ago. */
const SETTLED: StartState = { ...FRESH, named: "", done: STEP_IDS, closed: "finished" };

const scenarioOf = (s: ProtoState) => s.tweaks.scenario ?? "mix";
/** A first visit only means something where the scenario really leaves the workspace empty. */
const isFirst = (s: ProtoState) =>
  scenarioOf(s) === "first" && blocksFor(s.ws, "first").length === 0;
/** The first run and the lived-in workspace keep their onboarding apart. */
const keyOf = (s: ProtoState) => (isFirst(s) ? `${s.ws}:first` : s.ws);

/** What is stored, before anything is read off the workspace itself. */
function storedOf(s: ProtoState): StartState {
  return s.start[keyOf(s)] ?? (isFirst(s) ? FRESH : SETTLED);
}

/** What is stored plus what the workspace shows: a step is done once its block is there. */
function stateOf(s: ProtoState): StartState {
  const stored = storedOf(s);
  const blocks = blocksFor(s.ws, scenarioOf(s), s.addedBlocks[s.ws]);
  const seen = new Set(stored.done);
  if (blocks.some((block) => block.kind !== "external")) seen.add("block");
  if (blocks.some((block) => block.kind === "external")) seen.add("external");
  const done = STEP_IDS.filter((id) => seen.has(id));
  return { ...stored, done, skipped: stored.skipped.filter((id) => !seen.has(id)) };
}

function update(patch: (current: StartState) => Partial<StartState>): void {
  store.set((s) => {
    const current = storedOf(s);
    return { start: { ...s.start, [keyOf(s)]: { ...current, ...patch(current) } } };
  });
}

/** The onboarding state of the current workspace. */
export function useStart(): StartState & {
  /** The first screen (name your workspace) is still to be answered. */
  unnamed: boolean;
  /** The checklist is within reach: not put away, or brought back from Settings. */
  showing: boolean;
  /** How many steps there are, and how many are done or skipped. */
  total: number;
  resolved: number;
} {
  const json = useProto((s) => JSON.stringify(stateOf(s)));
  const address = useProto((s) => s.tweaks.domain ?? "own");
  return useMemo(() => {
    const state = JSON.parse(json) as StartState;
    return {
      ...state,
      unnamed: state.named === null,
      showing: state.named !== null && (state.closed === null || state.reopened),
      total: stepsFor(address).length,
      resolved: state.done.length + state.skipped.length,
    };
  }, [json, address]);
}

export type StepStatus = "open" | "done" | "skipped";
export type StepView = StartStep & { status: StepStatus };

/** The steps with where each one stands, and the first one still open. */
export function useSteps(): {
  steps: StepView[];
  next: StepView | undefined;
  resolved: number;
  total: number;
  complete: boolean;
} {
  const { done, skipped } = useStart();
  const address = useProto((s) => s.tweaks.domain ?? "own");
  return useMemo(() => {
    const steps = stepsFor(address).map((step): StepView => {
      const status = done.includes(step.id)
        ? "done"
        : skipped.includes(step.id)
          ? "skipped"
          : "open";
      return { ...step, status };
    });
    const resolved = steps.filter((step) => step.status !== "open").length;
    return {
      steps,
      next: steps.find((step) => step.status === "open"),
      resolved,
      total: steps.length,
      complete: resolved === steps.length,
    };
  }, [done, skipped, address]);
}

/** True while the first-run screen takes the place of the shell. */
export function useSetupOpen(): boolean {
  return useProto((s) => s.overlay === "setup" || storedOf(s).named === null);
}

// ---------------------------------------------------------------- actions

export function nameWorkspace(name: string): void {
  update(() => ({ named: name.trim() || "My workspace" }));
}

export function completeStep(id: string): void {
  update((current) =>
    current.done.includes(id)
      ? {}
      : { done: [...current.done, id], skipped: current.skipped.filter((entry) => entry !== id) },
  );
}

/** Leave one step out. It can still be done later. */
export function skipStep(id: string): void {
  update((current) =>
    current.done.includes(id) || current.skipped.includes(id)
      ? {}
      : { skipped: [...current.skipped, id] },
  );
}

/** "Finish" once every step is done. */
export function finishStart(): void {
  update(() => ({ closed: "finished", reopened: false }));
}

/** "Skip onboarding" at any point. */
export function skipStart(): void {
  update(() => ({ closed: "skipped", reopened: false }));
}

/** From Settings: put "Get started" back where it was, keeping what was done. */
export function reopenStart(): void {
  update(() => ({ reopened: true }));
}

/** For the tweaks panel: a brand-new, unnamed, empty workspace, as on the very first visit. */
export function restartFirstRun(): void {
  store.set((s) => {
    const start = { ...s.start };
    delete start[`${FIRST_WS}:first`];
    const addedBlocks = { ...s.addedBlocks };
    delete addedBlocks[FIRST_WS];
    return {
      ws: FIRST_WS,
      at: "home",
      peek: null,
      peekBack: [],
      peekAhead: [],
      settings: null,
      overlay: null,
      tweaks: { ...s.tweaks, scenario: "first", domain: "ip" },
      start,
      addedBlocks,
      tabs: { ...s.tabs, [FIRST_WS]: [] },
    };
  });
}

// ---------------------------------------------------------------- the typed name

/** Two letters for the workspace mark, from the name as typed. */
export function shortOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters =
    words.length > 1
      ? `${words[0]?.charAt(0) ?? ""}${words[1]?.charAt(0) ?? ""}`
      : (words[0] ?? "").slice(0, 2);
  return letters.toUpperCase();
}

// The name typed on the first screen becomes the workspace's name for the rest of the session.
// The synthetic workspaces are plain objects that everything reads, so the name is written onto
// them here. The real thing would be a rename; nav.ts could read it from the store instead.
const ORIGINAL = new Map(WORKSPACES.map(({ id, name, short }) => [id, { name, short }]));

function applyNames(): void {
  const { start, tweaks } = store.get();
  for (const workspace of WORKSPACES) {
    const typed = tweaks.scenario === "first" && start[`${workspace.id}:first`]?.named;
    const original = ORIGINAL.get(workspace.id);
    if (!original) continue;
    workspace.name = typed || original.name;
    workspace.short = typed ? shortOf(typed) : original.short;
  }
}

store.subscribe(applyNames);
applyNames();

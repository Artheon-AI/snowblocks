// PROTOTYPE ONLY. First-run onboarding ("Get started"): what has been done, and whether the
// checklist is still showing. Kept in the store by workspace, in memory only.
//
// The flow: a brand-new workspace asks only for its name. After that the person is in the app,
// on a page called "Get started" whose tile stays at the top of the rail until they finish or
// skip its checklist. Help brings it back, and keeps what was done.
import { useMemo } from "react";

import { blocksFor, WORKSPACES, type Instance } from "../data";
import { blocksOf } from "../nav";
import { store, useProto, type ProtoState, type StartState } from "../state";
import { invitationsOf, membersOf } from "./people";

/** The one name for the checklist, wherever it is drawn. */
export const START_NAME = "Get started";

// ---------------------------------------------------------------- steps

export type StartStepId = "block" | "external" | "domain" | "agent" | "data" | "invite";

export type StartStep = {
  id: StartStepId;
  title: string;
  /** Why someone would do it. */
  about: string;
  /** What it says once it is done, unless pages/start.tsx says it from what is there. */
  after?: string;
  action: string;
  /** The label of the action once the step is done. */
  again: string;
  /** Not everyone wants it, so it never holds up the others. */
  optional?: boolean;
  /** Waits for the native blocks. */
  later?: boolean;
};

// "Add the apps you use", "Use your own domain" and "Invite a teammate" are in the live app.
// "Connect your agent" comes next. The two marked `later` wait for the native blocks.
export const START_STEPS: StartStep[] = [
  {
    id: "block",
    title: "Choose your blocks",
    about: "A block is an app in your workspace. Snowblocks builds nine, and all are ticked.",
    action: "Choose blocks",
    again: "Add another",
    later: true,
  },
  {
    id: "external",
    title: "Add the apps you use",
    about: "Your team finds them on the same rail as your blocks.",
    action: "Browse apps",
    again: "Add another",
  },
  {
    id: "domain",
    title: "Use your own domain",
    about: "Optional. Open Snowblocks at your own domain instead of your server’s IP address.",
    action: "Open settings",
    again: "Open settings",
    optional: true,
  },
  {
    id: "agent",
    title: "Connect your agent",
    about: "Claude, Codex or another agent works here as you.",
    after: "Your agent works here as you.",
    action: "Connect",
    again: "Show the command",
  },
  {
    id: "data",
    title: "Bring in your data",
    about: "Optional. Your agent imports contacts and deals from the tools you use now.",
    after: "Your agent has what it needs.",
    action: "Show how",
    again: "Show how",
    optional: true,
    later: true,
  },
  {
    id: "invite",
    title: "Invite a teammate",
    about: "They get the same apps, and you work in one place.",
    action: "Invite a teammate",
    again: "Invite someone else",
  },
];

const STEP_IDS: string[] = START_STEPS.map((step) => step.id);

/** On this machine there is nobody to give an address to, so that step is left out. */
const stepsFor = (address: string, later: boolean) =>
  START_STEPS.filter(
    (step) => (later || !step.later) && !(address === "local" && step.id === "domain"),
  );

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

/** What the person runs or pastes to connect their agent, and what happens after that. */
export function agentCommand(
  kind: string,
  instance: Instance,
): { title: string; code: string; then: string } {
  const url = mcpAddress(instance);
  if (kind === "codex") {
    return {
      title: "Run in your terminal",
      code: `codex mcp add snowblocks --url ${url}`,
      then: "Your browser opens and asks if you allow it.",
    };
  }
  if (kind === "other") {
    return {
      title: "Address",
      code: url,
      then:
        instance.kind === "local"
          ? "Add it as an MCP server in your agent. Agents that run in the cloud, such as chats on claude.ai, can’t reach this machine."
          : "Add it as an MCP server in your agent, or as a connector in Claude or ChatGPT.",
    };
  }
  return {
    title: "Run in your terminal",
    // Without a scope it would only be there in the folder where the command ran.
    code: `claude mcp add --scope user --transport http snowblocks ${url}\nclaude mcp login snowblocks`,
    then: "Your browser opens and asks if you allow it.",
  };
}

// ---------------------------------------------------------------- state

/** The workspace that is empty in the "First visit" scenario. */
const FIRST_WS = "labs";

const FRESH: StartState = {
  named: null,
  done: [],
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

/** What is stored plus what the workspace shows, so what someone undid counts as undone. */
function stateOf(s: ProtoState): StartState {
  const stored = storedOf(s);
  const blocks = blocksOf(s);
  const shown: Partial<Record<string, boolean>> = {
    // Someone who wants none of them has chosen too.
    block: blocks.some((block) => block.kind !== "external") || stored.done.includes("block"),
    external: blocks.some((block) => block.kind === "external"),
    domain: (s.tweaks.domain ?? "own") === "own",
    invite: membersOf(s).length > 1 || invitationsOf(s).some((entry) => entry.state === "open"),
  };
  return { ...stored, done: STEP_IDS.filter((id) => shown[id] ?? stored.done.includes(id)) };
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
  /** The checklist is within reach: not put away, or brought back from Help. */
  showing: boolean;
} {
  const json = useProto((s) => JSON.stringify(stateOf(s)));
  return useMemo(() => {
    const state = JSON.parse(json) as StartState;
    return {
      ...state,
      unnamed: state.named === null,
      showing: state.named !== null && (state.closed === null || state.reopened),
    };
  }, [json]);
}

export type StepView = StartStep & { done: boolean };

/** The steps with where each one stands, and the first one still to do. */
export function useSteps(): {
  steps: StepView[];
  next: StepView | undefined;
  complete: boolean;
} {
  const { done } = useStart();
  const address = useProto((s) => s.tweaks.domain ?? "own");
  const later = useProto((s) => s.tweaks.pages === "later");
  return useMemo(() => {
    const steps = stepsFor(address, later).map((step): StepView => ({
      ...step,
      done: done.includes(step.id),
    }));
    const next = steps.find((step) => !step.done && !step.optional);
    return { steps, next, complete: next === undefined };
  }, [done, address, later]);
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
  update((current) => (current.done.includes(id) ? {} : { done: [...current.done, id] }));
}

/** Take the checklist out of the rail, whether everything is done or not. */
export function endStart(how: "finished" | "skipped"): void {
  update(() => ({ closed: how, reopened: false }));
}

/** From Help: put "Get started" back where it was, keeping what was done. */
export function reopenStart(): void {
  update(() => ({ reopened: true }));
}

/** For the tweaks panel: a brand-new, unnamed, empty workspace, as on the very first visit. */
export function restartFirstRun(): void {
  store.set((s) => {
    const start = { ...s.start };
    delete start[`${FIRST_WS}:first`];
    const without = <T>(held: Record<string, T>): Record<string, T> => {
      const {
        [FIRST_WS]: _ws,
        [`${FIRST_WS}:first`]: _first,
        [`${FIRST_WS}|first`]: _rail,
        ...rest
      } = held;
      return rest;
    };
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
      addedBlocks: without(s.addedBlocks),
      removedBlocks: without(s.removedBlocks),
      offRail: without(s.offRail),
      railOrder: without(s.railOrder),
      members: without(s.members),
      invitations: without(s.invitations),
      names: without(s.names),
      tabs: { ...s.tabs, [FIRST_WS]: [] },
    };
  });
}

export function renameWorkspace(id: string, name: string): void {
  store.set((s) => ({ names: { ...s.names, [id]: name } }));
}

// ---------------------------------------------------------------- the typed name

// The name typed on the first screen becomes the workspace's name for the rest of the session.
// The synthetic workspaces are plain objects that everything reads, so the name is written onto
// them here. The real thing would be a rename; nav.ts could read it from the store instead.
const ORIGINAL = new Map(WORKSPACES.map(({ id, name }) => [id, name]));

function applyNames(): void {
  const { start, tweaks, names } = store.get();
  for (const workspace of WORKSPACES) {
    const typed = tweaks.scenario === "first" && start[`${workspace.id}:first`]?.named;
    const original = ORIGINAL.get(workspace.id);
    if (!original) continue;
    workspace.name = names[workspace.id] ?? (typed || original);
  }
}

store.subscribe(applyNames);
applyNames();

// PROTOTYPE ONLY. First-run onboarding ("Get started"): what has been done, and whether the
// checklist is still showing. Kept in the store by workspace, in memory only.
//
// The flow: a brand-new workspace asks only for its name. After that the person is in the app
// and a checklist called "Get started" stays within reach until they finish or skip it. Either
// way they are told it can be brought back from Settings, and bringing it back keeps what was
// done.
import { store, useProto, type ProtoState, type StartState } from "../state";

const FRESH: StartState = { named: null, done: [], closed: null, reopened: false };
/** A workspace that has been lived in: onboarding was finished long ago. */
const SETTLED: StartState = { named: "", done: [], closed: "finished", reopened: false };

function stateOf(s: ProtoState): StartState {
  const own = s.start[s.ws];
  if (own) return own;
  return (s.tweaks.scenario ?? "mix") === "first" ? FRESH : SETTLED;
}

function update(patch: (current: StartState) => Partial<StartState>): void {
  store.set((s) => {
    const current = stateOf(s);
    return { start: { ...s.start, [s.ws]: { ...current, ...patch(current) } } };
  });
}

/** The onboarding state of the current workspace. */
export function useStart(): StartState & {
  /** The first screen (name your workspace) is still to be answered. */
  unnamed: boolean;
  /** The checklist is within reach: not put away, or brought back from Settings. */
  showing: boolean;
} {
  const json = useProto((s) => JSON.stringify(stateOf(s)));
  const state = JSON.parse(json) as StartState;
  return {
    ...state,
    unnamed: state.named === null,
    showing: state.named !== null && (state.closed === null || state.reopened),
  };
}

export function nameWorkspace(name: string): void {
  update(() => ({ named: name.trim() || "My workspace" }));
}

export function completeStep(id: string): void {
  update((current) => (current.done.includes(id) ? {} : { done: [...current.done, id] }));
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

import type { Act } from "./act";
import type { Runs } from "./runs";
import type { Store } from "./store";
import type { Did } from "./steps";
import type { OwnRun, Requests } from "./types";

/** What somebody does with what an agent did in one go: look at it, be done with it or take it back. */
export function createRunsOfPerson({
  requests,
  store,
  runs,
  undo,
}: {
  requests: Pick<Requests, "run" | "keepRun">;
  store: Pick<Store, "history" | "take">;
  runs: Pick<Runs, "keep">;
  undo: (run: string, what: Did) => Act["id"];
}) {
  /** Runs that this person is done with, as long as the server did not say that it knows. */
  const keeping = new Set<string>();
  async function keep(run: string) {
    keeping.add(run);
    const answer = await requests.keepRun(run);
    if (answer) keeping.delete(run);
    if (answer === "refused") runs.keep(run, false);
  }
  return {
    /** The server answered, so it can hear of those that it does not know yet. */
    reached: () => keeping.forEach((run) => void keep(run)),
    /** What is left of a run, with each value before and after. */
    async readRun(run: string, cursor?: string) {
      const began = store.history();
      const answer = await requests.run(run, cursor);
      if (!answer || began !== store.history()) return undefined;
      const { revision, mark, linked, people } = answer;
      store.take({ revision, mark, records: [], linked, people });
      return answer;
    },
    /** Be done with what an agent changed. The lines about it go at once, and elsewhere soon. */
    keepRun(run: string) {
      runs.keep(run);
      void keep(run);
    },
    /** Take back everything that an agent did in one go. */
    undoRun({ run, agent, did }: Pick<OwnRun, "run" | "agent" | "did">) {
      const changes = did.reduce(
        (all, { values, added, deleted, restored }) => all + values + added + deleted + restored,
        0,
      );
      return undo(run, { did: "run", changes, agent });
    },
  };
}

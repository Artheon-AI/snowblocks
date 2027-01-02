import { createRunner } from "./runner";
import type { Store } from "./store";
import { createTold } from "./told";
import type { Counted, Requests } from "./types";

export type Filled = { counted: Counted | undefined; failed: boolean };
/** On how many records of a kind each field of the team says something, while somebody looks at it. */
export function createFilled(
  kind: string,
  { ask, store }: { ask: Requests["countedFields"]; store: Pick<Store, "history"> },
) {
  let now: Filled = { counted: undefined, failed: false };
  const told = createTold();
  const runner = createRunner<Counted>({
    store,
    read: () => ask(kind),
    done(found) {
      now = { counted: found ?? now.counted, failed: !found };
      told.tell("now");
    },
  });
  return {
    get: () => now,
    watch: (changed: () => void) => told.watch("now", changed),
    show: () => runner.show(),
    hear: () => runner.hear(),
    reached: () => runner.reached(),
    restart: () => runner.restart(),
  };
}

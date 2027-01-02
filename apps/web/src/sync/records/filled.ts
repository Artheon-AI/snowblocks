import { createRunner } from "./runner";
import type { Store } from "./store";
import { createTold } from "./told";

export type Filled<Found> = { counted: Found | undefined; failed: boolean };
/** What is counted of the records of a kind, while somebody looks at it. */
export function createFilled<Found>({
  ask,
  store,
}: {
  /** Null if the server refused, and nothing when nobody answered. */
  ask: () => Promise<Found | null | undefined>;
  store: Pick<Store, "history">;
}) {
  let now: Filled<Found> = { counted: undefined, failed: false };
  const told = createTold();
  const runner = createRunner<Found>({
    store,
    read: ask,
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

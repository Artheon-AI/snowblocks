import type { SnowblocksApiClient } from "@snowblocks/api-client";
import { useEffect, useEffectEvent, useSyncExternalStore } from "react";

/** Between two questions whether it is over. */
const PAUSE = 1000;
/** After so long something is wrong, whatever the instance says. It takes about a minute. */
const LONGEST = 10 * 60_000;

/** Whether one instance is being updated, as its own answers say. */
class Update {
  isOn = false;
  /** How many were over since this page is open. */
  over = 0;
  private readonly told = new Set<() => void>();
  /** When the instance first said that it is updated. */
  private began = 0;
  /** It took too long. From here on people see the outage, until the instance works again. */
  private late = false;

  constructor(client: SnowblocksApiClient) {
    client.use({
      onResponse: async ({ response, schemaPath }) => {
        // Everything else is behind the same door, so this one speaks for all.
        if (schemaPath === "/api/readiness" && response.ok) this.end(true);
        else if (response.status === 503 && (await saysUpdating(response.clone())))
          this.begin(client);
      },
    });
  }

  readonly watch = (changed: () => void) => {
    this.told.add(changed);
    return () => this.told.delete(changed);
  };

  private begin(client: SnowblocksApiClient) {
    if (this.isOn || this.late) return;
    this.isOn = true;
    this.began = Date.now();
    this.told.forEach((tell) => tell());
    void this.follow(client);
  }

  /** While the new version starts nobody answers at all, so the page goes on asking. */
  private async follow(client: SnowblocksApiClient) {
    while (this.isOn) {
      await new Promise((resolve) => setTimeout(resolve, PAUSE));
      if (Date.now() - this.began > LONGEST) this.end(false);
      if (!this.isOn) return;
      const signal = AbortSignal.timeout(5000);
      // `onResponse` hears the answer.
      await client.GET("/api/readiness", { cache: "no-store", signal }).catch(() => undefined);
    }
  }

  private end(isBack: boolean) {
    if (!this.isOn && !this.late) return;
    this.isOn = false;
    this.late = !isBack;
    if (isBack) this.over++;
    this.told.forEach((tell) => tell());
  }
}

/** A proxy says 503 too, and means something else. */
async function saysUpdating(answer: Response) {
  const said = (await answer.json().catch(() => undefined)) as
    | { error?: string; status?: string }
    | undefined;
  return said?.error === "updating" || said?.status === "updating";
}

const updates = new WeakMap<SnowblocksApiClient, Update>();
/** Hear from every answer to this client whether its instance is being updated. */
export function watchUpdates(client: SnowblocksApiClient) {
  if (!updates.has(client)) updates.set(client, new Update(client));
  return client;
}

const never = () => () => {};
/** Whether nobody can use the instance now, because it is being updated. */
export function useUpdating(client: SnowblocksApiClient) {
  const update = updates.get(client);
  return useSyncExternalStore(update?.watch ?? never, () => !!update?.isOn);
}

/** Do something each time an update is over, while this is on screen. */
export function useAfterUpdate(client: SnowblocksApiClient, act: () => void) {
  const update = updates.get(client);
  const over = useSyncExternalStore(update?.watch ?? never, () => update?.over ?? 0);
  const onOver = useEffectEvent(act);
  useEffect(() => {
    if (over) onOver();
  }, [over]);
}

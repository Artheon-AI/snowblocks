import { isChange, optionsOf } from "./entries";
import type { By, Named, Requests } from "./types";

/**
 * Who changed one of these fields of a record last, or deleted it. Nothing if nobody did, or if
 * there is no answer.
 */
const whoChanged =
  (requests: Pick<Requests, "history">) =>
  async ({ kind, id }: Named, what: string[] | "deleted"): Promise<By | undefined> => {
    const history = await requests.history({ kind, id, show: "change" });
    for (const entry of history?.entries ?? []) {
      if (entry.entry !== "change" || entry.record_id !== id) continue;
      const isIt =
        what === "deleted"
          ? entry.what === what
          : entry.fields.some(({ field }) => what.includes(field));
      // Nobody for what the server did by itself.
      if (isIt) return entry.person ? entry : undefined;
    }
    return undefined;
  };

/** Who removed this option of a list last. */
const whoRemoved =
  (requests: Pick<Requests, "history">) =>
  async (option: string): Promise<By | undefined> => {
    const history = await requests.history({ show: "change" });
    const entry = history?.entries.find(
      (one) =>
        isChange(one) && optionsOf(one).some(({ id, what }) => id === option && what === "removed"),
    );
    return entry && isChange(entry) && entry.person ? entry : undefined;
  };

export const whoDid = (requests: Pick<Requests, "history">) => ({
  whoChanged: whoChanged(requests),
  whoRemoved: whoRemoved(requests),
});

import type { By, Named, Requests } from "./types";

/**
 * Who changed one of these fields of a record last, or deleted it. Nothing if nobody did, or if
 * there is no answer.
 */
export const whoChanged =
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

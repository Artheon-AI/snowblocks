import type { SnowblocksApiClient } from "@snowblocks/api-client";
import { expect, it } from "vitest";

import { requestsOf } from "@/sync/records/requests";

it("says of new records what follows from them, also for one that came along", async () => {
  const saved = (kind: string, id: string, follows?: string[]) => ({
    ...{ kind, id, version: 1, replaced: [] },
    ...(follows && { follows }),
  });
  const data = {
    ...{ revision: 7, mark: "m1", also: [saved("contact", "p1")] },
    records: [saved("company", "c1", ["status"]), saved("deal", "d1")],
  };
  const client = { POST: () => Promise.resolve({ data }) } as unknown as SnowblocksApiClient;
  const context = { workspace_id: "w1" } as Parameters<typeof requestsOf>[1];
  const answer = await requestsOf(client, context, () => undefined).add("o1", []);
  expect(answer).toMatchObject({ revision: 7, also: [{ id: "p1" }] });
  expect((answer as { follows: object[] }).follows).toContainEqual({
    ...{ kind: "company", id: "c1", fields: ["status"] },
  });
});

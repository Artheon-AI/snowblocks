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

it("says on which version somebody wrote", async () => {
  const asked: unknown[] = [];
  const data = { records: [{ kind: "task", id: "t1", version: 4, replaced: [] }], also: [] };
  const POST = (_: string, { body }: { body: unknown }) => {
    asked.push(body);
    return Promise.resolve({ data });
  };
  const client = { POST } as unknown as SnowblocksApiClient;
  const context = { workspace_id: "w1" } as Parameters<typeof requestsOf>[1];
  const edit = [{ field: "title", saw: "Call", want: "Call Ada" }];
  await requestsOf(client, context, () => undefined).save("o1", "task", "t1", edit, 3);
  expect(asked).toMatchObject([{ records: [{ kind: "task", id: "t1", version: 3, edit }] }]);
});

it("says of a move for what the server made something by itself", async () => {
  const effect = { source: "deal", purpose: "try_again", what: "added", day: "2027-03-03" };
  const made = { kind: "task", id: "t1", version: 1, replaced: [], effect };
  const data = { ...{ revision: 7, mark: "m1", also: [made] }, records: [] };
  const client = { POST: () => Promise.resolve({ data }) } as unknown as SnowblocksApiClient;
  const context = { workspace_id: "w1" } as Parameters<typeof requestsOf>[1];
  const answer = await requestsOf(client, context, () => undefined).put("o1", []);
  expect(answer).toMatchObject({ follows: [{ kind: "task", id: "t1", effect }] });
});

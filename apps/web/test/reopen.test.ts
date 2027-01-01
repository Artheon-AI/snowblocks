import type { SnowblocksApiClient } from "@snowblocks/api-client";
import { QueryClient } from "@tanstack/react-query";
import { expect, test } from "vitest";

import { resume } from "../src/sync/reopen";

const block = (version: number, name: string) => ({
  ...{ block_id: "a", version, name, personal: false },
  ...{ destination: "https://app.example/", paint: "blue" as const, glyph: null },
});
const actor = { instance_id: "i", account_id: "me" };
const context = { actor, workspace_id: "w", membership_id: "m" };
const kept = {
  ...{ membership_id: "m", role: "editor" as const, position: 4, mark: "m4" },
  blocks: [block(4, "Older")],
  layout: { version: 0, entries: [], off: [], changed: {} },
  workspace: { version: 0, name: "North" },
};

/** What a page starts with that kept everything up to 4, if it is answered this. */
async function opened(after: number, position: number, changes: unknown[]) {
  const data = {
    after,
    position,
    mark: `m${String(position)}`,
    role: "editor",
    people: [],
    changes,
  };
  const client = { POST: () => Promise.resolve({ data }) } as unknown as SnowblocksApiClient;
  const { signal } = new AbortController();
  const list = await resume({ client, cache: new QueryClient(), signal }, context, kept)();
  return typeof list === "object" ? list.first.blocks[0]!.name : list;
}

test("a page starts with what the device kept only after an answer to what it asked", async () => {
  const renamed = { position: 6, mark: "m6", operation_id: "o", block: block(6, "Newer") };
  expect(await opened(4, 6, [renamed])).toBe("Newer");
  expect(await opened(4, 4, [])).toBe("Older");
  // The answer to what the page before it asked, once more. By now the block has another name.
  expect(await opened(2, 4, [])).toBeUndefined();
});

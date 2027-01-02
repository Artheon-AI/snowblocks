import { createClientWith } from "@snowblocks/api-client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { kinds } from "../src/features/native-blocks/crm/kinds";
import { createRecords, type RecordsOfPage } from "../src/sync/records/records";
import { requestsOf } from "../src/sync/records/requests";
import type { Query } from "../src/sync/records/types";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }));
afterEach(() => void vi.useRealTimers());
const after = (ms: number) => vi.advanceTimersByTimeAsync(ms);

type Answer = { status: number; body: unknown };
const point = { revision: 1, mark: "one" };
const around = { ...point, linked: [], people: [], depends_on: ["contact"] };
const refusal = { status: 400, body: { error: "invalid_request" } };
const empty = {
  list: { ...around, records: [], count: 0, next: null },
  hits: { ...around, hits: [], count: 0, next: null },
  pipeline: { ...around, records: [], stages: [] },
  history: { ...around, entries: [], next: null },
  read: { ...around, records: [] },
  fields: { fields: [] },
};

/** A page on a server of which one part answers so. Like the real one it then asks for news at once. */
function page(part: keyof typeof empty, answer: () => Answer | undefined) {
  const asked: string[] = [];
  const client = createClientWith("https://north.example.test", async (request) => {
    await new Promise((go) => setTimeout(go, 10));
    const name = new URL(request.url).pathname.split("/").at(-1) as keyof typeof empty;
    asked.push(name);
    const own = name === part ? answer() : { status: 200, body: empty[name] };
    if (!own) throw new TypeError("Nobody answered");
    return Response.json(own.body, { status: own.status });
  });
  const requests = requestsOf(client, { workspace_id: "north" } as never, () => records.wake());
  const records: RecordsOfPage = createRecords(kinds, requests, {
    restored: () => {},
    unsaved: () => {},
  });
  const news = () =>
    records.hear(records.point(), { ...point, known: true, changed: [], many: [] } as never);
  records.follow(() => void setTimeout(news, 10));
  return { records, news, times: () => asked.filter((one) => one === part).length };
}
const contacts: Query = { kind: "contact" };

const shown: [keyof typeof empty, (records: RecordsOfPage) => void][] = [
  ["list", (records) => void records.list(contacts).show()],
  ["pipeline", (records) => void records.board({ kind: "deal" }).show()],
  ["hits", (records) => void records.hits({ ...contacts, search: "Ada" }).show()],
  ["history", (records) => void records.timeline({}).show()],
  ["read", (records) => void records.show(["ada"])],
  ["fields", (records) => (records.watch("fields", () => {}), void records.learn("contact"))],
];
test.each(shown)(
  "what the server refuses is asked for ever more seldom: %s",
  async (part, show) => {
    const p = page(part, () => refusal);
    show(p.records);
    await after(30_000);
    // After half a second, one, two, four, eight, and then ten at most.
    expect(p.times()).toBeGreaterThanOrEqual(5);
    expect(p.times()).toBeLessThanOrEqual(7);
  },
);

test("another question is asked at once, and so is one that the server could not be reached for", async () => {
  let answer: Answer | undefined = refusal;
  const p = page("list", () => answer);
  p.records.list(contacts).show();
  await after(20_000);
  const before = p.times();
  p.records.list({ ...contacts, search: "Ada" }).show();
  await after(20);
  expect(p.times()).toBe(before + 1);

  answer = undefined;
  const other = page("list", () => answer);
  const list = other.records.list(contacts);
  list.show();
  await after(8_000);
  expect(list.get().failed).toBe(true);
  answer = { status: 200, body: empty.list };
  other.news();
  await after(20);
  expect(list.get()).toMatchObject({ failed: false, count: 0 });
});

test("whoever presses Retry does not wait", async () => {
  let answer = refusal as Answer;
  const p = page("list", () => answer);
  const list = p.records.list(contacts);
  list.show();
  await after(8_000);
  answer = { status: 200, body: empty.list };
  list.retry();
  await after(20);
  expect(list.get()).toMatchObject({ failed: false, count: 0 });
});

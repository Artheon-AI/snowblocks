import { expect, test } from "vitest";

import { lookFor } from "../../../src/features/native-blocks/crm/tasks/names";
import { stepOf } from "../../../src/features/native-blocks/crm/tasks/next-step";
import type { Query, RecordData } from "../../../src/sync/records/types";

const one = (kind: string, id: string, more: object = {}) =>
  ({ kind, id, name: id, version: 1, ...more }) as RecordData;

/** A server with these, which gives only the first `most` of them. */
function having(all: RecordData[], most = 50) {
  const asked: Query[] = [];
  const has = (name: string, text: unknown) =>
    name.toLowerCase().includes(String(text).toLowerCase());
  return {
    asked,
    firstOf(query: Query) {
      asked.push(query);
      const { kind, any = [], where = [], search = "" } = query;
      const found = all.filter(
        (one) =>
          one.kind === kind &&
          has(one.name, search) &&
          (!any.length || any.some(({ value }) => has(one.name, value))) &&
          where.every(({ field }) => !(field in one)),
      );
      return Promise.resolve({ rows: found.slice(0, most), count: found.length });
    },
  };
}
const idsOf = async (...given: Parameters<typeof lookFor>) =>
  (await lookFor(...given))?.map(({ id }) => id);

test("two names together find somebody whom many share one of them with", async () => {
  const others = Array.from({ length: 5 }, (_, at) => one("contact", `Nora ${String(at)}`));
  const server = having([...others, one("contact", "Nora Berg")], 3);
  expect(await idsOf(server, ["nora", "berg"])).toContain("Nora Berg");
});

test("an open deal is found behind many that are over", async () => {
  const over = Array.from({ length: 5 }, (_, at) =>
    one("deal", `Berg ${String(at)}`, { closed: "2026-01-02" }),
  );
  const found = await lookFor(having([...over, one("deal", "Berg, pilot")], 3), ["berg"]);
  expect(found?.filter(({ isWorkedOn }) => isWorkedOn).map(({ id }) => id)).toEqual([
    "Berg, pilot",
  ]);
});

test("no name asks nothing, and one kind without an answer leaves all of it open", async () => {
  const server = having([]);
  expect(await lookFor(server, [])).toEqual([]);
  expect(server.asked).toEqual([]);
  const deaf = {
    firstOf: (query: Query) =>
      query.kind === "deal" ? Promise.resolve(undefined) : server.firstOf(query),
  };
  expect(await lookFor(deaf, ["berg"])).toBeUndefined();
});

test("a next step is a task about the deal for its owner, and an empty line is none", () => {
  const deal = { kind: "deal", id: "pilot" };
  expect(stepOf("  ", "2026-12-14", deal, "felix")).toEqual([]);
  expect(stepOf("Send proposal, Friday", "2026-12-14", deal, "felix")).toMatchObject([
    {
      kind: "task",
      add: { title: "Send proposal", due: "2026-12-18", owner: "felix", about: [deal] },
    },
  ]);
  expect(stepOf("Send proposal", "2026-12-14", deal, "")[0]!.add).toEqual({
    ...{ title: "Send proposal", owner: null, about: [deal] },
  });
});

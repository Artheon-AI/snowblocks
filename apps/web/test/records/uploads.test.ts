import limit from "@catalog/file-limit.json";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import type { Added, Adding, Problem } from "../../src/sync/records/types";
import { createUploads } from "../../src/sync/records/uploads";
import type { TransferProblem, Transfers } from "../../src/sync/transfers/types";
import { settled } from "./page";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
afterEach(() => void vi.useRealTimers());

const company = { kind: "company", id: "company-1" };
const file = (name: string, size = 5) => {
  const content = new File(["hello"], name);
  Object.defineProperty(content, "size", { value: size });
  return content;
};
type Sent = { ok: () => Promise<void>; fail: (why: TransferProblem) => Promise<void> };
type Saved = {
  operation: string;
  record: Adding;
  ok: () => Promise<void>;
  lost: () => Promise<void>;
  refuse: (problem: Problem, field?: string) => Promise<void>;
};

/** The engine with a server on which each request waits for the test. */
function putting() {
  const [sent, saves]: [Sent[], Saved[]] = [[], []];
  let stopped = 0;
  const send: Transfers["send"] = (_, { signal }) =>
    new Promise((done) => {
      const upload = `upload-${String(sent.length + 1)}`;
      signal.addEventListener("abort", () => stopped++);
      sent.push({
        ok: () => (done({ upload }), settled()),
        fail: (problem) => (done({ problem }), settled()),
      });
    });
  const add = (operation: string, record: Adding) =>
    new Promise<Added | undefined>((done) => {
      const end = (answer?: Added) => (done(answer), settled());
      saves.push({
        ...{ operation, record, lost: () => end() },
        ok: () => end({ also: [], revision: 2, mark: "m" } as unknown as Added),
        refuse: (problem, field) =>
          end({ problem: "invalid", problems: [{ reason: problem, field }] } as unknown as Added),
      });
    });
  let count = 0;
  const removed: string[] = [];
  const uploads = createUploads({
    ...{ transfers: { send }, add, counted: () => count++ },
    remove: ({ id }) => removed.push(id),
  });
  const states = () => uploads.of(company.id).map(({ state }) => state);
  return { uploads, sent, saves, states, removed, stopped: () => stopped, counted: () => count };
}

test("the content goes up first, and then a save makes it a file on this record", async () => {
  const { uploads, sent, saves, states } = putting();
  uploads.start("file", [file("offer\n 1.pdf")], company);
  expect([states(), saves.length, uploads.unsaved()]).toEqual([["sending"], 0, 1]);
  await sent[0]!.ok();
  const { id } = uploads.of(company.id)[0]!;
  expect(saves[0]!.record).toEqual({
    ...{ kind: "file", id, upload: "upload-1" },
    add: { name: "offer 1.pdf", about: [company] },
  });
  await saves[0]!.ok();
  // It stays until its list has it.
  uploads.arrived(["another"]);
  expect([states(), uploads.unsaved()]).toEqual([["saved"], 0]);
  uploads.arrived([id]);
  expect(states()).toEqual([]);
});

test("three go up at a time, and one that fails holds up none of the others", async () => {
  const { uploads, sent, states } = putting();
  const all = ["a", "b", "c", "d", "e"].map((name) => file(name));
  uploads.start("file", all, company);
  expect([sent.length, states()]).toEqual([
    3,
    ["sending", "sending", "sending", "waiting", "waiting"],
  ]);
  await sent[1]!.fail("lost");
  expect([sent.length, states()]).toEqual([
    4,
    ["sending", "failed", "sending", "sending", "waiting"],
  ]);
});

test("one that is too large is never sent, and one of just the limit is", () => {
  const { uploads, sent } = putting();
  uploads.start("file", [file("large", limit + 1), file("just", limit)], company);
  expect(sent).toHaveLength(1);
  expect(uploads.of(company.id)).toMatchObject([
    { name: "large", state: "failed", problem: { is: "too_large" } },
    { name: "just", state: "sending" },
  ]);
});

test("a save without an answer is asked again with the very same, so there are never two", async () => {
  const { uploads, sent, saves, states } = putting();
  uploads.start("file", [file("a")], company);
  await sent[0]!.ok();
  await saves[0]!.lost();
  expect([states(), saves.length, uploads.unsaved()]).toEqual([["unknown"], 1, 1]);
  uploads.askAgain();
  // The server says something once more before this one is lost as well.
  uploads.askAgain();
  await saves[1]!.lost();
  expect(saves).toHaveLength(3);
  await saves[2]!.ok();
  expect(new Set(saves.map(({ operation }) => operation)).size).toBe(1);
  expect(new Set(saves.map(({ record }) => JSON.stringify(record))).size).toBe(1);
  expect([states(), sent.length]).toEqual([["saved"], 1]);
});

test("a refused save stays with its reason until somebody tries again or drops it", async () => {
  const { uploads, sent, saves, states } = putting();
  uploads.start("file", [file("a")], company);
  await sent[0]!.ok();
  await saves[0]!.refuse("trashed", "about");
  expect(uploads.of(company.id)).toMatchObject([
    { state: "failed", problem: { of: "record", problem: "trashed", field: "about" } },
  ]);
  const { id } = uploads.of(company.id)[0]!;
  uploads.again(id);
  // Its content is still there, so it does not go up a second time.
  expect([sent.length, saves.length]).toEqual([1, 2]);
  expect(saves[1]!.operation).not.toBe(saves[0]!.operation);
  await saves[1]!.refuse("missing");
  uploads.again(id);
  // The content was not there any more.
  expect(sent).toHaveLength(2);
  await sent[1]!.fail("lost");
  uploads.drop(id);
  expect([states(), uploads.unsaved()]).toEqual([[], 0]);
});

test("one that fails where nobody looks is told of until somebody does", async () => {
  const { uploads, sent } = putting();
  const hide = uploads.show(company.id);
  uploads.start("file", [file("a"), file("b")], company);
  await sent[0]!.fail("lost");
  expect(uploads.unseen()).toEqual([]);
  hide();
  await sent[1]!.fail("lost");
  expect(uploads.unseen()).toMatchObject([{ name: "b" }]);
  uploads.show(company.id);
  expect(uploads.unseen()).toEqual([]);
  expect(uploads.of(company.id)).toHaveLength(2);
});

test("nothing more goes to the server once the access ends", async () => {
  const { uploads, sent, saves, states, stopped } = putting();
  uploads.start("file", [file("a"), file("b"), file("c"), file("d")], company);
  uploads.end();
  expect([stopped(), states()]).toEqual([3, []]);
  await sent[0]!.ok();
  expect([saves.length, sent.length]).toEqual([0, 3]);
});

test("stopping one in the middle of ten leaves the others as they are", async () => {
  const { uploads, sent, saves, stopped } = putting();
  const names = Array.from({ length: 10 }, (_, at) => `file ${String(at)}`);
  uploads.start(
    "file",
    names.map((name) => file(name)),
    company,
  );
  const [, second, , , fifth] = uploads.of(company.id);
  uploads.stop(fifth!.id);
  expect([stopped(), sent.length]).toEqual([0, 3]);
  uploads.stop(second!.id);
  // The next one takes its place at once.
  expect([stopped(), sent.length]).toEqual([1, 4]);
  await sent[1]!.fail("stopped");
  for (let at = 0; at < sent.length; at++) {
    if (at === 1) continue;
    await sent[at]!.ok();
    await saves.at(-1)!.ok();
  }
  expect(saves.map(({ record }) => record.add.name)).toEqual(
    names.filter((_, at) => at !== 1 && at !== 4),
  );
  expect(uploads.unsaved()).toBe(0);
});

test("one that was stopped while it was being saved is gone once it is there", async () => {
  const { uploads, sent, saves, states, removed } = putting();
  uploads.start("file", [file("a"), file("b")], company);
  const [a, b] = uploads.of(company.id);
  await sent[0]!.ok();
  await sent[1]!.ok();
  uploads.stop(a!.id);
  uploads.stop(b!.id);
  // Nobody knows yet whether it is there, so it is not over.
  await saves[0]!.lost();
  expect([uploads.of(company.id)[0]!.isStopped, uploads.unsaved(), removed]).toEqual([true, 2, []]);
  uploads.askAgain();
  await saves[2]!.ok();
  await saves[1]!.refuse("trashed", "about");
  expect([removed, states(), uploads.unsaved(), uploads.unseen()]).toEqual([[a!.id], [], 0, []]);
});

test("a folder is named and never sent, and the files beside it are", () => {
  const { uploads, sent } = putting();
  uploads.start("file", [file("a")], company, ["Plans"]);
  expect(uploads.of(company.id)).toMatchObject([
    { name: "a", state: "sending" },
    { name: "Plans", state: "failed", problem: { of: "content", is: "folder" } },
  ]);
  expect(sent).toHaveLength(1);
});

test("a name is one line that fits, and keeps its ending", () => {
  const { uploads } = putting();
  uploads.start(
    "file",
    [`${"é".repeat(300)}.tar.gz`, "\n\t", ".env"].map((name) => file(name)),
    company,
  );
  const [long, none, hidden] = uploads.of(company.id).map(({ name }) => name);
  expect([Array.from(long!).length, long!.slice(-4), none, hidden]).toEqual([
    255,
    "é.gz",
    "No name",
    ".env",
  ]);
});

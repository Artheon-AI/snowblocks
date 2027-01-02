import type { SnowblocksApiClient } from "@snowblocks/api-client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { throughBrowser } from "../src/sync/transfers/browser";
import { transfersOf } from "../src/sync/transfers/transfers";

type Args = Uint8Array | Record<string, unknown>;
type Call = { command: string; args: Args; headers: Record<string, string> | undefined };
let calls: Call[];
let answer: (call: Call) => Promise<unknown>;
/** The functions that the native side can call, by their number. */
let callbacks: ((message: unknown) => void)[];
const refused = vi.fn();
const workspace = {
  actor: { instance_id: "one", account_id: "nora" },
  ...{ workspace_id: "north", membership_id: "hers" },
};
const office = { id: "office", address: "https://office.example", instance: "one" };
/** The page inside of the app. Its native side is what each test says. */
const app = () => transfersOf({ client: {} as SnowblocksApiClient, workspace, refused }, office);
const quiet = { signal: new AbortController().signal, sent: () => {} };

beforeEach(() => {
  [calls, callbacks] = [[], []];
  refused.mockClear();
  vi.stubGlobal("__TAURI_INTERNALS__", {
    transformCallback: (callback: (message: unknown) => void) => callbacks.push(callback) - 1,
    unregisterCallback: () => {},
    invoke(command: string, args: Args, options?: { headers: Record<string, string> }) {
      const call = { command, args, headers: options?.headers };
      calls.push(call);
      return answer(call);
    },
  });
});
afterEach(() => void vi.unstubAllGlobals());

test("the native side gets the bytes as they are, and says how far it is", async () => {
  const heard: number[] = [];
  answer = ({ headers }) => {
    const [, id] = /^__CHANNEL__:(\d+)$/.exec(headers!["snowblocks-progress"]!)!;
    callbacks[Number(id)]!({ index: 0, message: 3 });
    callbacks[Number(id)]!({ index: 1, message: 5 });
    return Promise.resolve({ upload: "up" });
  };
  const sent = await app().send(new Blob(["hello"]), {
    ...quiet,
    sent: (bytes) => heard.push(bytes),
  });
  expect(sent).toEqual({ upload: "up" });
  expect(heard).toEqual([3, 5]);
  const [{ command, args, headers }] = calls as [Call];
  expect(command).toBe("send_file");
  expect(new TextDecoder().decode(args as Uint8Array)).toBe("hello");
  expect(headers!["snowblocks-connection"]).toBe("office");
  expect(JSON.parse(headers!["snowblocks-workspace"]!)).toEqual(workspace);
});

test("whoever stops one tells the native side which", async () => {
  const stopping = new AbortController();
  let fail: (reason: string) => void = () => {};
  answer = ({ command }) =>
    command === "stop_file"
      ? Promise.resolve(fail("stopped"))
      : new Promise((_, reject) => (fail = reject));
  const sending = app().send(new Blob(["hello"]), { ...quiet, signal: stopping.signal });
  await vi.waitFor(() => expect(calls).toHaveLength(1));
  stopping.abort();
  expect(await sending).toEqual({ problem: "stopped" });
  expect(calls[1]).toMatchObject({
    command: "stop_file",
    args: { transfer: calls[0]!.headers!["snowblocks-transfer"] },
  });
});

test("a file comes for a look as bytes, and into Downloads under the name that it got there", async () => {
  answer = ({ command, args }) => {
    if (command === "show_file") return Promise.reject(new Error("gone"));
    const isSaved = (args as { name: string | null }).name !== null;
    return Promise.resolve(
      isSaved ? { name: "offer (1).pdf" } : new TextEncoder().encode("pdf").buffer,
    );
  };
  const transfers = app();
  const looked = await transfers.fetch("file-1", quiet.signal);
  expect("content" in looked && (await looked.content.text())).toBe("pdf");
  expect(await transfers.save({ id: "file-1", name: "offer.pdf" })).toEqual({
    savedAs: "offer (1).pdf",
  });
  expect(calls[1]).toMatchObject({
    command: "fetch_file",
    args: { connection: "office", workspace, file: "file-1", name: "offer.pdf" },
  });
  expect(await transfers.show!("offer (1).pdf")).toBe(false);
});

test.each([
  ["Command send_file not found", "app_too_old", 0],
  ["Command send_file not allowed by ACL", "app_too_old", 0],
  ["unreachable", "lost", 0],
  ["storage", "not_saved", 0],
  ["server_too_old", "server_too_old", 0],
  [{ status: 413, error: "file_too_large" }, "too_large", 0],
  [{ status: 503, error: "no_file_folder" }, "no_folder", 0],
  [{ status: 404, error: "file_missing" }, "missing", 0],
  // Whoever lost their access hears of it at once.
  [{ status: 404, error: "file_unavailable" }, "gone", 1],
  [{ status: 403, error: "access_denied" }, "refused", 1],
  [{ status: 502 }, "lost", 0],
])("what the native side refuses with %o is %s", async (reason, problem, asksAgain) => {
  answer = () => Promise.reject(reason as unknown as Error);
  expect(await app().send(new Blob(["hello"]), quiet)).toEqual({ problem });
  expect(refused).toHaveBeenCalledTimes(asksAgain);
});

test("a download in which nothing moves for two minutes ends, and a slow one goes on", async () => {
  vi.useFakeTimers();
  try {
    let more: ReadableStreamDefaultController<Uint8Array>;
    const data = new ReadableStream<Uint8Array>({ start: (given) => void (more = given) });
    const POST = (_: string, { signal }: { signal: AbortSignal }) => {
      signal.addEventListener("abort", () => more.error(new Error("aborted")));
      return Promise.resolve({ data, response: new Response() });
    };
    const client = { POST } as unknown as SnowblocksApiClient;
    const transfers = throughBrowser({ client, workspace, refused });
    const ended = vi.fn();
    const slow = transfers.fetch("file-1", quiet.signal).then(ended);
    for (const word of ["a", "b", "c"]) {
      await vi.advanceTimersByTimeAsync(100_000);
      more!.enqueue(new TextEncoder().encode(word));
    }
    await vi.advanceTimersByTimeAsync(100_000);
    expect(ended).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(20_000);
    await slow;
    expect(ended).toHaveBeenCalledWith({ problem: "lost" });
  } finally {
    vi.useRealTimers();
  }
});

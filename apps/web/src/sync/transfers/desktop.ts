import type { Connection } from "@/lib/desktop";
import { native } from "./native";
import { problemOf } from "./problem";
import type { TransferProblem, Transfers, TransfersFrom } from "./types";

/** What the native side says when it did not get as far as an answer. */
const said: Record<string, TransferProblem> = {
  stopped: "stopped",
  storage: "not_saved",
  blocked: "refused",
  needs_newer_server: "server_too_old",
  server_too_old: "server_too_old",
  client_too_old: "app_too_old",
};

/** What the desktop app does. Its native side sends and fetches, because the page cannot reach a server. */
export function throughDesktop(
  { id: connection }: Connection,
  { workspace, refused }: TransfersFrom,
): Transfers {
  function why(error: unknown): { problem: TransferProblem } {
    // An app from before it could do this says so in words of its own.
    if (typeof error === "string")
      return { problem: /^command\b/i.test(error) ? "app_too_old" : (said[error] ?? "lost") };
    const problem = problemOf((error ?? {}) as Parameters<typeof problemOf>[0]);
    if (problem === "refused" || problem === "gone") refused();
    return { problem };
  }
  /** Runs one that can be stopped. */
  async function transfer<T>(signal: AbortSignal | undefined, run: (id: string) => Promise<T>) {
    const id = crypto.randomUUID();
    const stop = () => void native.stopFile(id).catch(() => {});
    if (signal?.aborted) throw "stopped" as unknown;
    signal?.addEventListener("abort", stop);
    try {
      return await run(id);
    } catch (error) {
      throw signal?.aborted ? "stopped" : error;
    } finally {
      signal?.removeEventListener("abort", stop);
    }
  }
  return {
    async send(content, { signal, sent }) {
      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(await content.arrayBuffer());
      } catch {
        return { problem: "unreadable" };
      }
      try {
        return await transfer(signal, (id) =>
          native.sendFile(bytes, { connection, workspace, transfer: id }, sent),
        );
      } catch (error) {
        return why(error);
      }
    },
    async fetch(file, signal) {
      try {
        const bytes = await transfer(signal, (id) =>
          native.fetchFile({ connection, workspace, file, transfer: id }),
        );
        return { content: new Blob([bytes]) };
      } catch (error) {
        return why(error);
      }
    },
    async save({ id: file, name }) {
      try {
        const saved = await transfer(undefined, (id) =>
          native.saveFile({ connection, workspace, file, transfer: id }, name),
        );
        return { savedAs: saved.name };
      } catch (error) {
        return why(error);
      }
    },
    show: (name) =>
      native.showFile(name).then(
        () => true,
        () => false,
      ),
  };
}

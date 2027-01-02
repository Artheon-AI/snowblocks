import { LEVEL } from "@snowblocks/api-client";

import { privateRequest } from "@/lib/api";
import { problemOf } from "./problem";
import type { TransferProblem, Transfers, TransfersFrom } from "./types";

/** So long nothing may move. A slow line still moves something, and nobody hears of a dead one. */
const SILENCE = 120_000;
/** The browser has begun to save it by then. */
const SAVING = 60_000;

/** What a browser can do with the requests of the page. */
export function throughBrowser({ client, workspace, refused }: TransfersFrom): Transfers {
  const { workspace_id } = workspace;
  function why(answer: Parameters<typeof problemOf>[0]): { problem: TransferProblem } {
    const problem = problemOf(answer);
    if (problem === "refused" || problem === "gone") refused();
    return { problem };
  }
  const transfers: Transfers = {
    send: (content, { signal, sent }) =>
      new Promise((done) => {
        // Nothing else in a browser says how much of a request is sent.
        const request = new XMLHttpRequest();
        let isSilent = false;
        let silence: ReturnType<typeof setTimeout>;
        const moved = () => {
          clearTimeout(silence);
          silence = setTimeout(() => {
            isSilent = true;
            request.abort();
          }, SILENCE);
        };
        const stop = () => request.abort();
        const end = (answer: Awaited<ReturnType<Transfers["send"]>>) => {
          clearTimeout(silence);
          signal.removeEventListener("abort", stop);
          done(answer);
        };
        request.upload.onprogress = ({ loaded }) => {
          moved();
          sent(loaded);
        };
        request.onload = () => {
          const said = read(request.responseText);
          if (typeof said.upload === "string") end({ upload: said.upload });
          else end(why({ status: request.status, error: said.error }));
        };
        request.onabort = () => end({ problem: isSilent ? "lost" : "stopped" });
        request.onerror = () =>
          void isReadable(content).then((is) => end(is ? why({}) : unreadable));
        if (signal.aborted) return end({ problem: "stopped" });
        signal.addEventListener("abort", stop);
        request.open("POST", `/api/workspaces/${workspace_id}/files/upload`);
        for (const [name, value] of Object.entries(LEVEL)) request.setRequestHeader(name, value);
        request.setRequestHeader("content-type", "application/octet-stream");
        request.setRequestHeader("snowblocks-workspace", JSON.stringify(workspace));
        moved();
        // Its own type would go along, and nobody asks for that.
        request.send(content.slice(0, content.size, "application/octet-stream"));
      }),
    async fetch(file, signal) {
      const ending = new AbortController();
      const stop = () => ending.abort();
      let silence: ReturnType<typeof setTimeout> | undefined;
      const moved = () => {
        clearTimeout(silence);
        silence = setTimeout(stop, SILENCE);
      };
      if (signal.aborted) return { problem: "stopped" };
      signal.addEventListener("abort", stop);
      moved();
      try {
        const { data, error, response } = await client.POST(
          "/api/workspaces/{workspace_id}/files/download",
          {
            ...{ ...privateRequest, signal: ending.signal, parseAs: "stream" },
            params: { path: { workspace_id } },
            body: { workspace, id: file },
          },
        );
        if (!response.ok) return why({ status: response.status, ...error });
        const parts: Uint8Array<ArrayBuffer>[] = [];
        // Nothing is given for an empty one.
        const reader = data?.getReader();
        for (let part = await reader?.read(); part?.value; part = await reader?.read()) {
          moved();
          parts.push(part.value);
        }
        return { content: new Blob(parts) };
      } catch {
        return { problem: signal.aborted ? "stopped" : "lost" };
      } finally {
        clearTimeout(silence);
        signal.removeEventListener("abort", stop);
      }
    },
    async save({ id, name }, known) {
      const found = known
        ? { content: known }
        : await transfers.fetch(id, new AbortController().signal);
      if ("problem" in found) return found;
      // The address is of no known type, so whoever opens it gets a download and never a page.
      const content = new Blob([found.content], { type: "application/octet-stream" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(content);
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), SAVING);
      return {};
    },
  };
  return transfers;
}
const unreadable = { problem: "unreadable" } as const;

/** Whether the machine still has the file as somebody chose it. */
export const isReadable = (content: Blob) =>
  content
    .slice(0, 1)
    .arrayBuffer()
    .then(
      () => true,
      () => false,
    );
function read(text: string): { upload?: unknown; error?: unknown } {
  try {
    return (JSON.parse(text) as object | null) ?? {};
  } catch {
    return {};
  }
}
